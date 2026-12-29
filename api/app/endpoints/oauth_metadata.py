"""OAuth discovery (RFC 8414): how an assistant finds this node's sign-in."""

from fastapi import APIRouter

import app.settings as settings

router = APIRouter(tags=["oauth"])


def _origin(host: str) -> str:
    local = host.split(":")[0].rsplit(".", 1)[-1] == "localhost"
    return f"{'http' if local else 'https'}://{host}"


def api_origin() -> str:
    return _origin(settings.PROVIDER)


def auth_origin() -> str:
    """The authenticator: AUTH_ORIGIN, or the API host with `auth` as its first label."""
    return settings.AUTH_ORIGIN.rstrip("/") or _origin("auth." + settings.PROVIDER.split(".", 1)[-1])


@router.get("/.well-known/oauth-authorization-server")
def authorization_server_metadata():
    base = f"{api_origin()}/v3/oauth"
    return {
        "issuer": api_origin(),
        "authorization_endpoint": f"{base}/authorize",
        "token_endpoint": f"{base}/token",
        "registration_endpoint": f"{base}/register",
        "response_types_supported": ["code"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "token_endpoint_auth_methods_supported": ["none", "client_secret_post"],
        "code_challenge_methods_supported": ["S256"],
        "authorization_response_iss_parameter_supported": True,
    }
