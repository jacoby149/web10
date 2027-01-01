from fastapi import APIRouter

from app.v3.services import clickhouse as ch

from . import (
    access,
    account,
    appstore,
    auth,
    blocking,
    contracts,
    deferred,
    documents,
    domains,
    google_auth,
    groups,
    identities,
    logs,
    media,
    moderation,
    multipart,
    oauth,
    preview,
    query,
    recovery,
    reviews,
    users,
)

router = APIRouter(prefix="/v3")

# Auth first — signup, login
router.include_router(auth.router, prefix="")
router.include_router(google_auth.router, prefix="/auth")

# Account management — profile, password, phone, email
router.include_router(account.router, prefix="")
router.include_router(domains.router, prefix="")

# Account recovery — phone → code → pick account → sign in (unauthenticated)
router.include_router(recovery.router, prefix="")

# Document CRUD
router.include_router(documents.router, prefix="")
router.include_router(deferred.router, prefix="/deferred")

# Link-preview card renderer (KB: media/thumbnailing.md) — the generic
# "render an OG/Twitter card from a spec" primitive. Zero social knowledge:
# the app supplies the content, the platform renders the card. Public, no
# token (rendering is pure). The social app's preview server is the first
# consumer; any app on the node can preview its docs through this.
router.include_router(preview.router, prefix="")

# The flexible read — caller-written SELECTs over the caller's groups (safe-query engine)
router.include_router(query.router, prefix="")

# Group contracts — groups (including group-scoped blocking/sharing)
router.include_router(groups.router, prefix="/groups")

# People directory (D0) — the public people read
router.include_router(users.router, prefix="/users")

# The node identity grant — act as, and create, local accounts
router.include_router(identities.router, prefix="/identities")

# User-wide blocking
router.include_router(blocking.router, prefix="")

# Media
router.include_router(media.router, prefix="/media")
router.include_router(multipart.router, prefix="/media/uploads")

# App contracts
router.include_router(contracts.router, prefix="/app-contracts")

# App store
router.include_router(appstore.router, prefix="/apps")

# OAuth 2.0 — client registry (D92). The authorize/token endpoints land in O5/O6.
router.include_router(oauth.router, prefix="/oauth")

# Logs (SDK/E2E forwarding)
router.include_router(logs.router, prefix="")

# Content moderation (D59) — the review queue + auto-hide list
router.include_router(moderation.router, prefix="/moderation")

# Approval before publishing (D133) — submissions, decisions and a person's own statuses
router.include_router(reviews.router, prefix="/reviews")

# Access health — the confirmatory verifyAccess oracle (generic: token + user + contract)
router.include_router(access.router, prefix="/access")

# Contact-anchored auth (D61) — the front door: contact → code → pick/create account
router.include_router(recovery.router, prefix="/recovery")


# Node stats
@router.post("/stats", tags=["system"])
def node_stats():
    """Get node-level stats: users, documents, groups."""
    return ch.get_node_stats()
