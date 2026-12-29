import logging
import secrets
import time
import uuid
from collections import deque
from datetime import datetime, timedelta
from urllib.parse import urlencode, urlparse

import jwt
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse
from pydantic import ValidationError

import app.exceptions as exceptions
import app.settings as settings
from app.endpoints.oauth_metadata import api_origin, auth_origin
from app.models.auth import Token
from app.services.auth import certify, check_admin, decode_token
from app.v3.endpoints.contracts import _is_authenticator_origin
from app.v3.models import (
    LookupOauthClient,
    OauthAuthorize,
    OauthToken,
    RegisterOauthClient,
    RevokeOauthClient,
)
from app.v3.models.common import TokenOnly
from app.v3.models.oauth import RegisterPublicClient
from app.v3.service_names import canonical_service
from app.v3.services import clickhouse as ch

router = APIRouter(tags=["oauth"])
log = logging.getLogger(__name__)

# Refresh-token lifetime: 60 days (matches the access-token lifetime — a
# long-lived connection is a chain of 60-day rotations, not one token).
_REFRESH_TTL_DAYS = 60
_CODE_TTL_SECONDS = 60
_OPERATIONS = ("readAll", "create", "updateOwn", "deleteOwn")

# Open registration only stores a name and return addresses; approval is what
# grants access. The per-worker cap keeps the table from being filled.
_MAX_REGISTRATIONS_PER_HOUR = 60
_registrations: deque[float] = deque()


def _parse_scope(scope: str) -> dict[str, list[str]]:
    """`posts:create posts:readAll` → the app contract's permission map."""
    permissions: dict[str, list[str]] = {}
    for item in dict.fromkeys(scope.split()):
        service, _, operation = item.partition(":")
        try:
            service = canonical_service(service)
        except ValueError:
            raise HTTPException(status_code=400, detail="invalid_scope") from None
        if operation not in _OPERATIONS:
            raise HTTPException(status_code=400, detail="invalid_scope")
        permissions.setdefault(service, []).append(operation)
    if not permissions:
        raise HTTPException(status_code=400, detail="invalid_scope")
    return permissions


def _is_public_redirect(uri: str) -> bool:
    """https anywhere, or http on the person's own computer (RFC 8252)."""
    try:
        parsed = urlparse(uri)
        host = parsed.hostname
    except ValueError:
        return False
    if not host or parsed.fragment or parsed.username or not uri.isprintable() or " " in uri:
        return False
    return parsed.scheme == "https" or (parsed.scheme == "http" and host in ("localhost", "127.0.0.1", "::1"))


@router.post("/register", status_code=201)
def register_public_client(data: RegisterPublicClient):
    """An assistant introduces itself (RFC 7591). It gets no secret, so its
    sign-in must use PKCE, and no access until a person approves it."""
    if not data.client_name.isprintable() or not all(_is_public_redirect(u) for u in data.redirect_uris):
        raise HTTPException(status_code=400, detail="invalid_client_metadata")
    now = time.monotonic()
    while _registrations and now - _registrations[0] > 3600:
        _registrations.popleft()
    if len(_registrations) >= _MAX_REGISTRATIONS_PER_HOUR:
        raise HTTPException(status_code=429, detail="too_many_registrations")
    _registrations.append(now)
    client = ch.add_oauth_client(f"app-{secrets.token_hex(16)}", "", data.client_name.strip(), data.redirect_uris)
    log.info("[oauth] public client registered")
    return {
        "client_id": client["client_id"],
        "client_name": client["client_name"],
        "redirect_uris": client["redirect_uris"],
        "token_endpoint_auth_method": "none",
        "grant_types": ["authorization_code", "refresh_token"],
        "response_types": ["code"],
    }


@router.get("/authorize")
def open_consent(request: Request):
    """Where an assistant sends the person's browser: on to the consent screen."""
    query = [(k, v) for k, v in request.query_params.multi_items() if k != "oauth"]
    return RedirectResponse(f"{auth_origin()}/?{urlencode([('oauth', '1'), *query])}", status_code=302)


def _validate_redirect_uris(redirect_uris: list[str]) -> None:
    """Redirect URIs must be absolute https URLs (exact-match on redemption)."""
    for uri in redirect_uris:
        parsed = urlparse(uri)
        if parsed.scheme != "https" or not parsed.netloc:
            raise exceptions.CRUD


@router.post("/clients/register", tags=["admin"])
def register_oauth_client(data: RegisterOauthClient):
    """Register an OAuth client (D92). Admin only.

    Mints the client_secret (256-bit) and stores the client. The secret is
    returned exactly once — the registry stores it but the list endpoint never
    returns it, so the operator must capture it now.
    """
    check_admin(Token(token=data.token))
    _validate_redirect_uris(data.redirect_uris)
    client_id = data.client_id.strip().lower()
    if not client_id:
        raise exceptions.CRUD
    client_secret = secrets.token_urlsafe(32)
    result = ch.add_oauth_client(client_id, client_secret, data.client_name.strip(), data.redirect_uris)
    return result


@router.post("/clients/list", tags=["admin"])
def list_oauth_clients(data: TokenOnly):
    """List active OAuth clients (admin view). Never returns the secret."""
    check_admin(Token(token=data.token))
    return {"clients": ch.list_oauth_clients()}


@router.post("/clients/lookup")
def lookup_oauth_client(data: LookupOauthClient):
    """Look up an OAuth client by id (the consent flow, O5, consumes this).

    Returns the client's public fields (name + redirect URIs) without the
    secret. A missing or tombstoned client is a 404 — the consent screen
    treats that as "unknown app."
    """
    client = ch.get_oauth_client(data.client_id.strip().lower())
    if client is None:
        raise exceptions.APP_NOT_FOUND
    return {
        "client_id": client["client_id"],
        "client_name": client["client_name"],
        "redirect_uris": client["redirect_uris"],
    }


@router.post("/clients/revoke", tags=["admin"])
def revoke_oauth_client(data: RevokeOauthClient):
    """Revoke (tombstone) an OAuth client. Admin only."""
    check_admin(Token(token=data.token))
    ch.revoke_oauth_client(data.client_id.strip().lower())
    return {"status": "revoked"}


# ---------------------------------------------------------------------------
# Authorize + token (D92, O5/O6/O7) — the authorization-code flow
# ---------------------------------------------------------------------------


def _mint_delegated_token(username: str, client_id: str) -> str:
    """Mint a web10 JWT with the client_id delegation claim (D92). Same four
    claims as a normal login token + client_id. 60-day expiry."""
    token_data = {
        "username": username,
        "provider": settings.PROVIDER,
        "site": "web10",
        "expires": (datetime.utcnow() + timedelta(minutes=settings.TOKEN_EXPIRE_MINUTES)).isoformat(),
        "client_id": client_id,
    }
    return jwt.encode(token_data, settings.PRIVATE_KEY, algorithm=settings.ALGORITHM)


def _verify_client_secret(client_id: str, client_secret: str) -> None:
    """Constant-time client_secret check. A missing/tombstoned client or a
    wrong secret is invalid_client (401). A public client has none; PKCE, which
    authorize requires of it, protects its code instead."""
    client = ch.get_oauth_client(client_id)
    if client is None or not secrets.compare_digest(client["client_secret"], client_secret or ""):
        raise HTTPException(status_code=401, detail="invalid_client")


@router.post("/authorize")
def oauth_authorize(request: Request, data: OauthAuthorize):
    """The consent entry point (D92 O5). The user's session token
    authenticates; on approval the node mints a single-use, 60s authorization
    code bound to (client_id, username, redirect_uri) and returns it.

    The consent SCREEN (which app, what it can do, approve/deny) is the
    authenticator's surface (O8) — this endpoint is the node-side code mint the
    screen calls after the user approves. redirect_uri must exactly match a
    registered URI; response_type must be 'code' (implicit is rejected).
    """
    if not _is_authenticator_origin(request):
        # Another app holding the person's session must not approve for them.
        raise HTTPException(status_code=403, detail="Apps are approved on the authenticator only.")
    if data.response_type != "code":
        raise HTTPException(status_code=400, detail="unsupported_response_type")
    client = ch.get_oauth_client(data.client_id.strip().lower())
    if client is None:
        raise HTTPException(status_code=400, detail="unknown_client")
    if data.redirect_uri not in client["redirect_uris"]:
        raise HTTPException(status_code=400, detail="redirect_uri_mismatch")
    if data.code_challenge:
        if data.code_challenge_method != "S256" or len(data.code_challenge) != 43:
            raise HTTPException(status_code=400, detail="invalid_request")
    elif not client["client_secret"]:
        raise HTTPException(status_code=400, detail="pkce_required")
    # The user must be signed in (their session token).
    # Signature/freshness alone do not establish live source-client authority.
    log.info("[oauth] authorize source certification started")
    certify(Token(token=data.token))
    log.info("[oauth] authorize source certification accepted")
    decoded = decode_token(data.token, private_key=True)
    if not decoded.username or decoded.username == "anon":
        raise exceptions.TOKEN
    if decoded.client_id:
        # Only the person can approve an app; an app cannot approve another.
        raise exceptions.DELEGATE_DENIED
    username = decoded.username
    # The approval is the app contract: it replaces any earlier one, so the app
    # can do exactly what this screen showed.
    ch.grant_delegated_contract(username, client["client_id"], _parse_scope(data.scope))
    code = secrets.token_urlsafe(32)
    ch.store_oauth_code(
        code, client["client_id"], username, data.redirect_uri, _CODE_TTL_SECONDS, data.code_challenge or ""
    )
    answer = {"code": code, "iss": api_origin(), **({"state": data.state} if data.state is not None else {})}
    joiner = "&" if urlparse(data.redirect_uri).query else "?"
    return {
        "code": code,
        "state": data.state,
        "redirect_to": f"{data.redirect_uri}{joiner}{urlencode(answer)}",
    }


async def _token_request(request: Request) -> OauthToken:
    """OAuth clients send a form (RFC 6749); the web10 SDK sends JSON."""
    try:
        form = "json" not in request.headers.get("content-type", "")
        return OauthToken.model_validate(dict(await request.form()) if form else await request.json())
    except (ValidationError, ValueError):
        raise HTTPException(status_code=400, detail="invalid_request") from None


@router.post("/token")
def oauth_token(data: OauthToken = Depends(_token_request)):
    """Exchange an authorization code (or a refresh token) for tokens (D92
    O6/O7). The only path that mints tokens with a client_id claim."""
    try:
        return JSONResponse(_exchange(data), headers={"Cache-Control": "no-store"})
    except HTTPException as e:
        # Clients read `error` (RFC 6749); the SDK reads `detail`.
        return JSONResponse({"error": e.detail, "detail": e.detail}, status_code=e.status_code)


def _exchange(data: OauthToken) -> dict:
    if data.grant_type == "authorization_code":
        if not data.code or not data.redirect_uri:
            raise HTTPException(status_code=400, detail="invalid_request")
        _verify_client_secret(data.client_id.strip().lower(), data.client_secret)
        username = ch.redeem_oauth_code(
            data.code, data.client_id.strip().lower(), data.redirect_uri, data.code_verifier
        )
        if username is None:
            raise HTTPException(status_code=400, detail="invalid_grant")
        access_token = _mint_delegated_token(username, data.client_id.strip().lower())
        refresh_token = secrets.token_urlsafe(32)
        family_id = str(uuid.uuid4())
        ch.store_refresh_token(refresh_token, data.client_id.strip().lower(), username, family_id, _REFRESH_TTL_DAYS)
        return {
            "access_token": access_token,
            "token_type": "Bearer",
            "expires_in": settings.TOKEN_EXPIRE_MINUTES * 60,
            "refresh_token": refresh_token,
        }
    if data.grant_type == "refresh_token":
        if not data.refresh_token:
            raise HTTPException(status_code=400, detail="invalid_request")
        _verify_client_secret(data.client_id.strip().lower(), data.client_secret)
        row = ch.get_refresh_token(data.refresh_token)
        if row is None:
            raise HTTPException(status_code=400, detail="invalid_grant")
        # Replay detection: a tombstoned token means the family is compromised.
        if row["deleted"]:
            ch.invalidate_token_family(row["family_id"])
            raise HTTPException(status_code=400, detail="invalid_grant")
        if row["client_id"] != data.client_id.strip().lower():
            raise HTTPException(status_code=400, detail="invalid_grant")
        if ch.is_past(row["expires_at"]):
            raise HTTPException(status_code=400, detail="invalid_grant")
        if not ch.get_app_permissions(row["username"], "", client_id=row["client_id"]):
            # The person disconnected this app; it must ask again.
            raise HTTPException(status_code=400, detail="invalid_grant")
        new_refresh = secrets.token_urlsafe(32)
        ch.rotate_refresh_token(
            data.refresh_token,
            new_refresh,
            data.client_id.strip().lower(),
            row["username"],
            row["family_id"],
            _REFRESH_TTL_DAYS,
        )
        access_token = _mint_delegated_token(row["username"], data.client_id.strip().lower())
        return {
            "access_token": access_token,
            "token_type": "Bearer",
            "expires_in": settings.TOKEN_EXPIRE_MINUTES * 60,
            "refresh_token": new_refresh,
        }
    raise HTTPException(status_code=400, detail="unsupported_grant_type")
