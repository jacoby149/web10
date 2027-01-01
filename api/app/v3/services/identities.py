"""Node-local identity grants: one account may act as other local accounts.

The grant is data on an account (``account_properties``), not a role or a
username check. Its value names the document services it covers, so the node
never learns an app's concepts (D60):

    {"services": ["posts", "comments", "reactions"], "memberships": true}

It never mints a credential for the assumed account. The app-contract gate and
``posted_by`` stay on the human who holds the grant.
"""

import json
import logging

from fastapi import HTTPException

import app.settings as settings
from app.v3.service_names import canonical_service
from app.v3.services import clickhouse as ch

log = logging.getLogger(__name__)

GRANT = "assume_identities"
CREATED_BY = "created_by"
DENIED = "no permission to act as this identity"


def is_account(author: str | None) -> bool:
    """A bare username, as opposed to a group id or a foreign principal."""
    return bool(author) and "/" not in author


def grant_of(username: str) -> dict | None:
    """The live grant held by ``username``. Malformed data grants nothing, and
    neither does any grant on a node that is not a demo (ADMIN_ACT_AS_ANYONE)."""
    if not settings.ADMIN_ACT_AS_ANYONE:
        return None
    raw = ch.get_account_property(username, GRANT)
    if not raw:
        return None
    try:
        grant = json.loads(raw)
        services = [canonical_service(s) for s in grant["services"]]
    except (ValueError, TypeError, KeyError):
        log.warning("[identities] malformed grant ignored")
        return None
    return {"services": services, "memberships": grant.get("memberships") is True}


def set_grant(username: str, services: list[str] | None, memberships: bool = True) -> None:
    """Operator action: store the grant on one account, or remove it (None)."""
    if services is None:
        ch.set_account_property(username, GRANT, "")
        return
    if not ch.get_user(username):
        raise ValueError("no such account")
    value = {"services": [canonical_service(s) for s in services], "memberships": memberships}
    ch.set_account_property(username, GRANT, json.dumps(value))


def require_holder(human: str, client_id: str | None, provider: str | None) -> dict:
    """The caller's grant, or 403. A delegated app token never carries it."""
    grant = None if client_id or (provider and provider != settings.PROVIDER) else grant_of(human)
    if not grant:
        raise HTTPException(status_code=403, detail=DENIED)
    return grant


def require_service(human: str, target: str, service: str, client_id: str | None, provider: str | None = None) -> None:
    """May ``human`` act as local account ``target`` on ``service``?"""
    grant = require_holder(human, client_id, provider)
    if canonical_service(service) not in grant["services"] or not ch.get_user(target):
        raise HTTPException(status_code=403, detail=DENIED)
    log.info("[identities] assumed action authorized: service=%s", service)


def require_memberships(human: str, target: str, client_id: str | None, provider: str | None) -> None:
    grant = require_holder(human, client_id, provider)
    if not grant["memberships"] or not ch.get_user(target):
        raise HTTPException(status_code=403, detail=DENIED)


def can_target(group_id: str, author: str, service: str, human: str) -> bool:
    """May ``author``'s document attach here when ``human`` is acting?"""
    if author != human and is_account(author) and not visible_group(group_id, human):
        return False
    return ch.can_write_group(group_id, author, service) or ch.can_submit_to_group(group_id, author, service)


def visible_group(group_id: str, human: str) -> bool:
    """An assumed account's private groups (its messages) stay out of reach:
    only groups where the human has some standing are listed or changed. A
    followers group has a public grant; a message group has none."""
    return bool(ch.effective_role_perms(group_id, human, authenticated=True))
