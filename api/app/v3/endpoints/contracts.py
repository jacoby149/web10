from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Request

from app import settings
from app.v3.endpoints.auth_helper import client_id_of, principal
from app.v3.models import AddAppContract, RevokeAppContract
from app.v3.models.common import TokenOnly
from app.v3.services import clickhouse as ch

router = APIRouter(tags=["app-contracts"])


def _contract_principal(data, *, mutate=False):
    user = principal(data)
    if mutate and client_id_of(data):
        # A delegated OAuth app (local or foreign) cannot approve or revoke app grants.
        raise HTTPException(status_code=403, detail="Use the home account session to manage app grants.")
    return user


def _is_authenticator_origin(request: Request) -> bool:
    """Check if the request comes from an authenticator host."""
    origin = request.headers.get("origin", "")
    if not origin:
        return True  # same-origin or direct API call — allow
    try:
        parsed = urlsplit(origin)
        if parsed.scheme.lower() not in {"http", "https"} or not parsed.hostname:
            return False
        if parsed.username or parsed.password or parsed.path or parsed.query or parsed.fragment:
            return False
        host = parsed.hostname
    except Exception:
        return False
    return host in settings.CORS_SERVICE_MANAGERS


def _named(rows: list[dict]) -> list[dict]:
    """Add each connected app's own name; browser apps have only an address."""
    ids = {r["client_id"] for r in rows if r.get("client_id")}
    names = {i: (ch.get_oauth_client(i) or {}).get("client_name", "") for i in ids}
    return [{**r, "client_name": names[r["client_id"]]} if r.get("client_id") else r for r in rows]


@router.post("/add")
def add_app_contract(request: Request, data: AddAppContract):
    """Add an app contract (one per app, permissions is JSON).

    Only callable from an authenticator origin — apps must go through
    the popup consent flow, they cannot create contracts directly.
    """
    if not _is_authenticator_origin(request):
        raise HTTPException(
            status_code=403,
            detail="App contract creation is only allowed from the authenticator. Apps must go through the consent popup.",
        )
    user = _contract_principal(data, mutate=True)
    result = ch.add_app_contract(user, data.allowed_origin, data.permissions)
    return result


@router.post("/list")
def get_app_contracts(data: TokenOnly):
    """Get active app contracts."""
    user = _contract_principal(data)
    return _named(ch.get_app_contracts(user))


@router.post("/activity")
def get_app_activity(data: TokenOnly):
    """The last 100 things connected apps did as the caller."""
    return _named(ch.list_app_actions(_contract_principal(data), 100))


@router.post("/revoke")
def revoke_app_contract(request: Request, data: RevokeAppContract):
    """Revoke one app contract (by origin) or all.

    Only callable from an authenticator origin — apps cannot revoke
    contracts directly.
    """
    if not _is_authenticator_origin(request):
        raise HTTPException(
            status_code=403,
            detail="App contract revocation is only allowed from the authenticator.",
        )
    user = _contract_principal(data, mutate=True)
    if data.client_id:
        # Delegated (OAuth) contract — revoke by client_id (D92).
        ch.revoke_app_contract(user, "", client_id=data.client_id)
    elif data.allowed_origin:
        ch.revoke_app_contract(user, data.allowed_origin)
    else:
        ch.revoke_all_app_contracts(user)
    return {"status": "revoked"}


@router.post("/cleanup")
def cleanup_stale_contracts(request: Request, data: TokenOnly):
    """Tombstone stale app contracts where allowed_origin is not a URL.

    Only callable from an authenticator origin.
    """
    if not _is_authenticator_origin(request):
        raise HTTPException(
            status_code=403,
            detail="Contract cleanup is only allowed from the authenticator.",
        )
    user = _contract_principal(data, mutate=True)
    count = ch.cleanup_stale_app_contracts(user)
    return {"status": "cleaned", "revoked": count}
