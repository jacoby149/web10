"""Opt-in "Continue with Google" user login/signup (OIDC + PKCE, D60-clean).

Bound strictly by immutable Google `sub` in `external_identities` — never
auto-merges into an existing password account by email. First-time users pick
their own web10 username; returning users get a 5-minute ticket for the JWT.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import re
import secrets
from datetime import UTC, datetime, timedelta
from urllib.parse import urlencode

import jwt
import requests
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel

import app.exceptions as exceptions
import app.settings as settings
from app.services.auth import get_password_hash
from app.v3.services import clickhouse as ch

router = APIRouter(tags=["auth"])
_STATE_COOKIE = "w10_g_state"
_TICKET_TTL_MINUTES = 5
_GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
_GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
_GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs"
_GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"]
_USERNAME_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$")


def google_login_enabled() -> bool:
    return bool(
        settings.GOOGLE_LOGIN_CLIENT_ID
        and settings.GOOGLE_LOGIN_CLIENT_SECRET
        and settings.GOOGLE_LOGIN_REDIRECT_URI
        and settings.GOOGLE_LOGIN_AUTH_URL
    )


def _require_enabled() -> None:
    if not google_login_enabled():
        raise HTTPException(status_code=404, detail="Google sign-in is not enabled on this node")


def _mint_signed(payload: dict, ttl_minutes: int = _TICKET_TTL_MINUTES) -> str:
    exp = (datetime.now(UTC) + timedelta(minutes=ttl_minutes)).isoformat()
    return jwt.encode(
        {**payload, "provider": settings.PROVIDER, "expires": exp}, settings.PRIVATE_KEY, settings.ALGORITHM
    )


def _decode_signed(token: str, allowed_purposes: tuple[str, ...]) -> dict:
    try:
        claims = jwt.decode(token, settings.PRIVATE_KEY, algorithms=[settings.ALGORITHM])
    except jwt.PyJWTError as exc:
        raise HTTPException(status_code=401, detail="Invalid or expired Google sign-in token") from exc
    if claims.get("provider") != settings.PROVIDER or claims.get("purpose") not in allowed_purposes:
        raise HTTPException(status_code=401, detail="Invalid Google sign-in token scope")
    try:
        exp = datetime.fromisoformat(str(claims.get("expires", "")))
        exp = exp if exp.tzinfo else exp.replace(tzinfo=UTC)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail="Invalid Google sign-in token expiry") from exc
    if datetime.now(UTC) >= exp:
        raise HTTPException(status_code=401, detail="Google sign-in session expired")
    return claims


def _verify_google_id_token(id_token: str, expected_nonce: str) -> dict:
    key = jwt.PyJWKClient(_GOOGLE_JWKS_URL).get_signing_key_from_jwt(id_token).key
    claims = jwt.decode(
        id_token,
        key,
        algorithms=["RS256"],
        audience=settings.GOOGLE_LOGIN_CLIENT_ID,
        issuer=_GOOGLE_ISSUERS,
        options={"require": ["exp", "iat", "iss", "aud", "sub"]},
    )
    if not hmac.compare_digest(str(claims.get("nonce", "")), expected_nonce):
        raise ValueError("Google ID token nonce mismatch")
    if claims.get("email_verified") is not True:
        raise ValueError("Google email must be verified")
    return claims


def _mint_session_jwt(username: str, site: str | None) -> str:
    exp = (datetime.now(UTC) + timedelta(minutes=int(settings.TOKEN_EXPIRE_MINUTES))).isoformat()
    return jwt.encode(
        {"username": username, "provider": settings.PROVIDER, "site": site or "web10", "expires": exp},
        settings.PRIVATE_KEY,
        algorithm=settings.ALGORITHM,
    )


def _auth_redirect(params: dict[str, str]) -> RedirectResponse:
    return RedirectResponse(url=f"{settings.GOOGLE_LOGIN_AUTH_URL.rstrip('/')}/?{urlencode(params)}", status_code=302)


@router.get("/providers")
def auth_providers():
    return {"google": google_login_enabled()}


@router.get("/google/start")
def google_start():
    _require_enabled()
    state, nonce, verifier = secrets.token_urlsafe(24), secrets.token_urlsafe(24), secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("ascii")).digest()).rstrip(b"=").decode("ascii")
    state_jwt = _mint_signed({"purpose": "google_oauth_state", "state": state, "nonce": nonce, "verifier": verifier})
    params = {
        "client_id": settings.GOOGLE_LOGIN_CLIENT_ID,
        "redirect_uri": settings.GOOGLE_LOGIN_REDIRECT_URI,
        "response_type": "code",
        "scope": "openid email profile",
        "state": state,
        "nonce": nonce,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        "prompt": "select_account",
    }
    resp = RedirectResponse(url=f"{_GOOGLE_AUTH_URL}?{urlencode(params)}", status_code=302)
    resp.set_cookie(
        _STATE_COOKIE,
        state_jwt,
        max_age=_TICKET_TTL_MINUTES * 60,
        httponly=True,
        secure=settings.GOOGLE_LOGIN_REDIRECT_URI.startswith("https://"),
        samesite="lax",
        path="/v3/auth/google",
    )
    return resp


@router.get("/google/callback")
def google_callback(request: Request, code: str = "", state: str = "", error: str = ""):
    _require_enabled()
    if error:
        resp = _auth_redirect({"google_error": "cancelled"})
        resp.delete_cookie(_STATE_COOKIE, path="/v3/auth/google")
        return resp
    cookie = request.cookies.get(_STATE_COOKIE, "")
    if not cookie or not code or not state:
        raise HTTPException(status_code=400, detail="Missing Google OAuth state or code")
    saved = _decode_signed(cookie, ("google_oauth_state",))
    if not hmac.compare_digest(str(saved.get("state", "")), state):
        raise HTTPException(status_code=400, detail="Invalid Google OAuth state")
    token_resp = requests.post(
        _GOOGLE_TOKEN_URL,
        data={
            "code": code,
            "client_id": settings.GOOGLE_LOGIN_CLIENT_ID,
            "client_secret": settings.GOOGLE_LOGIN_CLIENT_SECRET,
            "redirect_uri": settings.GOOGLE_LOGIN_REDIRECT_URI,
            "grant_type": "authorization_code",
            "code_verifier": saved["verifier"],
        },
        timeout=15,
    )
    id_token = (token_resp.json() or {}).get("id_token") if token_resp.status_code == 200 else None
    if not isinstance(id_token, str) or not id_token:
        raise HTTPException(status_code=401, detail="Google token exchange failed")
    try:
        claims = _verify_google_id_token(id_token, str(saved.get("nonce", "")))
    except Exception as exc:
        raise HTTPException(status_code=401, detail="Google ID token verification failed") from exc
    sub, email = str(claims["sub"]), str(claims.get("email") or "").strip().lower()
    linked = ch.get_external_identity("google", sub)
    payload = (
        {"purpose": "google_login", "sub": sub, "username": linked["username"], "email": email}
        if linked and ch.get_user(linked["username"])
        else {"purpose": "google_signup", "sub": sub, "email": email}
    )
    resp = _auth_redirect({"google_ticket": _mint_signed(payload)})
    resp.delete_cookie(_STATE_COOKIE, path="/v3/auth/google")
    return resp


class GoogleTicket(BaseModel):
    ticket: str


class GoogleComplete(BaseModel):
    ticket: str
    username: str | None = None
    site: str | None = None


@router.post("/google/inspect")
def google_inspect(data: GoogleTicket):
    _require_enabled()
    claims = _decode_signed(data.ticket, ("google_login", "google_signup"))
    if claims["purpose"] == "google_login":
        return {"mode": "login", "username": claims["username"], "email": claims.get("email", "")}
    return {"mode": "signup", "email": claims.get("email", "")}


@router.post("/google/complete")
def google_complete(data: GoogleComplete):
    _require_enabled()
    claims = _decode_signed(data.ticket, ("google_login", "google_signup"))
    sub, email = str(claims["sub"]), str(claims.get("email") or "")
    existing = ch.get_external_identity("google", sub)
    if claims["purpose"] == "google_login":
        if not existing or existing["username"] != claims.get("username") or not ch.get_user(existing["username"]):
            raise HTTPException(status_code=401, detail="Google account link is no longer valid")
        return {
            "token": _mint_session_jwt(existing["username"], data.site),
            "username": existing["username"],
            "created": False,
        }
    if existing:
        raise HTTPException(status_code=409, detail="Account already created. Sign in with Google again.")
    username = (data.username or "").strip().lower()
    if not _USERNAME_RE.match(username):
        raise exceptions.BAD_USERNAME
    if not ch.create_user(username=username, password_hash=get_password_hash(secrets.token_urlsafe(32)), email=email):
        raise exceptions.EXISTS
    ch.save_external_identity("google", sub, username, email)
    return {"token": _mint_session_jwt(username, data.site), "username": username, "created": True}
