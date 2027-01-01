from types import SimpleNamespace

from fastapi import APIRouter, HTTPException

import app.exceptions as exceptions
import app.settings as settings
from app.models.auth import Token
from app.services.auth import check_admin, decode_token
from app.v3.endpoints.auth_helper import client_id_of, provider_of, user_or_anon
from app.v3.endpoints.auth_helper import principal as _principal
from app.v3.endpoints.auth_helper import user as _user
from app.v3.models import (
    AcceptInvite,
    AddGroupMember,
    BlockUserInGroup,
    CountGroupMembers,
    CreateGroup,
    DeclineInvite,
    DeleteGroup,
    GetGroup,
    HideDoc,
    InviteMember,
    JoinGroup,
    JoinRequestOp,
    LeaveGroup,
    ListGroupMembers,
    ListHiddenDocs,
    ListJoinRequests,
    ListMyGroups,
    RemoveGroupMember,
    SetSharing,
    UnhideDoc,
    UpdateGroup,
)
from app.v3.models.common import TokenOnly
from app.v3.services import clickhouse as ch
from app.v3.services import identities, reviews

router = APIRouter(tags=["group-contracts"])


def _require_group_permission(group_id: str, user: str, permission: str, provider: str | None = None):
    """Check that the user's effective role grants the management `permission`
    (D58 — management ops live under the reserved 'group' key; the legacy flat
    shape is checked via the '*' wildcard during the transition). Raises CRUD
    if not granted, ENTRY_NOT_FOUND if the group doesn't exist.

    D84: member rows live under the canonical principal
    ``{provider}/users/{user}``; legacy rows under the bare username. Either
    form grants management permission."""
    if not ch.get_group(group_id):
        raise exceptions.ENTRY_NOT_FOUND
    if provider and ch.has_mgmt_permission(group_id, f"{provider}/users/{user}", permission):
        return
    if not ch.has_mgmt_permission(group_id, user, permission):
        raise exceptions.CRUD


def _add_member(group_id: str, member_key: str, role: str) -> None:
    """Every route that lets someone name the member. ``anyone`` opens the group."""
    reviews.before_opening(group_id, added=(member_key, role))
    ch.add_group_member(group_id, member_key, role)


def _require_moderation(group_id: str, user: str, token: str, service: str):
    """Gate for hiding/unhiding content from a group's discover.

    A member whose role grants `hideAll` on the doc's service can moderate that
    content (D58: `hideAll` is a content op, scoped to the service key, not the
    structural 'group' key). The node admin can moderate ANY group — this is how
    the public board (which has no moderator role) gets moderated.
    """
    provider = decode_token(token, private_key=False).provider or settings.PROVIDER
    if ch.can_moderate_service(group_id, f"{provider}/users/{user}", service) or ch.can_moderate_service(
        group_id, user, service
    ):
        return
    check_admin(Token(token=token))


def _require_moderation_any(group_id: str, user: str, token: str):
    """Gate for listing hidden docs (a moderation read, no specific doc/service).

    A member whose role grants `hideAll` on any service can list the group's
    hidden docs. The node admin can moderate ANY group.
    """
    provider = decode_token(token, private_key=False).provider or settings.PROVIDER
    if ch.can_moderate_group(group_id, f"{provider}/users/{user}") or ch.can_moderate_group(group_id, user):
        return
    check_admin(Token(token=token))


def _normalize_member_key(user: str) -> str:
    """Normalize a user identifier to the form the node stores as ``member_key``.

    The node writes ``member_key`` from the JWT's ``username`` claim (the bare
    username) on every write path (join, create, the owner row), and the
    ``/list`` read matches on that bare form. The ``/by-user`` ``user`` param is
    documented to accept either the bare username (v3 same-node) or the full
    ``provider/username`` form; both must resolve to the same rows. Providers
    are hostnames and usernames are ``[a-z0-9-]`` (no ``/``), so ``provider/
    username`` carries exactly one slash — the username is the last segment.
    A bare username (no ``/``) is returned unchanged.

    A **group_id** (``{provider}/groups/…``) is a legitimate member key too —
    a group can be a member of another group (e.g. a group collection's owner
    is the group, not a person). The node stores it verbatim, so it must be
    matched verbatim: return it unchanged. The ``/groups/`` marker is the
    discriminator — a ``provider/username`` key never contains it (usernames
    are ``[a-z0-9-]``).
    """
    if "/groups/" in user:
        return user
    return user.rsplit("/", 1)[-1] if "/" in user else user


def _parse_group_id(group_id: str) -> tuple[str, str]:
    """Extract (owner, slug) from a group_id.

    Two shapes: created groups are ``{provider}/groups/users/{creator}/{slug}``
    (the creator is the owner); the well-known groups (discover board, DMs) are
    ``{provider}/groups/{owner}/{slug}``. The slug is the fallback display name
    (when a group has no identity record).
    """
    parts = group_id.split("/")
    if "groups" in parts:
        idx = parts.index("groups")
        # {provider}/groups/users/{creator}/{slug} — created groups
        if idx + 3 < len(parts) and parts[idx + 1] == "users":
            return parts[idx + 2], parts[idx + 3]
        # {provider}/groups/{owner}/{slug} — discover board, DM groups
        if idx + 2 < len(parts):
            return parts[idx + 1], parts[idx + 2]
    if len(parts) >= 2:
        return parts[-2], parts[-1]
    return "", group_id


def _permission_summary(roles: list[dict]) -> str:
    """A short digest of what a baseline member can do, for the directory card.

    Uses the least-privileged role (the last entry, by convention — the role a
    new member gets), so the card describes the member experience, not the
    owner's.
    """
    if not roles:
        return ""
    base = roles[-1]
    # D58: handle both the per-service map shape {service: [ops]} and the
    # legacy flat list — flatten to a deduped op digest either way.
    perms = base.get("permissions")
    if isinstance(perms, dict):
        ops = [op for svc_ops in perms.values() for op in svc_ops]
    else:
        ops = list(perms or [])
    seen = set()
    uniq = [o for o in ops if not (o in seen or seen.add(o))]
    return f"{base.get('name', 'member')}: {', '.join(uniq)}" if uniq else base.get("name", "member")


def _require_private_storage(data: CreateGroup, creator: str, client_id: str) -> None:
    """A connected app may only make a group to keep the person's own data in:
    private, no other members, and no service beyond what they approved."""
    approved = ch.get_app_permissions(creator, "", client_id=client_id)
    services = {s for role in data.roles for s in role.get("permissions", {}) if s != "group"}
    if (
        data.join_policy not in ("invite", "invite_only")
        or data.discoverable
        or data.membership_visibility == "public"
        or any(m.get("member_key") != creator for m in data.members)
        or not services
        or any("create" not in approved.get(s, []) for s in services)
    ):
        raise HTTPException(status_code=403, detail="A connected app can only create private storage for its own data.")


@router.post("/create")
def create_group(data: CreateGroup):
    """Create a group with roles and initial members.

    Idempotent: re-creating an existing group does not append duplicate
    group_contracts or group_members rows. Demo apps re-send the
    group-creation contract on every login (the return run), so without this
    guard each login appends a second row for the same group_id.
    """
    creator = _user(data, delegated=True)
    decoded = decode_token(data.token, private_key=True)
    if decoded.client_id:
        _require_private_storage(data, creator, decoded.client_id)
    group_id = f"{data.name.lower().replace(' ', '-')}"
    group_id = f"{decoded.provider}/groups/users/{creator}/{group_id}"

    if not ch.get_group(group_id):
        ch.create_group(
            group_id, data.roles, data.join_policy, data.discoverable, data.tags, data.membership_visibility
        )

    for m in data.members:
        if not ch.get_group_member(group_id, m["member_key"]):
            _add_member(group_id, m["member_key"], m.get("role", "member"))

    for m in data.members:
        if not ch.get_group_member(group_id, m["member_key"]):
            _add_member(group_id, m["member_key"], m.get("role", "member"))

    # The creator is the owner by definition. This guards against clients that
    # pass the creator's member row in a key form the node's permission checks
    # do not resolve (the "dead group" bug). It is a no-op when the contract
    # has no owner role or the creator is already the owner.
    ch.ensure_creator_owner(group_id, creator, data.roles)

    return {"group_id": group_id}


@router.post("/list")
def get_my_groups(data: ListMyGroups):
    """Get all groups the user belongs to.

    ``tags`` (D78): an optional server-side tag filter — only groups carrying
    every given tag are returned (My Groups = ``["web10-social-group"]``).

    Owner self-heal: for every user-created group (``{provider}/groups/users/
    {creator}/…``) whose creator is the caller, the creator's member row is
    re-pointed to ``owner`` when it is missing or drifted. The ``/list`` read
    is the app's group-discovery seam (the client's ``ensureFollowers`` heal
    keys off it) — healing here breaks the dead-group ratchet where a missing
    owner row made the client join as ``member``, which never upgrades back,
    leaving the creator locked out of their own followers group (profile
    posts, moderation). Idempotent: a no-op when the creator is already the
    owner or the contract defines no owner role.
    """
    user = _principal(data, delegated=True)
    if identities.is_account(data.author_as):
        identities.require_service(user, data.author_as, data.service, client_id_of(data), provider_of(data))
        return [
            g for g in ch.get_user_groups(data.author_as, data.tags) if identities.visible_group(g["group_id"], user)
        ]
    if data.author_as:
        if not ch.get_group(data.author_as):
            raise HTTPException(status_code=404, detail="group not found")
        perms = ch.effective_role_perms(data.author_as, user, authenticated=True)
        if not ch._effective_allows(perms, data.service, "create"):
            raise HTTPException(status_code=403, detail="no permission to act as this group")
        return ch.get_user_groups(data.author_as, data.tags)
    groups = ch.get_user_groups(user, data.tags)
    if "/" in user:
        # Certified foreign membership keys never imply local creator ownership.
        return groups
    # Phase A must migrate local writers/readers together. Until then, heal
    # only the existing local key: a read must not create a second owner row.
    for g in groups:
        creator, _slug = _parse_group_id(g["group_id"])
        if creator == user:
            ch.heal_followers_group_owner(g["group_id"], user)
    return groups


@router.post("/get")
def get_group(data: GetGroup):
    """Get group details."""
    _principal(data)
    group = ch.get_group(data.group_id)
    if not group:
        raise exceptions.ENTRY_NOT_FOUND
    return group


@router.post("/update")
def update_group(data: UpdateGroup):
    """Update group settings (requires group manageRoles permission)."""
    user = _user(data)
    # D58/D84: require structural manageRoles permission under canonical or
    # legacy member key — plain membership must not rewrite roles or policy.
    provider = decode_token(data.token, private_key=False).provider or settings.PROVIDER
    _require_group_permission(data.group_id, user, "manageRoles", provider=provider)

    existing = ch.get_group(data.group_id)
    if not existing:
        raise exceptions.ENTRY_NOT_FOUND

    # discoverable follows the same gate as the rest of the update (a member);
    # None leaves it unchanged.
    discoverable = data.discoverable if data.discoverable is not None else existing["discoverable"]
    # tags (D78): None leaves it unchanged; a list replaces.
    # membership_visibility (D80): None leaves it unchanged; 'public' /
    # 'hidden' sets it (the by-user enumeration's visibility policy).
    membership_visibility = (
        data.membership_visibility
        if data.membership_visibility is not None
        else existing.get("membership_visibility", "hidden")
    )
    if data.roles or data.join_policy:
        reviews.before_opening(data.group_id, roles=data.roles, join_policy=data.join_policy)
    result = ch.update_group(
        data.group_id,
        roles=data.roles or existing["roles"],
        join_policy=data.join_policy or existing["join_policy"],
        discoverable=discoverable,
        tags=data.tags if data.tags is not None else existing.get("tags", []),
        membership_visibility=membership_visibility,
    )
    return result


@router.post("/members/list")
def get_group_members(data: ListGroupMembers):
    """Get group members (D80).

    Visibility is governed by the group's ``membership_visibility`` policy:
    - ``public`` → anyone (anon included) can enumerate the members.
    - ``hidden`` → only a member of the group (the existing gate).

    This is what makes a followers group's member list a public read (the
    social graph is public — the thesis) while a dm group's stays private
    (who you're DMing is not enumerable).
    """
    group = ch.get_group(data.group_id)
    if not group:
        raise exceptions.ENTRY_NOT_FOUND
    if group.get("membership_visibility") != "public":
        # Hidden (or legacy) group — the existing member-only gate. D84:
        # member rows live under the canonical principal; legacy rows under
        # the bare username. Either form counts.
        user = _user(data)
        provider = decode_token(data.token, private_key=False).provider or settings.PROVIDER
        if not ch.is_group_member(data.group_id, f"{provider}/users/{user}") and not ch.is_group_member(
            data.group_id, user
        ):
            raise exceptions.CRUD
    return ch.get_group_members(data.group_id, limit=data.limit, offset=data.offset)


@router.post("/members/count")
def count_group_members(data: CountGroupMembers):
    """Who is in each of these groups, as numbers. Same visibility as ``/members/list``:
    a hidden group the reader is not in is left out, exactly like one that does not exist.

    ``joined`` counts people by role, without the group's creator and without the
    ``anyone`` / ``authenticated`` / ``anon`` rows. ``my_role`` is the reader's own role,
    or null. ``matching`` is how many of ``members`` are among those counted.
    """
    reader = _principal(data) if data.token else None
    return {"groups": ch.count_group_members(data.group_ids, reader, data.members)}


@router.post("/members/add")
def add_group_member(data: AddGroupMember):
    """Add a member to a group."""
    user = _user(data)
    _require_group_permission(
        data.group_id,
        user,
        "assignRoles",
        provider=(decode_token(data.token, private_key=False).provider or settings.PROVIDER),
    )
    _add_member(data.group_id, data.member_key, data.role)
    return {"group_id": data.group_id, "member_key": data.member_key, "role": data.role}


@router.post("/members/remove")
def remove_group_member(data: RemoveGroupMember):
    """Remove a member from a group."""
    user = _user(data)
    _require_group_permission(
        data.group_id,
        user,
        "revokeRoles",
        provider=(decode_token(data.token, private_key=False).provider or settings.PROVIDER),
    )
    ch.remove_group_member(data.group_id, data.member_key)
    return {"group_id": data.group_id, "member_key": data.member_key, "status": "removed"}


def _membership_actor(data) -> str:
    """Whose membership changes: the caller, or a local account they assume.
    An assumed account's private groups are refused, not revealed."""
    user = _principal(data)
    if not data.author_as:
        return user
    if not identities.is_account(data.author_as):
        raise HTTPException(status_code=403, detail=identities.DENIED)
    identities.require_memberships(user, data.author_as, client_id_of(data), provider_of(data))
    if ch.get_group(data.group_id) and not identities.visible_group(data.group_id, user):
        raise HTTPException(status_code=403, detail=identities.DENIED)
    return data.author_as


@router.post("/join")
def join_group(data: JoinGroup):
    """Join a group (open or request)."""
    user = _membership_actor(data)
    existing = ch.get_group(data.group_id)
    if not existing:
        raise exceptions.ENTRY_NOT_FOUND
    if data.author_as:
        # Joining again must not turn an owner row into a member row.
        current = ch.get_group_member(data.group_id, user)
        if current:
            return {"group_id": data.group_id, "member_key": user, "role": current["role"]}

    if existing["join_policy"] == "open":
        # Locals retain bare keys; foreigners use their certified exact principal.
        ch.add_group_member(data.group_id, user, "member")
        return {"group_id": data.group_id, "member_key": user, "role": "member"}
    elif existing["join_policy"] == "request":
        ch.create_join_request(data.group_id, user, "pending")
        return {"group_id": data.group_id, "status": "pending"}
    else:
        raise exceptions.CRUD


@router.post("/invite")
def invite_member(data: InviteMember):
    """Invite a member to a group."""
    user = _user(data)
    _require_group_permission(
        data.group_id,
        user,
        "assignRoles",
        provider=(decode_token(data.token, private_key=False).provider or settings.PROVIDER),
    )
    ch.create_join_request(data.group_id, data.member_key, "invited", data.role)
    return {"group_id": data.group_id, "invited_key": data.member_key, "status": "invited"}


@router.post("/accept-invite")
def accept_invite(data: AcceptInvite):
    """Accept a group invite or join request."""
    user = _principal(data)
    if not ch.has_pending_or_invited_request(data.group_id, user):
        raise exceptions.CRUD
    pending = ch.get_pending_requests(data.group_id)
    invite = next((r for r in pending if r["requester_key"] == user), None)
    if not invite or invite.get("status") != "invited":
        # A pending request needs manager approval; it is not a self-accept invitation.
        raise exceptions.CRUD
    role = invite.get("role") or "member"
    ch.resolve_join_request(data.group_id, user, "approved")
    ch.add_group_member(data.group_id, user, role)
    return {"group_id": data.group_id, "role": role}


@router.post("/decline-invite")
def decline_invite(data: DeclineInvite):
    """Decline a group invite or join request."""
    user = _principal(data)
    if not ch.has_pending_or_invited_request(data.group_id, user):
        raise exceptions.CRUD
    ch.resolve_join_request(data.group_id, user, "declined")
    return {"group_id": data.group_id, "status": "declined"}


@router.post("/leave")
def leave_group(data: LeaveGroup):
    """Leave a group."""
    user = _membership_actor(data)
    if data.author_as and (ch.get_group_member(data.group_id, user) or {}).get("role") == "owner":
        raise HTTPException(status_code=403, detail=identities.DENIED)
    ch.remove_group_member(data.group_id, user)
    return {"group_id": data.group_id, "member_key": user, "status": "left"}


@router.post("/requests/join/list")
def list_join_requests(data: ListJoinRequests):
    """List pending join/invite requests for a group (owner/moderator only)."""
    user = _user(data)
    _require_group_permission(
        data.group_id,
        user,
        "assignRoles",
        provider=(decode_token(data.token, private_key=False).provider or settings.PROVIDER),
    )
    return ch.get_pending_requests(data.group_id)


@router.post("/requests/join/approve")
def approve_join_request(data: JoinRequestOp):
    """Approve a pending join or invite request (owner/moderator only)."""
    user = _user(data)
    _require_group_permission(
        data.group_id,
        user,
        "assignRoles",
        provider=(decode_token(data.token, private_key=False).provider or settings.PROVIDER),
    )
    if not ch.has_pending_or_invited_request(data.group_id, data.requester_key):
        raise exceptions.CRUD
    pending = ch.get_pending_requests(data.group_id)
    invite = next((r for r in pending if r["requester_key"] == data.requester_key), None)
    role = invite.get("role", "member") if invite and invite.get("role") else "member"
    ch.resolve_join_request(data.group_id, data.requester_key, "approved")
    _add_member(data.group_id, data.requester_key, role)
    return {"group_id": data.group_id, "requester_key": data.requester_key, "status": "approved", "role": role}


@router.post("/requests/join/deny")
def deny_join_request(data: JoinRequestOp):
    """Deny a pending join or invite request (owner/moderator only)."""
    user = _user(data)
    _require_group_permission(
        data.group_id,
        user,
        "assignRoles",
        provider=(decode_token(data.token, private_key=False).provider or settings.PROVIDER),
    )
    if not ch.has_pending_or_invited_request(data.group_id, data.requester_key):
        raise exceptions.CRUD
    ch.resolve_join_request(data.group_id, data.requester_key, "denied")
    return {"group_id": data.group_id, "requester_key": data.requester_key, "status": "denied"}


@router.post("/manages")
def get_groups_manages(data: TokenOnly):
    """Get groups where the user has management permissions."""
    user = _user(data)
    return ch.get_groups_manages(user)


# ---------------------------------------------------------------------------
# The group directory + detail (D53). The directory is the minimal, canonical,
# anon-browsable list of discoverable groups. The detail is the flexible,
# principal-based read of a group by ID (unlisted-model: reachable for any
# existing group; posts gated by the reader's membership).
# ---------------------------------------------------------------------------


@router.get("/directory")
def list_directory(limit: int = 50, offset: int = 0, sort: str = "name", q: str = ""):
    """The public group directory: the minimal list of discoverable groups.

    Anon (no token needed). Returns id, name (the slug), owner, join policy,
    member count (platform-computed, unhackable), and a permission summary. No
    face, no posts — the group's *face* (rich name, banner, tags) is app data
    in an app-named identity service (D60); a surface fetches it separately and
    composes it with this list. A view over group_contracts ⋈ group_members.
    """
    if sort not in {"name", "popular", "newest"} or not 1 <= limit <= 100 or offset < 0 or len(q) > 100:
        raise HTTPException(status_code=400, detail="Invalid directory page or sort")
    groups = ch.list_discoverable_groups(limit=limit, offset=offset, sort=sort, q=q.strip())
    group_ids = [g["group_id"] for g in groups]
    counts = ch.group_member_counts(group_ids)
    out = []
    for g in groups:
        gid = g["group_id"]
        owner, slug = _parse_group_id(gid)
        out.append(
            {
                "group_id": gid,
                "name": slug,
                "owner": owner,
                "slug": slug,
                "join_policy": g["join_policy"],
                "member_count": counts.get(gid, 0),
                "created_at": g.get("created_at"),
                "permission_summary": _permission_summary(g["roles"]),
            }
        )
    return {"groups": out, "limit": limit, "offset": offset, "sort": sort, "q": q}


@router.get("/by-user")
def list_user_groups(user: str, tag: str | None = None, limit: int = 50, offset: int = 0, count: bool = False):
    """D80: the public "what groups is user X in?" read.

    Anon (no token needed). Returns the user's memberships in **public-
    visibility groups only** (``membership_visibility == 'public'``) — hidden
    groups (dm / close-friends) never surface, so a reader can never enumerate
    who X is DMing. Optional ``tag`` filter (the D78 tag column, e.g. the
    followers tag for the following-list). Paged (``limit`` / ``offset``). Each
    row carries the group's metadata (tags, join_policy, discoverable) alongside
    the membership (role, joined_at) so the app renders rich cards in one
    round-trip.

    ``user`` is the member key — the bare username (v3 same-node) or the full
    ``provider/username`` form; both resolve to the same membership rows.

    ``count`` adds ``roles``: how many of these groups, over every page, by role.
    """
    groups = ch.get_user_public_groups(_normalize_member_key(user), tag=tag, limit=limit, offset=offset)
    out = []
    for g in groups:
        owner, slug = _parse_group_id(g["group_id"])
        out.append(
            {
                "group_id": g["group_id"],
                "name": slug,
                "owner": owner,
                "slug": slug,
                "role": g["role"],
                "joined_at": g["joined_at"],
                "join_policy": g["join_policy"],
                "discoverable": g["discoverable"],
                "tags": g["tags"],
            }
        )
    page = {"groups": out, "limit": limit, "offset": offset}
    if count:
        page["roles"] = ch.count_user_public_groups(_normalize_member_key(user), tag)
    return page


@router.get("/detail")
def group_detail(group_id: str, token: str | None = None):
    """The flexible group detail (by ID). Unlisted-model (D53).

    Principal-based: reads as the token's user, or `anon` with no token. Only a
    non-existent group 404s — a non-discoverable group is still reachable (like
    an unlisted video). Metadata (contract + member count) is always returned;
    posts are returned only if the reader is a member (I3), else a "join to
    view" state. The group's *face* (rich name, banner, tags) is app data in an
    app-named identity service (D60) — the platform detail does not render it;
    a surface fetches the face from the app's service and composes it here.
    """
    principal = user_or_anon(SimpleNamespace(token=token or ""))
    # D84: the canonical principal is what membership checks match on.
    # /detail takes a raw token param (no request body), so derive it from the
    # same token — foreign tokens certify at their home node first.
    if principal != "anon":
        from app.v3.endpoints.auth_helper import principal as _principal

        principal = _principal(SimpleNamespace(token=token or ""))
    group = ch.get_group(group_id)
    if not group:
        raise exceptions.ENTRY_NOT_FOUND  # only a non-existent group 404s

    counts = ch._get_group_member_counts([group_id])
    owner, slug = _parse_group_id(group_id)
    is_member = ch.is_group_member(group_id, principal)

    out = {
        "group_id": group_id,
        "name": slug,
        "owner": owner,
        "slug": slug,
        "join_policy": group["join_policy"],
        "discoverable": group["discoverable"],
        "member_count": counts.get(group_id, 0),
        "roles": group["roles"],
        "permission_summary": _permission_summary(group["roles"]),
        "is_member": is_member,
        "posts_state": "ok" if is_member else "join_to_view",
        "posts": [],
    }
    if is_member:
        posts = ch.read_documents_in_groups(
            group_ids=[group_id],
            member_key=principal,
            service="posts",
            limit=20,
        )
        # Resolve media URLs server-side (owner-scoped to posted_by, the
        # human who uploaded the media). Matches the /v3/read path — the
        # client renders resolved URLs directly, no client-side fallback.
        out["posts"] = ch.resolve_media_urls_in_docs(posts)
    return out


@router.post("/block")
def block_user_in_group(data: BlockUserInGroup):
    """Block a user from seeing your content in this group."""
    user = _user(data)
    ch.block_user_in_group(user, data.group_id, data.blocked_key)
    return {"user_key": user, "group_id": data.group_id, "blocked_key": data.blocked_key}


@router.post("/unblock")
def unblock_user_in_group(data: BlockUserInGroup):
    """Unblock a user in a group."""
    user = _user(data)
    ch.unblock_user_in_group(user, data.group_id, data.blocked_key)
    return {"user_key": user, "group_id": data.group_id, "blocked_key": data.blocked_key}


@router.post("/sharing/set")
def set_sharing(data: SetSharing):
    """Set sharing toggle for a group."""
    user = _user(data)
    ch.set_user_group_sharing(user, data.group_id, data.enabled)
    return {"user_key": user, "group_id": data.group_id, "sharing_enabled": data.enabled}


@router.post("/delete")
def delete_group(data: DeleteGroup):
    """Delete a group (requires deleteGroup permission)."""
    user = _user(data)
    _require_group_permission(
        data.group_id,
        user,
        "deleteGroup",
        provider=(decode_token(data.token, private_key=False).provider or settings.PROVIDER),
    )
    ch.delete_group(data.group_id)
    return {"group_id": data.group_id, "status": "deleted"}


@router.post("/heal-owner")
def heal_group_owner(data: GetGroup):
    """Re-point the group's ownership to its creator.

    A group whose creator row drifted to a non-owner role (or whose owner row
    is stored under a key form the permission checks do not resolve) is dead:
    the creator can no longer edit or delete it. This endpoint re-points the
    creator's bare-username member row to the `owner` role. It is gated on
    creator == caller (the creator is derived from the group_id) and is a
    no-op when the group already has the creator as owner or defines no
    owner role.
    """
    user = _user(data)
    group = ch.get_group(data.group_id)
    if not group:
        raise exceptions.ENTRY_NOT_FOUND
    creator, _slug = _parse_group_id(data.group_id)
    if creator != user:
        raise exceptions.CRUD
    ch.ensure_creator_owner(data.group_id, user, group["roles"])
    return {"group_id": data.group_id, "status": "healed"}


# ---------------------------------------------------------------------------
# Moderation — hide content from a group's discover (KB: groups/overview.md
# "Moderation"). Board-level takedown: the author's own copy is untouched and
# the doc is restorable. Gated by the `hideAll` role permission OR the node
# admin (the public board has no moderator role).
# ---------------------------------------------------------------------------


@router.post("/hide")
def hide_doc(data: HideDoc):
    """Hide a document from a group's discover (moderator or node admin)."""
    user = _user(data)
    doc = ch.get_document_any_author(data.doc_id)
    if not doc:
        raise exceptions.ENTRY_NOT_FOUND
    _require_moderation(data.group_id, user, data.token, doc["service"])
    ch.hide_doc_from_group(data.group_id, data.doc_id, user)
    return {"group_id": data.group_id, "doc_id": data.doc_id, "status": "hidden"}


@router.post("/unhide")
def unhide_doc(data: UnhideDoc):
    """Restore a previously hidden document to a group's discover."""
    user = _user(data)
    doc = ch.get_document_any_author(data.doc_id)
    if not doc:
        raise exceptions.ENTRY_NOT_FOUND
    _require_moderation(data.group_id, user, data.token, doc["service"])
    if ch.unhide_doc_from_group(data.group_id, data.doc_id) is False:
        raise HTTPException(status_code=409, detail="this document is in review; approve it instead")
    return {"group_id": data.group_id, "doc_id": data.doc_id, "status": "restored"}


@router.post("/hidden")
def list_hidden_docs(data: ListHiddenDocs):
    """List the documents currently hidden from a group's discover."""
    user = _user(data)
    _require_moderation_any(data.group_id, user, data.token)
    return {"hidden": ch.get_hidden_docs(data.group_id, service=data.service)}
