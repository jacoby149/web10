"""Approval before publishing (D133): who decides when a document may be seen.

KB: knowledge-base/web10-v3/groups/reviews.md

``create`` on a service publishes, ``submit`` waits for approval. The status belongs to
one document in one group, and only the node writes it. Two things ask for approval:

* the group, when the author's role there has ``submit`` without ``create``;
* the node, when its admin turned review on for the service.

A node hold can only be cleared by a node admin. People own their followers group, so
otherwise they would approve themselves.
"""

import logging
from dataclasses import dataclass

from app.v3.service_names import canonical_service
from app.v3.services import clickhouse as ch
from app.v3.services import indexes, moderation

log = logging.getLogger(__name__)

PUBLIC_KEYS = ("anyone", "authenticated", "anon")


class ReviewRefused(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status, self.detail = status, detail


@dataclass(frozen=True)
class Rules:
    scope: str = "off"
    services: tuple[str, ...] = ()
    trusted: tuple[str, ...] = ()
    since: int = 0


def rules() -> Rules:
    """The node's settings. A failed read raises, so the write fails instead of
    publishing something that should have waited."""
    from app.services import config

    saved = config.get_config()
    scope = saved.get("review_scope")
    if scope not in ("discover", "public"):
        return Rules()
    return Rules(
        scope,
        tuple(saved.get("review_services") or ()),
        (*(saved.get("review_trusted_users") or ()), *config.list_admins()),
        int(saved.get("review_since") or 0),
    )


def _is_public(
    group_id: str,
    service: str,
    *,
    roles: list | None = None,
    join_policy: str | None = None,
    added: tuple | None = None,
) -> bool:
    """Can people outside the group read this, or let themselves in? The keyword
    arguments describe a change that has not been made yet."""
    group = ch.get_group(group_id)
    if not group:
        return False
    if (join_policy or group.get("join_policy")) == "open":
        return True
    by_name = {r.get("name"): r for r in (roles or group.get("roles") or []) if isinstance(r, dict)}
    for key in PUBLIC_KEYS:
        if added and added[0] == key:
            role = added[1]
        else:
            member = ch.get_group_member(group_id, key)
            role = member["role"] if member else None
        if role is None:
            continue
        # A literal "anon" member reads like any member, whatever its role says.
        if key == "anon" or ch._effective_allows(ch._normalize_role_perms(by_name.get(role, {})), service, "readAll"):
            return True
    return False


def _needed(group_id: str, service: str, author: str, human: str, rule: Rules) -> str | None:
    """Who has to approve this: "node", "group", or nobody."""
    if (
        rule.scope != "off"
        and service in rule.services
        and human not in rule.trusted
        and (group_id == ch.DISCOVER_GROUP_ID or (rule.scope == "public" and _is_public(group_id, service)))
    ):
        return "node"
    group = ch.get_group(group_id)
    if not group or not any(
        "submit" in ops
        for role in group.get("roles") or []
        for ops in ch._normalize_role_perms(role).values()
    ):  # fmt: skip
        return None
    perms = ch.effective_role_perms(group_id, author, authenticated=True)
    if ch._effective_allows(perms, service, "create") or not ch._effective_allows(perms, service, "submit"):
        return None
    return "group"


def hold(
    doc_id: str,
    service: str,
    author: str,
    human: str,
    body: dict,
    groups: list[str],
    rule: Rules | None = None,
    *,
    acting: str | None = None,
    attached: list[str] = (),
    changed: bool = True,
) -> list[str]:
    """Keep a document out of the groups where it still needs approval. Call this BEFORE
    attaching or saving the new text. Returns the groups it is waiting for.

    ``acting`` is a group the human already proved they may publish as. ``attached`` are
    the groups it is in now: those only need a new look when the text changed."""
    rule = rule or rules()
    service = canonical_service(service)
    pending = []
    for group_id in dict.fromkeys(groups):
        if group_id in attached and not changed:
            continue
        needed = _needed(group_id, service, author, human, rule)
        if needed == "group" and group_id == acting:
            needed = None
        if not needed:
            continue
        review = ch.get_review(group_id, doc_id) or {}
        # Editing or re-adding a revoked document does not put it back in the queue.
        state = "revoked" if review.get("state") == "revoked" else "pending"
        if state == "pending":
            pending.append(group_id)
        ch.save_review(
            group_id,
            doc_id,
            state,
            author_key=author,
            submitted_by=human,
            reasons=_reasons(human, body),
            node=needed == "node" or bool(review.get("node")),
        )
    if pending:
        log.info("[reviews] waiting for approval: service=%s groups=%d", service, len(pending))
    return pending


def _reasons(human: str, body: dict) -> list[str]:
    """Words for the reviewer to look at. They never decide anything here."""
    try:
        return moderation.should_auto_hide(human, moderation.extract_text(body))
    except Exception as e:
        log.warning("[reviews] word check skipped: %s", type(e).__name__)
        return []


def before_opening(
    group_id: str, *, roles: list | None = None, join_policy: str | None = None, added: tuple | None = None
) -> None:
    """Call before a change that may open a private group. What was posted there without
    review waits for it, so nobody can post in private and then open the door."""
    if added and added[0] not in PUBLIC_KEYS:
        return
    rule = rules()
    if rule.scope != "public":
        return
    change = {"roles": roles, "join_policy": join_policy, "added": added}
    opened = [s for s in rule.services if not _is_public(group_id, s) and _is_public(group_id, s, **change)]
    if opened:
        ch.hold_unreviewed(group_id, opened, rule.since, list(rule.trusted))
        log.info("[reviews] group opened: services=%d", len(opened))


# decision -> (statuses it applies to, new status). None is a live document without a record.
DECISIONS = {
    "approve": (("pending", "rejected", "revoked"), "approved"),
    "reject": (("pending",), "rejected"),
    "revoke": ((None, "", "approved"), "revoked"),
}


def decide(
    group_id: str,
    doc: dict,
    decision: str,
    *,
    reviewer: str,
    in_group: bool,
    admin: bool,
    version: str | None,
    note: str,
) -> str:
    """Change one document's status in one group. ``in_group`` and ``admin`` say which
    authority the reviewer has. Returns the new status."""
    if group_id not in ch.get_doc_groups(doc["doc_id"]):
        raise ReviewRefused(404, "this document is not in that group")
    review = ch.get_review(group_id, doc["doc_id"])
    node = bool(review and review["node"])
    # A group may always take something down. Only an admin can undo a node decision.
    if not admin and (not in_group or (node and decision != "revoke")):
        raise ReviewRefused(403, "only a node admin can decide this")
    allowed, state = DECISIONS[decision]
    current = review["state"] if review else None
    if current not in allowed:
        raise ReviewRefused(409, f"cannot {decision} a document that is {current or 'already published'}")
    if decision == "approve" and version != doc["updated_at"]:
        raise ReviewRefused(409, "the author changed this while you were looking; review it again")
    record = {
        "author_key": doc["author_key"],
        "submitted_by": (review or {}).get("submitted_by") or doc.get("posted_by") or doc["author_key"],
        "reasons": (review or {}).get("reasons") or [],
        # What an admin took down without a role in the group stays an admin's call.
        "node": node or not in_group,
    }
    ch.save_review(group_id, doc["doc_id"], state, reviewer=reviewer, note=note, **record)
    if decision == "approve":
        # An edit that landed after the check above was not what the reviewer read.
        now = ch.get_document(doc["doc_id"], doc["author_key"])
        if not now or now["updated_at"] != version:
            ch.save_review(group_id, doc["doc_id"], "pending", **record)
            state = "pending"
    indexes.refresh(doc["service"], doc["author_key"], doc["doc_id"])
    log.info("[reviews] %s: service=%s status=%s", decision, doc["service"], state)
    if decision == "approve" and state == "pending":
        raise ReviewRefused(409, "the author changed this while you were looking; review it again")
    return state
