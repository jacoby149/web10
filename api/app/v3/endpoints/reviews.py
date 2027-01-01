import logging

from fastapi import APIRouter, HTTPException

import app.exceptions as exceptions
import app.settings as settings
from app.models.auth import Token
from app.services.auth import check_admin, decode_token
from app.v3.endpoints.auth_helper import user as _user
from app.v3.models.reviews import MyReviews, ReviewDecision, ReviewQueue
from app.v3.services import clickhouse as ch
from app.v3.services import reviews

router = APIRouter(tags=["reviews"])
log = logging.getLogger(__name__)


def _is_admin(token: str) -> bool:
    try:
        return check_admin(Token(token=token))
    except Exception:
        return False


def _keys(token: str, user: str) -> tuple[str, str]:
    """Member rows use the bare name or the full principal (D84)."""
    return user, f"{decode_token(token, private_key=False).provider or settings.PROVIDER}/users/{user}"


@router.post("/queue")
def review_queue(data: ReviewQueue):
    """Documents with this status, for a group's moderators or a node admin. ``can_decide``
    is false when the node asked for the approval and the caller is not an admin."""
    user = _user(data)
    admin, keys = _is_admin(data.token), _keys(data.token, user)
    services = [data.service] if data.service else None
    if not admin:
        if not data.group_id or not any(ch.can_moderate_group(data.group_id, key) for key in keys):
            raise exceptions.CRUD
    rows = ch.list_reviews(data.status, group_id=data.group_id, services=services, limit=data.limit, offset=data.offset)
    more = len(rows) == data.limit
    if not admin:
        mine = {
            s: any(ch.can_moderate_service(data.group_id, k, s) for k in keys) for s in {r["service"] for r in rows}
        }
        rows = [row for row in rows if mine[row["service"]]]
    for row in rows:
        row["can_decide"] = admin or not row["node"]
    return {
        "items": ch.resolve_media_urls_in_docs(rows),
        "next_offset": data.offset + data.limit if more else None,
    }


@router.post("/decide")
def decide(data: ReviewDecision):
    """Approve, reject or revoke one document in each named group."""
    user = _user(data)
    doc = ch.get_document_any_author(data.doc_id)
    admin, keys = _is_admin(data.token), _keys(data.token, user)
    allowed = {
        group: bool(doc) and any(ch.can_moderate_service(group, key, doc["service"]) for key in keys)
        for group in data.group_ids
    }
    # The same answer for a missing document, so this does not reveal which ids exist.
    if not admin and not all(allowed.values()):
        raise exceptions.CRUD
    if not doc:
        raise exceptions.ENTRY_NOT_FOUND
    results = {}
    for group, in_group in allowed.items():
        try:
            results[group] = reviews.decide(
                group,
                doc,
                data.decision,
                reviewer=user,
                in_group=in_group,
                admin=admin,
                version=data.version,
                note=data.note.strip(),
            )
        except reviews.ReviewRefused as refused:
            if len(data.group_ids) == 1:
                raise HTTPException(status_code=refused.status, detail=refused.detail) from refused
            results[group] = {"error": refused.detail}
    return {"doc_id": data.doc_id, "groups": results}


@router.post("/mine")
def my_reviews(data: MyReviews):
    """The caller's own documents that went through review, with each status and note."""
    user = _user(data)
    rows = ch.list_reviews(
        data.status,
        author=user,
        services=[data.service] if data.service else None,
        limit=data.limit,
        offset=data.offset,
    )
    for row in rows:
        # Authors see what was decided and why, not who decided.
        row.pop("reviewed_by")
    return {
        "items": ch.resolve_media_urls_in_docs(rows),
        "next_offset": data.offset + data.limit if len(rows) == data.limit else None,
    }
