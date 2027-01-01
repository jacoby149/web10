"""The identity-grant holder's operator actions: list accounts, create one."""

import logging

from fastapi import APIRouter, HTTPException, Request

import app.exceptions as exceptions
import app.settings as settings
from app.services import media
from app.services.auth import get_password_hash
from app.v3.endpoints.auth import kosher
from app.v3.endpoints.auth_helper import client_id_of, provider_of
from app.v3.endpoints.auth_helper import user as _user
from app.v3.endpoints.documents import _check_app_permission
from app.v3.models.identities import CreateAccount, ListIdentities
from app.v3.services import clickhouse as ch
from app.v3.services import identities, indexes, reviews

router = APIRouter(tags=["identities"])
log = logging.getLogger(__name__)


def _holder(request: Request, data) -> tuple[str, dict]:
    human = _user(data)
    client_id = client_id_of(data)
    grant = identities.require_holder(human, client_id, provider_of(data))
    # The app in front of the human must itself be trusted with every service
    # the grant covers; a narrower app cannot borrow the operator's reach.
    for service in grant["services"]:
        _check_app_permission(request, human, service, "create", client_id)
    return human, grant


@router.post("/list")
def list_identities(request: Request, data: ListIdentities):
    """Accounts the caller may act as. No grant is an ordinary answer, not an
    error: every signed-in client asks this before drawing the admin list."""
    ungranted = {"granted": False, "services": [], "memberships": False, "accounts": []}
    if provider_of(data) != settings.PROVIDER or client_id_of(data):
        return ungranted
    human = _user(data)
    if not identities.grant_of(human):
        return ungranted
    _, grant = _holder(request, data)
    accounts = sorted(u["username"] for u in ch.list_users() if u["username"] != human)
    return {"granted": True, **grant, "accounts": accounts}


@router.post("/create")
def create_account(request: Request, data: CreateAccount):
    """Create an ordinary local account with its first groups and documents.

    No verification code, mail or session. Everything is owned by the new
    account; ``created_by`` alone names the operator.
    """
    human, _ = _holder(request, data)
    username = data.username.strip().lower()
    if not kosher(username):
        raise exceptions.BAD_USERNAME
    if not data.password.strip():
        raise exceptions.BAD_PASSWORD
    if ch.get_user(username):
        raise exceptions.EXISTS
    slugs = {g.slug for g in data.groups}
    if len(slugs) != len(data.groups) or any(not slugs.issuperset(d.slugs) for d in data.documents):
        raise HTTPException(400, "documents must name the new account's own groups")
    for group in data.groups:
        names = {r.get("name") for r in group.roles}
        if "owner" not in names or (group.public_role and group.public_role not in names):
            raise HTTPException(400, "a group needs an owner role and may only publish a role it defines")
    # Copy media first: a failed copy must leave no half-made account behind.
    copies = [{f: _copy_media(human, username, m) for f, m in d.copy_media.items()} for d in data.documents]

    created = ch.create_user(
        username=username, password_hash=get_password_hash(data.password), phone=data.phone, email=data.email
    )
    if not created:
        raise exceptions.EXISTS
    ch.set_account_property(username, identities.CREATED_BY, human)
    base = f"{settings.PROVIDER}/groups/users/{username}"
    for group in data.groups:
        gid = f"{base}/{group.slug}"
        ch.create_group(
            gid, group.roles, group.join_policy, group.discoverable, group.tags, group.membership_visibility
        )
        ch.add_group_member(gid, username, "owner")
        if group.public_role:
            ch.add_group_member(gid, "anyone", group.public_role)
    for document, copied in zip(data.documents, copies, strict=True):
        body = dict(document.body)
        for field, metadata in copied.items():
            body[field] = ch.confirm_media_upload(username, metadata)["doc_id"]
        doc = ch.insert_document(
            author_key=username,
            service=document.service,
            body=body,
            tags=body.get("tags", []),
            posted_by=username,
        )
        slugs = [f"{base}/{slug}" for slug in document.slugs]
        reviews.hold(doc["doc_id"], document.service, username, human, body, slugs)
        ch.attach_doc_to_groups(doc["doc_id"], slugs)
        indexes.refresh(document.service, username, doc["doc_id"])
    log.info("[identities] account created: groups=%d documents=%d", len(data.groups), len(data.documents))
    return {"username": username, "created_by": human}


def _copy_media(owner: str, username: str, doc_id: str) -> dict:
    """Copy the caller's own image into the new account's storage namespace, so
    the account does not depend on the operator's files."""
    record = ch.get_document(doc_id, owner)
    body = (record or {}).get("body") or {}
    key = body.get("object_key")
    if (
        not record
        or record["service"] != "media_metadata"
        or not str(body.get("mime_type", "")).startswith("image/")
        or not isinstance(key, str)
        or not key.startswith(f"{owner}/")
    ):
        raise HTTPException(404, "owned image not found")
    target = media.make_object_key(username, key.rsplit("/", 1)[-1])
    media.get_s3_client().copy_object(
        Bucket=settings.S3_BUCKET, Key=target, CopySource={"Bucket": settings.S3_BUCKET, "Key": key}
    )
    fields = ("filename", "mime_type", "size_bytes", "width", "height", "alt_text", "service")
    return {**{f: body.get(f) for f in fields}, "object_key": target}
