import ipaddress
import json
import logging
import re
import socket
import ssl
import time
from urllib.parse import urlsplit

import urllib3
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse, Response
from pydantic import BaseModel, Field

import app.exceptions as exceptions
import app.settings as settings
from app.models.auth import Token
from app.models.config import (
    ConfigUpdate,
    SetupRequest,
    SetupStatus,
)
from app.services import config as config_svc
from app.services.auth import certify, check_admin, decode_token, get_password_hash
from app.v3.services import clickhouse as ch

router = APIRouter()
log = logging.getLogger(__name__)


@router.post("/")
def root():
    """A bare API host should look intentional, not broken."""
    return RedirectResponse(url="/docs")


@router.post("/certify", tags=["system"])
def certify_endpoint(token: Token):
    """Verify that a token was minted by THIS node and is unexpired.

    The WebRTC signaling server (``api/rtc``) calls this on every connection
    and keeps the socket only on a 200. It is the v2-era endpoint the Python
    rewrite dropped — without it the signaling server 404s over real HTTPS and
    closes every socket, so P2P (real-time messages + notifications) is dead
    on any non-local node. Locally it masked itself: the HTTPS call to the
    HTTP-only local API fails at the network layer, the RTC server's missing
    ``.catch`` never closes the socket, and P2P "works" — a corrupted measure.

    ``certify`` (services/auth.py) does the real check: signature verification
    (I2 — no unsigned decode), provider match (the token is from this node),
    and expiry. A forged / cross-node / expired token raises ``TOKEN`` → 401,
    so the signaling server drops the socket.
    """
    # This is the issuer's answer, not a federation proxy. Never recurse to
    # another provider (including on a coincidentally shared signing key).
    if token.token and decode_token(token.token, private_key=False).provider != settings.PROVIDER:
        raise exceptions.TOKEN
    certify(token)
    return {"status": "ok"}


@router.post("/ice", tags=["system"])
def get_ice(token: Token):
    """Return the node's ICE server configuration for WebRTC P2P clients.

    Returns the default STUN servers. Requires a valid node token (same gate
    as /certify) so that only authenticated node users can get the config.
    """
    if not token.token:
        raise HTTPException(status_code=401, detail="Token is required")
    certify(token)

    ice_servers = [
        {"urls": "stun:stun.l.google.com:19302"},
        {"urls": "stun:stun1.l.google.com:19302"},
        {"urls": "stun:stun2.l.google.com:19302"},
        {"urls": "stun:stun3.l.google.com:19302"},
        {"urls": "stun:stun4.l.google.com:19302"},
    ]

    log.info("[ice] served %d ICE server(s) to token user", len(ice_servers))
    return {"iceServers": ice_servers}


# --- Setup wizard ---


@router.post("/setup", tags=["system"])
def get_setup_status() -> SetupStatus:
    """Returns whether the node has been configured."""
    return SetupStatus(
        configured=config_svc.node_is_configured(),
        has_admin=config_svc.admin_exists(),
    )


@router.post("/setup/configure", tags=["system"])
def post_setup(req: SetupRequest):
    """First-run setup: generates JWT key, saves config, creates admin.

    v3: the admin is a ClickHouse user (``ch.create_user``) — the only store
    ``/v3/login`` reads — so the wizard's admin can actually log in. The
    guard is ClickHouse too: a node with any user is already in use.
    """
    if ch.node_has_users():
        raise HTTPException(status_code=400, detail="Node already configured")

    # Generate JWT key
    key_data = config_svc.generate_jwt_keypair()
    key_data["ts"] = __import__("datetime").datetime.utcnow().isoformat()
    config_svc.save_jwt_key(key_data)

    # Build config body — the new admin is the node's admin (check_admin
    # enforces the config admins list).
    config_body = req.model_dump(exclude_none=True)
    config_body["private_key"] = key_data["key"]
    config_body["algorithm"] = "HS256"
    config_body["admins"] = [req.admin_username]
    config_svc.save_config(config_body)

    # Create the admin in ClickHouse.
    if not ch.create_user(req.admin_username, get_password_hash(req.admin_password)):
        raise HTTPException(status_code=400, detail="Admin user already exists")

    return {
        "status": "configured",
        "message": "Node setup complete. You can now log in.",
        "key_id": key_data["kid"],
    }


# --- Config management ---


@router.post("/config", tags=["admin"])
def get_config(token: Token):
    """Returns the node's EFFECTIVE config (admin only): the settings.py
    defaults (env-overridden — what the node actually runs) overlaid with
    the saved node_config. The Node Config UI reads this, so a fresh node
    shows its live values (provider, ClickHouse, MinIO) instead of blanks.

    POST (not GET) because it carries a token in the body — GET bodies are an
    anti-pattern and get stripped by proxies. Matches the sibling system
    endpoints (/setup, /stats) which are all POST.

    Only ``private_key`` is stripped — it is the node's signing secret and
    the UI has no field for it. Everything else is shown: this is the node
    operator's own admin surface (check_admin: node-signed JWT + admin
    list), and the panel's job is to show what the node runs.
    """
    check_admin(token)
    cfg = config_svc.effective_config()
    safe = {k: v for k, v in cfg.items() if k != "private_key"}
    # the effective admin list (saved list, or the bootstrap default)
    safe["admins"] = config_svc.list_admins()
    return safe


@router.post("/am_admin", tags=["admin"])
def am_admin(token: Token):
    """Any authenticated user can ask whether THEY are an admin of this node.

    Lets the console show/hide the Node Config surface without leaking the
    admin list to non-admins.
    """
    try:
        check_admin(token)
        return {"admin": True}
    except Exception:
        return {"admin": False}


@router.post("/config/update", tags=["admin"])
def patch_config(token: Token, update: ConfigUpdate):
    """Partially update node config (admin only)."""
    check_admin(token)
    current = config_svc.get_config()
    changes = update.model_dump(exclude_none=True)
    if changes.get("posthog_enabled") is True and len(settings.POSTHOG_IDENTITY_SECRET) < 32:
        raise HTTPException(
            status_code=422, detail="Configure POSTHOG_IDENTITY_SECRET on the API before enabling account analytics"
        )
    if changes.get("posthog_enabled") is True and not current.get("posthog_capture_since"):
        from datetime import UTC, datetime

        changes["posthog_capture_since"] = datetime.now(UTC).isoformat()
    if changes.get("review_scope") == "public" and current.get("review_scope") != "public":
        # Posts from before this keep their place if their group becomes public later.
        changes["review_since"] = time.time_ns() // 1000
    current.update(changes)
    config_svc.save_config(current)
    return {"status": "updated", "changed": list(changes.keys())}


@router.get("/telemetry", tags=["system"])
def telemetry_config():
    """Public runtime telemetry configuration (D56/D103).

    Public — no token. A PostHog project ingest key is public, never a
    personal API key. No identity secret is returned. CORS is wildcard (the
    security boundary is the token, not the origin), so every surface —
    marketing site, social app, authenticator — can read this pre-login from
    any origin.

    The Node Config UI (admin) is where these are set; this endpoint is how
    the values reach the client at runtime, so an operator can change the
    IDs live without a rebuild. Empty string = that instrument is off.
    """
    cfg = config_svc.effective_config()
    # Defensive even for old/operator-written config: never publish a personal
    # API key accidentally entered in this public-project field.
    import re

    project_key = cfg.get("posthog_project_key") or ""
    if not isinstance(project_key, str) or not re.fullmatch(r"phc_[A-Za-z0-9_-]{8,200}", project_key):
        project_key = ""
    return {
        "posthog_enabled": cfg.get("posthog_enabled") is True,
        "posthog_project_key": project_key,
        "posthog_host": cfg.get("posthog_host") or "https://us.i.posthog.com",
        "posthog_replay_enabled": cfg.get("posthog_replay_enabled") is True,
        "posthog_identity_ready": len(settings.POSTHOG_IDENTITY_SECRET) >= 32,
    }


@router.get("/theme", tags=["system"])
def theme_config(request: Request):
    """Public, read-only, versioned node branding/theme JSON (D60-clean).

    Presentation metadata only — zero credentials or general config. Consumed
    by Node Settings, logos, titles, and non-CSS clients.
    """
    from app.services.theme import build_theme_payload

    payload = build_theme_payload(config_svc.effective_config())
    etag = payload["etag"]
    headers = {"ETag": etag, "Cache-Control": "public, max-age=60"}
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers=headers)
    return JSONResponse(content=payload, headers=headers)


@router.get("/theme.css", tags=["system"])
def theme_stylesheet(request: Request):
    """Public, server-generated CSS custom properties from validated node theme config.

    Emits only allowlisted `--color-*` and `--font-*` custom properties for
    light and dark modes — never arbitrary CSS, selectors, url(), or @import.
    Load directly via `<link rel="stylesheet" href="https://api.<node>/theme.css">`
    for zero-flash white-labeling across any web10 app.
    """
    from app.services.theme import build_theme_payload, render_theme_css

    payload = build_theme_payload(config_svc.effective_config())
    etag = payload["etag"]
    headers = {"ETag": etag, "Cache-Control": "public, max-age=60"}
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers=headers)
    css = render_theme_css(payload)
    return Response(content=css, media_type="text/css; charset=utf-8", headers=headers)


class AcquisitionContext(BaseModel):
    ticket: str | None = Field(default=None, max_length=4096)
    campaign: dict[str, str] = Field(default_factory=dict, max_length=5)


@router.post("/analytics/context", tags=["telemetry"])
def analytics_context(data: AcquisitionContext):
    from app.services.product_analytics import acquisition_context

    return acquisition_context(data.ticket, data.campaign)


@router.post("/analytics/identity", tags=["telemetry"])
def analytics_identity(data: Token):
    # Local personal identity only. Neither acting_as nor a client-supplied
    # username/analytics ID can select the account or certify a conversion.
    from app.services.product_analytics import account_id, campaign_fields, read_context

    decoded = decode_token(data.token, private_key=True)
    if decoded.provider != settings.PROVIDER or not decoded.username or decoded.username == "anon":
        raise exceptions.TOKEN
    certify(data)  # Includes current delegated-client registration, if present.
    user = ch.get_user(decoded.username)
    if not user:
        raise exceptions.NO_USER
    cfg = config_svc.effective_config()
    if cfg.get("posthog_enabled") is not True or len(settings.POSTHOG_IDENTITY_SECRET) < 32:
        return {"enabled": False}
    context = read_context(decoded.username)
    return {
        "enabled": True,
        "distinct_id": account_id(decoded.username, user["created_at"]),
        "acquisition": campaign_fields(context.get("properties", {})),
    }


@router.post("/admin/analytics/health", tags=["admin"])
def analytics_health(data: Token):
    check_admin(data)
    rows = ch.client.query(
        "SELECT body FROM node_config WHERE config_id = 'telemetry:health' "
        "ORDER BY updated_at DESC, deleted DESC LIMIT 1"
    ).result_rows
    return json.loads(rows[0][0]) if rows else {"complete": False, "reason": "no_reconciliation_receipt"}


# --- First-party usage telemetry (D56) ---


@router.post("/analytics/event", tags=["telemetry"])
async def analytics_event(request: Request):
    """Ingest one first-party beacon event (pageview / funnel / error).

    Public — no token. The beacon fires before login, and CORS is wildcard on
    this node (the security boundary is the token, not the origin), so every
    surface — marketing site, social app, authenticator — can POST here from
    any origin. The event is content-free by convention (paths, funnel steps,
    referrers, JS error strings — never post text, media, or PII).

    The body is read as raw JSON, NOT a typed `dict` param: the beacon fires
    via `navigator.sendBeacon`, which sends a string body as `text/plain`
    (not `application/json`). A typed `dict` param makes FastAPI 422 on that
    content-type mismatch — and a 422 in the browser console is an "unexpected
    console error" that fails the e2e. Reading the raw body is content-type
    agnostic. Best-effort: a telemetry write must never fail the caller (a
    ClickHouse hiccup is swallowed; the beacon still gets a 200).
    """
    try:
        req = await request.json()
    except Exception:
        req = {}
    if not isinstance(req, dict):
        return {"status": "ok"}
    etype = (req.get("type") or req.get("event_type") or "").strip()
    if etype not in ("pageview", "funnel", "error"):
        # Unknown types are dropped, not errors — the beacon is fire-and-forget.
        return {"status": "ok"}
    try:
        ch.insert_marketing_event(
            event_type=etype,
            app=(req.get("app") or "").strip(),
            path=(req.get("path") or "").strip(),
            referrer=(req.get("referrer") or "").strip(),
            funnel_event=(req.get("event") or req.get("funnel_event") or "").strip(),
            metadata=req.get("metadata") or {},
            error_message=(req.get("message") or req.get("error_message") or "").strip(),
            error_source=(req.get("source") or req.get("error_source") or "").strip(),
            error_line=int(req.get("line") or 0),
            error_column=int(req.get("column") or 0),
            user_agent=(req.get("user_agent") or "").strip(),
        )
    except Exception:
        log.exception("[telemetry] event ingest failed (event dropped)")
    return {"status": "ok"}


@router.post("/admin/analytics", tags=["admin"])
def admin_analytics(req: Token, days: int = 30):
    """The operator's usage dashboard (admin only): totals, top paths, top
    referrers, funnel counts, top errors — realtime over marketing_events, plus
    node ad performance (D57) from the D86 engine (node ads are docs tagged
    `node_ad`; impressions = delivery rows, clicks = click rows). `node_ads` is
    null until the node has node ads."""
    check_admin(req)
    summary = ch.marketing_events_summary(days=days)
    summary["node_ads"] = ch.node_ad_performance(days=days)
    return summary


# --- Health ---


@router.get("/ready", tags=["system"])
def ready():
    """Health check — returns 200 if ClickHouse is reachable."""
    try:
        ch.client.command("SELECT 1")
        return {"status": "ok", "configured": config_svc.node_is_configured()}
    except Exception as e:
        raise HTTPException(status_code=503, detail=f"DB unreachable: {e}")


# --- App store listing ---


@router.get("/pwa_listing", include_in_schema=False)
def pwa_listing(url: str):
    """Proxy a registered app's PWA manifest (icon + name for the store).

    The marketing app store fetches the app's manifest through the node so
    the storefront can show each app's real icon without a CORS round-trip
    from the browser. Manifest URL = {url without trailing slash} +
    /manifest.json — so a registered path with or without a trailing slash
    resolves the same (a path IS an app, D47).

    Only approved registrations with exclusively public destinations qualify.
    Fetch the canonical app identity without redirects or ambient credentials.
    """
    pool = resp = None
    try:
        # Reject parser repairs/ambiguous authorities BEFORE registry normalization.
        if any(ord(c) <= 32 or ord(c) >= 127 for c in url) or any(c in url for c in "\\?#"):
            raise ValueError("ambiguous URL")
        parsed = urlsplit(url)
        host = parsed.hostname or ""
        if (
            parsed.scheme not in ("http", "https")
            or not host
            or parsed.username is not None
            or parsed.password is not None
        ):
            raise ValueError("invalid authority")
        if "%" in host or parsed.netloc.endswith(":"):
            raise ValueError("ambiguous host")
        authority = f"[{host}]" if ":" in host else host
        if parsed.port is not None:
            authority += f":{parsed.port}"
        if parsed.netloc.lower() != authority or not url.startswith(parsed.scheme + "://"):
            raise ValueError("ambiguous authority")
        port = parsed.port or (443 if parsed.scheme == "https" else 80)
        if parsed.port == 0:
            raise ValueError("invalid port")
        host = host.removeprefix("www.")
        try:
            literal = ipaddress.ip_address(host)
        except ValueError:
            literal = None
            if not re.fullmatch(r"[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?", host) or any(
                not label or len(label) > 63 or label.startswith("-") or label.endswith("-")
                for label in host.split(".")
            ):
                raise ValueError("invalid DNS name") from None
        canonical = ch._canonical_app_url(url)
        app = ch.get_app(url)
        if not app or not app.get("approved"):
            raise exceptions.NO_PWA
        addresses = (
            [literal]
            if literal is not None
            else [
                ipaddress.ip_address(answer[4][0]) for answer in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
            ]
        )
        if not addresses or any(
            not addr.is_global
            or addr.is_multicast
            or addr.is_reserved
            or addr.is_unspecified
            or (isinstance(addr, ipaddress.IPv6Address) and (addr.ipv4_mapped or addr.sixtofour or addr.teredo))
            for addr in addresses
        ):
            raise exceptions.NO_PWA
        # Connect only to the validated numeric address; never re-resolve the app.
        tls = {"server_hostname": host, "assert_hostname": host, "cert_reqs": ssl.CERT_REQUIRED}
        pool_type = urllib3.HTTPSConnectionPool if parsed.scheme == "https" else urllib3.HTTPConnectionPool
        pool = pool_type(
            str(addresses[0]),
            port=port,
            timeout=urllib3.Timeout(connect=1, read=1),
            retries=False,
            **(tls if parsed.scheme == "https" else {}),
        )
        authority = f"[{host}]" if ":" in host else host
        if port != (443 if parsed.scheme == "https" else 80):
            authority += f":{port}"
        path = urlsplit(canonical).path.rstrip("/") + "/manifest.json"
        log.info("[pwa_listing] fetching validated public destination")
        resp = pool.urlopen(
            "GET",
            path,
            headers={"Host": authority, "Accept": "application/json"},
            redirect=False,
            retries=False,
            preload_content=False,
        )
        if not 200 <= resp.status < 300:
            raise exceptions.NO_PWA
        # read(amt) bounds DECODED bytes, including compressed responses.
        body = resp.read(256 * 1024 + 1, decode_content=True)
        if len(body) > 256 * 1024:
            raise exceptions.NO_PWA
        result = json.loads(body)
        log.info("[pwa_listing] manifest loaded")
        return result
    except (ValueError, UnicodeError, OSError, urllib3.exceptions.HTTPError):
        log.info("[pwa_listing] invalid destination or fetch failed - NO_PWA")
        raise exceptions.NO_PWA
    finally:
        if resp is not None:
            resp.close()
        if pool is not None:
            pool.close()


# --- Issue Tracking (bug reports) ---


@router.post("/bug_report", tags=["issue-tracking"])
def submit_bug_report(req: dict):
    """Submit a bug report. Public — no auth required.

    Accepts: description (required), email, page_url, app_version,
    device_info, browser_info, error_message, stack_trace, screenshots.
    Screenshots are base64-encoded image strings (data:image/png;base64,...).
    Optional: token — if provided, username is auto-populated.
    """
    description = (req.get("description") or "").strip()
    if not description:
        raise HTTPException(status_code=400, detail="description is required")

    # Optional: extract username from token if provided
    username = ""
    if req.get("token"):
        try:
            decoded = decode_token(req["token"], private_key=False)  # Untrusted report attribution only.
            username = decoded.username if decoded.username and decoded.username != "anon" else ""
        except Exception:
            pass

    result = ch.submit_bug_report(
        description=description,
        username=username,
        email=(req.get("email") or "").strip(),
        page_url=(req.get("page_url") or "").strip(),
        app_version=(req.get("app_version") or "").strip(),
        device_info=(req.get("device_info") or "").strip(),
        browser_info=(req.get("browser_info") or "").strip(),
        error_message=(req.get("error_message") or "").strip(),
        stack_trace=(req.get("stack_trace") or "").strip(),
        screenshots=req.get("screenshots") or [],
    )

    # D70: push the report to the node's admins as a DM from the bugbot user.
    # Best-effort — the row above is already durable; a delivery failure must
    # never fail the submitter's request (deliver_bug_report swallows its own
    # errors, this guard is belt-and-suspenders).
    try:
        from app.v3.services import bugbot

        bugbot.deliver_bug_report(
            {
                "report_id": result["report_id"],
                "username": username,
                "email": (req.get("email") or "").strip(),
                "description": description,
                "page_url": (req.get("page_url") or "").strip(),
                "app_version": (req.get("app_version") or "").strip(),
                "device_info": (req.get("device_info") or "").strip(),
                "browser_info": (req.get("browser_info") or "").strip(),
                "error_message": (req.get("error_message") or "").strip(),
                "stack_trace": (req.get("stack_trace") or "").strip(),
                "screenshots": req.get("screenshots") or [],
            }
        )
    except Exception:
        log.exception("[bugbot] delivery hook failed (report %s is durable)", result["report_id"])

    return result


@router.post("/admin/bug_reports", tags=["issue-tracking"])
def admin_bug_reports(req: Token, limit: int = 100, offset: int = 0):
    """List bug reports (admin only). Screenshots excluded — too large."""
    check_admin(req)
    reports = ch.list_bug_reports(limit=limit, offset=offset)
    return {"reports": reports, "count": len(reports)}


@router.post("/admin/bug_reports/{report_id}", tags=["issue-tracking"])
def admin_bug_report_detail(report_id: str, req: Token):
    """Get a single bug report with screenshots (admin only)."""
    check_admin(req)
    report = ch.get_bug_report(report_id)
    if not report:
        raise HTTPException(status_code=404, detail="report not found")
    return report
