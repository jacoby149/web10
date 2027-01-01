import base64
import copy
import hashlib
import json
import logging
import math
import re
import secrets
import threading
import time
import uuid
from datetime import UTC, datetime, timedelta

import clickhouse_connect
from clickhouse_connect.driver import exceptions as _ch_exceptions
from uuid6 import uuid7

import app.settings as settings
from app.services.media import get_s3_client, get_s3_signing_client
from app.services.media_delivery import get_url
from app.v3.service_names import canonical_map, canonical_roles, canonical_service

log = logging.getLogger(__name__)

# The ClickHouse client is created lazily, PER THREAD (thread-local), not as a
# single global. The API endpoints are sync (run in FastAPI's thread pool) and
# the client is a blocking, single-connection object — a shared global would be
# a data race under concurrent requests. A thread-local gives each worker thread
# its own connection (created once on first use, then reused), so concurrent
# requests run in parallel without blocking the event loop or racing on a
# shared connection.
_thread_local = threading.local()


def _get_client():
    client = getattr(_thread_local, "client", None)
    if client is None:
        client = clickhouse_connect.get_client(
            host=settings.CLICKHOUSE_HOST,
            port=settings.CLICKHOUSE_PORT,
            database=settings.CLICKHOUSE_DATABASE,
            username=settings.CLICKHOUSE_USER,
            password=settings.CLICKHOUSE_PASSWORD,
            secure=settings.CLICKHOUSE_SECURE,
        )
        _thread_local.client = client
    return client


class _LazyClickHouse:
    """Lazy proxy — the actual ClickHouse connection is only created on first
    use (per thread), so the API can start even when ClickHouse isn't
    available yet (e.g., dev stack without a ClickHouse container, or during
    startup before ClickHouse is ready)."""

    def __getattr__(self, name):
        return getattr(_get_client(), name)

    def command(self, *args, **kwargs):
        return _through_swap(lambda: _get_client().command(*args, **kwargs))

    def insert(self, *args, **kwargs):
        return _through_swap(lambda: _get_client().insert(*args, **kwargs))


def _through_swap(write):
    """Repeat a write that met two tables changing places (``table_blocks.py``).

    ClickHouse refuses it with this one error. Rows carry versions, so saving the same
    one twice changes nothing."""
    for wait in (0.05, 0.2, 0.5, 1):
        try:
            return write()
        except _ch_exceptions.Error as error:
            if "TABLE_UUID_MISMATCH" not in str(error):
                raise
            time.sleep(wait)
    return write()


client = _LazyClickHouse()


def _now() -> datetime:
    # Timezone-AWARE UTC. A naive datetime (datetime.utcnow()) is ambiguous:
    # clickhouse-connect's insert() treats it as the process-local wall-clock and
    # converts it to UTC (double-shifting it on any non-UTC host), while its
    # command() parameter binding truncates it to second precision. An aware
    # datetime is unambiguous — every write path stores the same UTC instant.
    # (The 3.58.1 recovery-flake fix used a naive microsecond clock, which the
    # command() binding silently truncated to seconds, so the flake survived.)
    return datetime.now(UTC)


def _iso_utc(dt) -> str:
    """Serialize a datetime as ISO 8601 UTC with an explicit 'Z'.

    The clickhouse-connect client uses the default tz_mode ("naive_utc"), so
    DateTime/DateTime64 columns come back as naive UTC wall-clocks. str(dt)
    emits 'YYYY-MM-DD HH:MM:SS.ffffff' (space-separated, no timezone), which
    browsers parse as LOCAL time — shifting recent rows into the future for
    west-of-UTC clocks (a negative "time ago"). Emit explicit UTC instead so
    every client (marketing, social, SDK) parses the same instant.
    """
    if dt is None:
        return ""
    if not isinstance(dt, datetime):
        return str(dt)
    if dt.tzinfo is not None:
        dt = dt.astimezone(UTC).replace(tzinfo=None)
    return dt.isoformat() + "Z"


def _from_iso_utc(s) -> datetime:
    """Parse an ISO 8601 string (with or without a 'Z') to a naive UTC datetime."""
    if isinstance(s, datetime):
        dt = s
    else:
        dt = datetime.fromisoformat(str(s).replace("Z", "+00:00"))
    if dt.tzinfo is not None:
        dt = dt.astimezone(UTC).replace(tzinfo=None)
    return dt


def _ch_ts(dt) -> str:
    """Format a datetime for a ClickHouse ``DateTime64`` column WRITE.

    clickhouse-connect's ``command()`` parameter binding truncates a bound
    datetime *object* to second precision, so a timestamp that must keep
    sub-second ordering (the ``ReplacingMergeTree(updated_at)`` dedup keys off
    it) is bound as a string instead — in the format ClickHouse parses for
    ``DateTime64(3)`` (space-separated, no timezone, microsecond field). An
    aware datetime is normalized to UTC first. (``_iso_utc`` is for API return
    values, not writes: its ``T``/``Z`` form does not parse for ``DateTime64``.)
    """
    if dt.tzinfo is not None:
        dt = dt.astimezone(UTC).replace(tzinfo=None)
    return dt.strftime("%Y-%m-%d %H:%M:%S.%f")


def _json(body: dict) -> str:
    return json.dumps(body)


def _parse_json(body: str) -> dict:
    if not body:
        return {}
    return json.loads(body)


def _gen_doc_id() -> str:
    """Generate a time-ordered UUID (UUIDv7) as hex. Better for ClickHouse merge trees than random UUIDv4."""
    return str(uuid7())


def ensure_apps_schema():
    """Self-heal the v3 schema on pre-existing deployments.

    The DDL template (clickhouse-init) only runs on a FRESH ClickHouse
    volume; dev/prod volumes predate newer tables/columns. This idempotent
    pass adds them on boot so the schema is complete everywhere. Safe to
    run from every gunicorn worker — every statement is a no-op once the
    object exists.
    """
    try:
        # apps.visits — the visit tracker (app store). Pre-existing volumes
        # have the apps table without the column; ADD COLUMN appends it at
        # the end, which is why inserts must name their columns.
        client.command("ALTER TABLE apps ADD COLUMN IF NOT EXISTS visits UInt64 DEFAULT 0")
        # app_ratings.comment — reviews are a rating with words (D52).
        # Pre-existing volumes predate the column; ADD COLUMN appends it at
        # the end, which is why inserts must name their columns.
        client.command("ALTER TABLE app_ratings ADD COLUMN IF NOT EXISTS comment String DEFAULT ''")
        # node_config — node-level config (the v2 Mongo web10.config
        # collection, moved to ClickHouse: v3 stacks run no Mongo).
        client.command(
            "CREATE TABLE IF NOT EXISTS node_config ("
            "config_id String, body String, updated_at DateTime64(3), deleted UInt8 DEFAULT 0"
            ") ENGINE = ReplacingMergeTree(updated_at) ORDER BY config_id"
        )
        # app_visits — the app usage log (D49). Pre-existing volumes predate
        # the table; without it the ingest gate and the /v3/stats macro
        # query a missing table on the first ping.
        client.command(
            "CREATE TABLE IF NOT EXISTS app_visits ("
            "app_url String, username String, seen_at DateTime64(3)"
            ") ENGINE = MergeTree ORDER BY (app_url, username, seen_at)"
            " TTL toDateTime(seen_at) + INTERVAL 2 YEAR"
        )
        # group_contracts.discoverable — the group directory listing switch
        # (D53, amended: NOT discoverable by default). Pre-existing volumes
        # predate the column; ADD COLUMN appends it at the end, which is why
        # group inserts name their columns.
        client.command("ALTER TABLE group_contracts ADD COLUMN IF NOT EXISTS discoverable UInt8 DEFAULT 0")
        # group_contracts.tags — the generic group label set (D78): the
        # group-primitive analog of documents.tags. The platform stores +
        # matches them (has(tags, …)); the app decides what they mean.
        # Pre-existing volumes predate the column; ADD COLUMN appends it at the
        # end, which is why group inserts name their columns.
        client.command("ALTER TABLE group_contracts ADD COLUMN IF NOT EXISTS tags Array(String) DEFAULT []")
        # group_contracts.membership_visibility — D80: whether *who is in the
        # group* is publicly enumerable. 'public' → membership rows appear in
        # the public reads (by-user, members/list, the memberships query CTE);
        # 'hidden' → they don't. Sibling of join_policy + discoverable. Default
        # 'hidden' (the conservative default; the backfill below flips the
        # social-graph groups — followers + community — to 'public'). Pre-existing
        # volumes predate the column; ADD COLUMN appends it at the end, which is
        # why group inserts name their columns.
        client.command(
            "ALTER TABLE group_contracts ADD COLUMN IF NOT EXISTS membership_visibility String DEFAULT 'hidden'"
        )
        # documents.ad_mode + documents.ad_target — the v3 ad preference
        # (ads-dissemination.md): a doc's ad is `pinned` (ad_target = the ad
        # doc_id) or `none`. Pre-existing volumes predate the columns; ADD
        # COLUMN appends them at the end, which is why document inserts are
        # positional and append the values last.
        client.command("ALTER TABLE documents ADD COLUMN IF NOT EXISTS ad_mode String DEFAULT 'none'")
        client.command("ALTER TABLE documents ADD COLUMN IF NOT EXISTS ad_target String DEFAULT ''")
        # documents.posted_by — the human who authored the doc (group-as-author).
        # Always populated: for a normal post it equals author_key; for a
        # group-authored post it is the JWT username while author_key is the
        # group_id. Server-set only (the CreateDocument model never accepts it
        # as input). Pre-existing volumes predate the column; ADD COLUMN
        # appends it at the end, which is why document inserts are positional
        # and append the values last.
        client.command("ALTER TABLE documents ADD COLUMN IF NOT EXISTS posted_by String DEFAULT ''")
        # moderation_flags — the content-moderation review queue (D59). An
        # append-only audit log: one row per auto-hidden / flagged post. The
        # review queue is a GROUP BY view over it (no resolved column — the
        # operator's action is a node_config update, not a row mutation).
        client.command(
            "CREATE TABLE IF NOT EXISTS moderation_flags ("
            "username String, doc_id String, matched_words Array(String), "
            "service String DEFAULT '', created_at DateTime64(3)"
            ") ENGINE = MergeTree ORDER BY (username, created_at)"
        )
        client.command("ALTER TABLE moderation_flags ADD COLUMN IF NOT EXISTS service String DEFAULT ''")
        # Reviews (D133) share the hidden-docs table, so every read that already
        # leaves hidden documents out leaves unapproved ones out too.
        for column in (
            "state LowCardinality(String) DEFAULT 'hidden'",
            "author_key String DEFAULT ''",
            "submitted_by String DEFAULT ''",
            "reasons Array(String) DEFAULT []",
            "note String DEFAULT ''",
            "node UInt8 DEFAULT 0",
        ):
            client.command(f"ALTER TABLE group_hidden_docs ADD COLUMN IF NOT EXISTS {column}")
        # bug_reports — the bug-report store (D70). Pre-existing volumes
        # predate the table; the DDL template covers fresh volumes.
        client.command(
            "CREATE TABLE IF NOT EXISTS bug_reports ("
            "report_id String, username String DEFAULT '', email String DEFAULT '', "
            "description String, page_url String DEFAULT '', app_version String DEFAULT '', "
            "device_info String DEFAULT '', browser_info String DEFAULT '', "
            "error_message String DEFAULT '', stack_trace String DEFAULT '', "
            "screenshots String DEFAULT '', created_at DateTime64(3), updated_at DateTime64(3), "
            "deleted UInt8 DEFAULT 0"
            ") ENGINE = ReplacingMergeTree(updated_at) ORDER BY report_id"
        )
        # marketing_events — the first-party usage log (D56). One row per
        # beacon event (pageview / funnel / error) from the frontends. This is
        # the persistent home for the marketing-site + social-app telemetry the
        # in-memory marketing-api list used to hold (and lost on every restart).
        # Append-only MergeTree, TTL 1 year (usage telemetry, not content).
        client.command(
            "CREATE TABLE IF NOT EXISTS marketing_events ("
            "event_type String, app String, path String, referrer String, "
            "funnel_event String, metadata String, error_message String, "
            "error_source String, error_line UInt32, error_column UInt32, "
            "user_agent String, created_at DateTime64(3)"
            ") ENGINE = MergeTree ORDER BY (event_type, created_at)"
            " TTL toDateTime(created_at) + INTERVAL 1 YEAR"
        )
        # banned_users — the node-level ban (D59a). Pre-existing volumes
        # predate the table; the DDL template covers fresh volumes.
        client.command(
            "CREATE TABLE IF NOT EXISTS banned_users ("
            "username String, banned_by String, banned_at DateTime64(3), "
            "updated_at DateTime64(3), deleted UInt8 DEFAULT 0"
            ") ENGINE = ReplacingMergeTree(updated_at) ORDER BY username"
        )
        # content_events — the per-content performance log (D86). The generic
        # analytics engine: one row per (doc, reader, surface, event) the node
        # recorded. `delivery` rows are written by the read path (server-side,
        # un-gameable); `viewport`/`click` rows are written by the gated
        # trackContentEvent endpoint (client-reported, gated on a preceding
        # delivery). Content-free: doc_id + reader_key + surface + event_type +
        # payload + seen_at, never the doc's body. D60-generic — keyed on the
        # document, no app-specific columns; the app interprets `surface` +
        # `payload`. Pre-existing volumes predate the table; the DDL template
        # covers fresh volumes.
        client.command(
            "CREATE TABLE IF NOT EXISTS content_events ("
            "doc_id String, service String, reader_key String, surface String, "
            "event_type String, payload String, seen_at DateTime64(3)"
            ") ENGINE = MergeTree ORDER BY (doc_id, reader_key, surface, event_type, seen_at)"
            " TTL toDateTime(seen_at) + INTERVAL 1 YEAR"
        )
        # oauth_clients — the OAuth 2.0 client registry (D92). One row per
        # *app* (not per user): the client_id, its secret, the display name the
        # consent screen shows, and the exact-match redirect URIs. Permanent
        # (no TTL) — it's the app's identity, registered once by the operator.
        # ReplacingMergeTree + tombstone: revoking a client appends a deleted=1
        # row that ranks latest, so the client leaves the registry. Pre-existing
        # volumes predate the table; the DDL template covers fresh volumes.
        client.command(
            "CREATE TABLE IF NOT EXISTS oauth_clients ("
            "client_id String, client_secret String, client_name String, "
            "redirect_uris Array(String), created_at DateTime64(3), "
            "updated_at DateTime64(3), deleted UInt8 DEFAULT 0"
            ") ENGINE = ReplacingMergeTree(updated_at) ORDER BY client_id"
        )
        # app_contracts.client_id — the OAuth 2.0 delegation key (D92). A
        # browser-origin contract has client_id = '' (keyed on allowed_origin);
        # a delegated (OAuth) contract has client_id = the app's id and
        # allowed_origin = '' (keyed on client_id). The two are mutually
        # exclusive in a row, so has_permission can look up by either.
        # Pre-existing volumes predate the column; ADD COLUMN appends it at the
        # end (default ''), which is why contract inserts name their columns.
        client.command("ALTER TABLE app_contracts ADD COLUMN IF NOT EXISTS client_id String DEFAULT ''")
        # oauth_codes — the short-lived authorization code (D92, O5). Minted at
        # /oauth/authorize, redeemed once at /oauth/token. 60s TTL, single-use
        # (redeemed → tombstone). Only the SHA-256 hash is stored (never the
        # raw code). ReplacingMergeTree + tombstone for the single-use mark.
        client.command(
            "CREATE TABLE IF NOT EXISTS oauth_codes ("
            "code_hash String, client_id String, username String, redirect_uri String, "
            "created_at DateTime64(3), expires_at DateTime64(3), updated_at DateTime64(6), "
            "deleted UInt8 DEFAULT 0, code_challenge String DEFAULT ''"
            ") ENGINE = ReplacingMergeTree(updated_at) ORDER BY code_hash"
        )
        # oauth_refresh_tokens — the per-(user, client) refresh credential
        # (D92, O6/O7). 60-day lifetime, rotating: each use tombstones the old
        # row and inserts a new one with the same family_id. A replayed
        # (tombstoned) token invalidates the whole family (stolen-token
        # detection). Only the SHA-256 hash is stored.
        client.command(
            "CREATE TABLE IF NOT EXISTS oauth_refresh_tokens ("
            "token_hash String, client_id String, username String, family_id String, "
            "created_at DateTime64(3), expires_at DateTime64(3), updated_at DateTime64(3), "
            "deleted UInt8 DEFAULT 0"
            ") ENGINE = ReplacingMergeTree(updated_at) ORDER BY token_hash"
        )
        log.info(
            "[v3] schema ensured (apps.visits + app_ratings.comment + node_config + app_visits + group_contracts.discoverable + group_contracts.tags + group_contracts.membership_visibility + documents.ad_mode/ad_target + moderation_flags + bug_reports + marketing_events + banned_users + content_events + oauth_clients present)"
        )
        # Data migration (idempotent): re-home demo apps registered under
        # their directory-index file URLs onto their directory URLs.
        _migrate_file_index_app_rows()
        # Data migration (one-time, sentinel-gated): delist groups created
        # under the earlier discoverable-by-default rule (D53 amendment).
        _migrate_discoverable_default_flip()
        # Data migration (one-time, sentinel-gated): re-shape pre-existing
        # group roles from the legacy flat shape to the D58 per-service map.
        _migrate_d58_role_shape()
        # Data migration (one-time, sentinel-gated): seed legacy groups' tags
        # from their id shape (D78) — groups created before the tags column.
        _migrate_group_tags_backfill()
        # Data migration (one-time, sentinel-gated): set legacy groups'
        # membership_visibility from their tags (D80) — followers + community
        # groups → public, dm + everything else stays hidden.
        _migrate_membership_visibility_backfill()
        # Data migration (one-time, sentinel-gated): backfill posted_by =
        # author_key for every row where posted_by is empty (group-as-author).
        # After this, every row has posted_by populated — the media resolution
        # rule is uniformly "use posted_by as the media owner."
        _migrate_posted_by_backfill()
    except Exception as e:
        # ClickHouse not up yet, or table missing (fresh volume mid-init).
        # The DDL template covers fresh volumes; log and move on.
        log.warning(f"[v3] schema ensure skipped: {type(e).__name__}: {e}")


def _tombstone_app_row(url: str) -> None:
    """Mark the latest live row for ``url`` as deleted (the dedup-then-filter
    house pattern — a tombstone row ranks latest, so the app leaves the store)."""
    client.command(
        "INSERT INTO apps (url, name, description, icon_url, screenshots, visits, approved, review_state, metadata_version, created_at, updated_at, deleted) "
        "SELECT url, name, description, icon_url, screenshots, visits, approved, review_state, metadata_version, created_at, now64(6), 1 "
        "FROM (SELECT url, name, description, icon_url, screenshots, visits, approved, review_state, metadata_version, created_at, updated_at, deleted, "
        "row_number() OVER (PARTITION BY url ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM apps) WHERE rn = 1 AND deleted = 0 AND url = %(url)s",
        {"url": url},
    )


def _migrate_file_index_app_rows() -> None:
    """One-time, idempotent data migration.

    The store's demo apps were registered under their directory-index file
    URLs (``.../docs/media/index.html``) because the docs page linked the
    explicit ``index.html`` and the SDK registered ``window.location.href``.
    #683 fixed the identity fork for NEW registrations (the canonicalizer
    and the SDK now collapse ``/index.html`` to the directory), but the rows
    already stored under file URLs remain — icon-less, name-less duplicate
    cards whose manifest lookup (``.../index.html/manifest.json``) can never
    resolve.

    Re-home each live file-index row under its directory URL (carrying over
    name/description/approval so the demos stay approved and keep their
    icons) and tombstone the file row. Idempotent: once the file rows are
    tombstoned the source query returns nothing on later boots, and the
    canonicalizer now strips ``/index.html`` so no new file-index rows can be
    created. Safe under concurrent gunicorn workers — duplicate re-home rows
    carry identical state and the dedup hides all but one.
    """
    result = client.query(
        "SELECT url, name, description, icon_url, screenshots, visits, approved, review_state, "
        "metadata_version, created_at "
        "FROM (SELECT url, name, description, icon_url, screenshots, visits, approved, review_state, "
        "metadata_version, created_at, updated_at, deleted, "
        "row_number() OVER (PARTITION BY url ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM apps) WHERE rn = 1 AND deleted = 0 "
        "AND (url LIKE '%/index.html' OR url LIKE '%/index.html/')"
    )
    if not result.result_rows:
        return
    for row in result.result_rows:
        old_url = row[0]
        new_url = _canonical_app_url(old_url)
        if new_url == old_url:
            continue
        # A live row already exists under the directory URL (e.g. a
        # post-#683 visit registered it) — keep that row, just drop the
        # stale file row.
        if not get_app(new_url):
            client.insert(
                "apps",
                [[new_url, row[1], row[2], row[3], row[4], row[5], row[6], row[7], row[8], row[9], _now(), 0]],
                column_names=[
                    "url",
                    "name",
                    "description",
                    "icon_url",
                    "screenshots",
                    "visits",
                    "approved",
                    "review_state",
                    "metadata_version",
                    "created_at",
                    "updated_at",
                    "deleted",
                ],
            )
        _tombstone_app_row(old_url)
        log.info(f"[v3] re-homed app {old_url} -> {new_url}")


# Sentinel config_id in node_config marking the discoverable-default flip
# backfill as done (D53 amendment).
_DISCOVERABLE_FLIP_SENTINEL = "migration:discoverable_default_flip"


def _migrate_discoverable_default_flip() -> None:
    """One-time, sentinel-gated data migration (D53 amendment).

    Groups created under the earlier discoverable-by-default rule carry
    ``discoverable = 1``. The amendment makes listing an opt-in (default
    ``False``), so those pre-existing groups are delisted to match. This
    appends a ``discoverable = 0`` row for every live group currently listed
    (the ReplacingMergeTree dedup-then-filter read picks the newer row).

    Runs exactly once: a ``node_config`` sentinel marks completion, so later
    boots never re-run it — and never nuke a group an owner has explicitly
    opted in *after* the flip. Safe under concurrent gunicorn workers: a
    duplicate run appends identical ``discoverable = 0`` rows (dedup hides all
    but one) and duplicate sentinel rows (dedup hides all but one). Only ever
    moves groups OUT of the directory — membership (content access) is
    untouched.
    """
    done = client.query(
        "SELECT 1 FROM node_config WHERE config_id = %(sentinel)s AND deleted = 0 LIMIT 1",
        {"sentinel": _DISCOVERABLE_FLIP_SENTINEL},
    )
    if done.result_rows:
        return
    # Delist every live group currently listed (discoverable = 1).
    client.command(
        "INSERT INTO group_contracts (group_id, roles, join_policy, discoverable, created_at, updated_at, deleted) "
        "SELECT group_id, roles, join_policy, 0, created_at, now64(6), 0 "
        "FROM (SELECT group_id, roles, join_policy, discoverable, created_at, updated_at, deleted, "
        "row_number() OVER (PARTITION BY group_id ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM group_contracts) "
        "WHERE rn = 1 AND deleted = 0 AND discoverable = 1"
    )
    # Set the sentinel so this never runs again.
    client.insert(
        "node_config",
        [[_DISCOVERABLE_FLIP_SENTINEL, _json({"done": True}), _now(), 0]],
        column_names=["config_id", "body", "updated_at", "deleted"],
    )
    log.info("[v3] discoverable-default flip backfill applied (pre-existing groups delisted)")


# Sentinel config_id in node_config marking the group-tags backfill as done (D78).
_GROUP_TAGS_SENTINEL = "migration:group_tags_backfill"

# Sentinel config_id in node_config marking the D80 membership-visibility
# backfill as done.
_MEMBERSHIP_VISIBILITY_SENTINEL = "migration:membership_visibility_backfill"


def _infer_membership_visibility(group_id: str, tags: list[str]) -> str:
    """D80: infer a legacy group's membership_visibility from its tags (one-time
    backfill only). New groups set it at creation; after the backfill the stored
    value is authoritative and this inference retires.

    The social graph is public (the thesis — "your number here is real", "a real
    network, not a dark forest"); DM relationships are private (who you're DMing
    is not enumerable). So: followers + community groups → 'public'; dm groups
    (and everything else) → 'hidden'.
    """
    if "web10-social-followers" in tags or "web10-social-group" in tags:
        return "public"
    return "hidden"


def _migrate_membership_visibility_backfill() -> None:
    """One-time, sentinel-gated data migration (D80).

    Groups created before the ``group_contracts.membership_visibility`` column
    have ``membership_visibility = 'hidden'`` (the column default). Seed each
    live group with its visibility, inferred from its tags (followers +
    community → 'public'; dm + everything else → 'hidden'). Appends a new
    group_contracts row per group (ReplacingMergeTree dedup picks the newer
    row).

    Runs exactly once: a node_config sentinel marks completion. Safe under
    concurrent workers (a duplicate run appends identical rows + the sentinel;
    dedup hides all but one).
    """
    done = client.query(
        "SELECT 1 FROM node_config WHERE config_id = %(sentinel)s AND deleted = 0 LIMIT 1",
        {"sentinel": _MEMBERSHIP_VISIBILITY_SENTINEL},
    )
    if done.result_rows:
        return
    result = client.query(
        "SELECT group_id, roles, join_policy, discoverable, created_at, tags "
        "FROM (SELECT group_id, roles, join_policy, discoverable, created_at, tags, deleted, "
        "row_number() OVER (PARTITION BY group_id ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM group_contracts) "
        "WHERE rn = 1 AND deleted = 0"
    )
    for group_id, roles, join_policy, discoverable, created_at, tags in result.result_rows:
        visibility = _infer_membership_visibility(group_id, list(tags))
        if visibility == "hidden":
            # Already at the column default — nothing to flip.
            continue
        client.insert(
            "group_contracts",
            [[group_id, roles, join_policy, discoverable, created_at, _now(), 0, list(tags), visibility]],
            column_names=[
                "group_id",
                "roles",
                "join_policy",
                "discoverable",
                "created_at",
                "updated_at",
                "deleted",
                "tags",
                "membership_visibility",
            ],
        )
    # Set the sentinel so this never runs again.
    client.insert(
        "node_config",
        [[_MEMBERSHIP_VISIBILITY_SENTINEL, _json({"done": True}), _now(), 0]],
        column_names=["config_id", "body", "updated_at", "deleted"],
    )
    log.info("[v3] membership-visibility backfill applied (followers + community groups → public)")


def _infer_group_tag(group_id: str) -> list[str]:
    """D78: infer a legacy group's tag from its id shape (one-time backfill only).

    Used solely by the backfill migration to seed groups created before the
    ``tags`` column existed. New groups are tagged at creation; after the
    backfill the tag is authoritative and this inference retires. Returns ``[]``
    for groups that carry no web10-social tag (the discover board, another
    app's storage group).
    """
    parts = group_id.split("/")
    slug = parts[-1]
    # The discover board — a board, not a social group. No tag.
    if "discover" in parts:
        return []
    # A followers group: the slug is literally 'followers'.
    if slug == "followers":
        return ["web10-social-followers"]
    # A DM group: the slug starts with 'dm-'.
    if slug.startswith("dm-"):
        return ["web10-social-dm"]
    # App-storage group: under /groups/users/{owner}/ and the slug ends with
    # '-{owner}' (e.g. media-jacoby149 under users/jacoby149). Another app's
    # private group — leave untagged.
    if "users" in parts:
        idx = parts.index("users")
        if idx + 2 < len(parts) and slug.endswith("-" + parts[idx + 1]):
            return []
    # Everything else is a community.
    return ["web10-social-group"]


def _migrate_group_tags_backfill() -> None:
    """One-time, sentinel-gated data migration (D78).

    Groups created before the ``group_contracts.tags`` column have
    ``tags = []``. Seed each untagged live group with its tag, inferred from the
    id shape (followers / dm / discover / app-storage / community). Appends a
    new group_contracts row per group (ReplacingMergeTree dedup picks the newer
    row). Only touches groups whose latest row has empty tags — a group an app
    has already tagged at creation is left alone.

    Runs exactly once: a node_config sentinel marks completion. Safe under
    concurrent workers (a duplicate run appends identical rows + the sentinel;
    dedup hides all but one). Caveat: a legacy group chat shares a community's
    id shape, so it is seeded as a community here — rare (chats post-date most
    groups) and the app re-tags on its next write.
    """
    done = client.query(
        "SELECT 1 FROM node_config WHERE config_id = %(sentinel)s AND deleted = 0 LIMIT 1",
        {"sentinel": _GROUP_TAGS_SENTINEL},
    )
    if done.result_rows:
        return
    result = client.query(
        "SELECT group_id, roles, join_policy, discoverable, created_at, tags "
        "FROM (SELECT group_id, roles, join_policy, discoverable, created_at, tags, deleted, "
        "row_number() OVER (PARTITION BY group_id ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM group_contracts) "
        "WHERE rn = 1 AND deleted = 0"
    )
    for group_id, roles, join_policy, discoverable, created_at, tags in result.result_rows:
        if tags:  # already tagged at creation — leave alone
            continue
        inferred = _infer_group_tag(group_id)
        if not inferred:  # discover board / app-storage — no social tag
            continue
        client.insert(
            "group_contracts",
            [[group_id, roles, join_policy, discoverable, created_at, _now(), 0, inferred]],
            column_names=[
                "group_id",
                "roles",
                "join_policy",
                "discoverable",
                "created_at",
                "updated_at",
                "deleted",
                "tags",
            ],
        )
    # Set the sentinel so this never runs again.
    client.insert(
        "node_config",
        [[_GROUP_TAGS_SENTINEL, _json({"done": True}), _now(), 0]],
        column_names=["config_id", "body", "updated_at", "deleted"],
    )
    log.info("[v3] group-tags backfill applied (legacy groups seeded by id shape)")


# Sentinel config_id in node_config marking the D58 role-shape backfill as done.
_D58_ROLE_SHAPE_SENTINEL = "migration:d58_role_shape"


def _transform_role(role):
    """D58: transform a role from the legacy flat shape
    ``{services, permissions}`` to the per-service map shape
    ``{permissions: {service: [ops]}}``. New-shape roles (``permissions`` is a
    dict) pass through unchanged."""
    if not isinstance(role, dict):
        return role
    if isinstance(role.get("permissions"), dict):
        return role
    return {"name": role.get("name"), "permissions": _normalize_role_perms(role)}


def _migrate_d58_role_shape() -> None:
    """One-time, sentinel-gated data migration (D58). Two cleanups:

    1. Re-shape pre-existing group roles from the legacy flat shape
       ``{services, permissions}`` to the per-service map shape
       ``{permissions: {service: [ops]}}``.
    2. Rename the discover board's legacy ``anon`` member row → ``anyone``
       (the public principal class gets an honest name — KB access.md).

    The API normalizes both role shapes on read and matches both the
    ``anyone`` and legacy ``anon`` member keys, so this is **decoupled** — the
    gates work before the backfill runs. This is cleanup: it makes the stored
    data canonical so the API can eventually drop old-shape / old-key support.

    Runs exactly once (a ``node_config`` sentinel marks completion). Idempotent
    + concurrent-safe: a duplicate run appends identical rows (dedup hides all
    but one). Only rewrites the ``roles`` JSON + the discover board's public
    member key — join_policy / discoverable / other membership are untouched.
    """
    done = client.query(
        "SELECT 1 FROM node_config WHERE config_id = %(sentinel)s AND deleted = 0 LIMIT 1",
        {"sentinel": _D58_ROLE_SHAPE_SENTINEL},
    )
    if done.result_rows:
        return
    rows = client.query(
        "SELECT group_id, roles, join_policy, discoverable, created_at "
        "FROM (SELECT group_id, roles, join_policy, discoverable, created_at, updated_at, deleted, "
        "row_number() OVER (PARTITION BY group_id ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM group_contracts) WHERE rn = 1 AND deleted = 0",
    ).result_rows
    now = _now()
    changed = 0
    for group_id, roles_json, join_policy, discoverable, created_at in rows:
        roles = _parse_json(roles_json) if roles_json else []
        if not isinstance(roles, list):
            continue
        # Only rewrite groups that still carry a legacy-shape role (permissions
        # is a list, not a per-service dict) — avoid no-op rows.
        if not any(isinstance(r, dict) and not isinstance(r.get("permissions"), dict) for r in roles):
            continue
        new_roles = [_transform_role(r) for r in roles]
        client.insert(
            "group_contracts",
            [[group_id, _json(new_roles), join_policy, int(discoverable), created_at, now, 0]],
            column_names=["group_id", "roles", "join_policy", "discoverable", "created_at", "updated_at", "deleted"],
        )
        changed += 1
    # Rename the discover board's legacy `anon` public member row → `anyone`
    # (D58: the public principal class gets an honest name — KB access.md).
    # Carry the anon row's role onto the anyone row so the board's public read
    # grant is preserved, then tombstone the anon row. No-op when there is no
    # active anon row (already renamed, or a fresh board enrolled `anyone`).
    anon = get_group_member(DISCOVER_GROUP_ID, "anon")
    if anon:
        if not get_group_member(DISCOVER_GROUP_ID, "anyone"):
            add_group_member(DISCOVER_GROUP_ID, "anyone", anon["role"])
        remove_group_member(DISCOVER_GROUP_ID, "anon")
        log.info("[v3] D58 backfill: discover board anon member row → anyone")
    client.insert(
        "node_config",
        [[_D58_ROLE_SHAPE_SENTINEL, _json({"done": True, "groups": changed}), _now(), 0]],
        column_names=["config_id", "body", "updated_at", "deleted"],
    )
    log.info(f"[v3] D58 role-shape backfill applied ({changed} groups re-shaped)")


# Sentinel config_id in node_config marking the posted_by backfill as done.
_POSTED_BY_SENTINEL = "migration:posted_by_backfill"


def _migrate_posted_by_backfill() -> None:
    """One-time, sentinel-gated data migration (group-as-author).

    Sets ``posted_by = author_key`` for every row where ``posted_by`` is
    empty. After this, every row has ``posted_by`` populated — the media
    resolution rule is uniformly "use ``posted_by`` as the media owner."

    Uses a ClickHouse lightweight UPDATE (mutates in-place, no tombstone).
    Runs exactly once: a ``node_config`` sentinel marks completion. Safe
    under concurrent workers (a duplicate run is a no-op — the UPDATE
    matches zero rows when everything is already backfilled).
    """
    done = client.query(
        "SELECT 1 FROM node_config WHERE config_id = %(sentinel)s AND deleted = 0 LIMIT 1",
        {"sentinel": _POSTED_BY_SENTINEL},
    )
    if done.result_rows:
        return
    client.command("ALTER TABLE documents UPDATE posted_by = author_key WHERE posted_by = ''")
    client.insert(
        "node_config",
        [[_POSTED_BY_SENTINEL, _json({"done": True}), _now(), 0]],
        column_names=["config_id", "body", "updated_at", "deleted"],
    )
    log.info("[v3] posted_by backfill applied (legacy rows: posted_by = author_key)")


# ---------------------------------------------------------------------------
# Discover group — the node-default universal public board
# ---------------------------------------------------------------------------
#
# The discover group is a NODE DEFAULT, not an app-created group (KB:
# web10-v3/groups/social-contracts.md §1 — owner "System", members "Everyone
# (auto-join)"; web10-social-v3/discover.md — "every user (including anon) is
# a member"). It is the universal public board: a read of the group IS the
# board, and a post is public when its author attaches it here. The group id is
# provider-derived (`{provider}/groups/web10/discover`, provider = the node's
# configured PROVIDER) so each node's board is namespaced by its provider — a
# unique global id per node (federation-clean) and consistent with the user-
# group model. The marketing site reads it as anon on the same node, so it uses
# the node's provider too.

DISCOVER_GROUP_ID = f"{settings.PROVIDER}/groups/web10/discover"

# One role. Everyone shares it (social-contracts.md §1): read the board, post
# to it, manage your own posts. No owners, no moderators. The `*` wildcard
# covers all services (posts, reactions, comments, ...) — the board is
# anon-readable by design (D41), and engagement reads (reactions/comments via
# the ref pattern) must work for anon too.
DISCOVER_ROLES = [
    {
        "name": "member",
        "services": ["*"],
        "permissions": ["readAll", "create", "updateOwn", "deleteOwn"],
    }
]


def _ensure_discover_group_contract() -> None:
    """Create the discover group contract if missing (no membership work).

    The lightweight half of ensure_discover_group — safe to call from the
    signup path (create_user) where we only need the contract to exist before
    enrolling the new user, not the full anon + backfill pass.
    """
    if not get_group(DISCOVER_GROUP_ID):
        # discoverable=False (D53): the board is anyone-readable (the `anyone`
        # class is a member) but NOT a directory entry — it's a board, not a
        # community.
        create_group(DISCOVER_GROUP_ID, DISCOVER_ROLES, "open", discoverable=False)
        log.info("[v3] discover group created: %s", DISCOVER_GROUP_ID)


def ensure_discover_group() -> None:
    """Ensure the node-default discover group exists and is populated.

    Idempotent boot pass (safe from every gunicorn worker):
      1. create the group contract if missing,
      2. heal the group's roles to the canonical DISCOVER_ROLES (the `*`
         wildcard covers all services — engagement reads must work for anon),
      3. ensure `anyone` is a member — the public surface reads the board as
           the `anyone` class, so the `anyone` grant is what makes it public
           (D58: the old `anon` member key is renamed to `anyone`),
      4. backfill every existing user as a member (auto-enrollment for
           accounts created before the group existed).
    New users are enrolled at signup (see create_user), so the backfill only
    adds pre-existing accounts.

    Resilient like ensure_apps_schema: ClickHouse may not be ready at boot
    (or a test may run this against a stub), so a failure is logged and
    deferred to the next boot / the signup auto-enroll, not fatal.
    """
    try:
        _ensure_discover_group_contract()
        _heal_discover_group_roles()

        members = set(get_group_member_keys(DISCOVER_GROUP_ID))
        if "anyone" not in members:
            add_group_member(DISCOVER_GROUP_ID, "anyone", "member")
            log.info("[v3] discover group: anyone enrolled")

        added = 0
        for user in list_users():
            if user["username"] not in members:
                add_group_member(DISCOVER_GROUP_ID, user["username"], "member")
                added += 1
        if added:
            log.info("[v3] discover group: backfilled %d user(s)", added)
    except Exception as e:
        log.warning(f"[v3] discover group ensure skipped: {type(e).__name__}: {e}")


def _heal_discover_group_roles() -> None:
    """Heal the discover group's roles to the canonical DISCOVER_ROLES.

    The D58 role-shape migration re-shaped the roles but preserved the
    original `services` list (which was `["posts"]` only). Engagement reads
    (reactions/comments via the ref pattern) require `readAll` on those
    services too — the `*` wildcard covers them. This idempotent heal appends
    a new version row when the stored roles don't match the canonical shape.
    """
    group = get_group(DISCOVER_GROUP_ID)
    if not group:
        return
    stored_roles = group.get("roles", [])
    if not isinstance(stored_roles, list) or not stored_roles:
        return
    # Compare the canonical shape: one role named "member" with the `*`
    # wildcard and the four content ops.
    canonical = DISCOVER_ROLES[0]
    for r in stored_roles:
        if not isinstance(r, dict) or r.get("name") != canonical["name"]:
            continue
        perms = r.get("permissions", {})
        if isinstance(perms, dict):
            # New shape: check the `*` wildcard has the right ops.
            if perms.get("*") == canonical["permissions"] or perms.get("*") == sorted(canonical["permissions"]):
                return
            if sorted(perms.get("*", [])) == sorted(canonical["permissions"]):
                return
        elif isinstance(perms, list):
            # Legacy shape: check services has `*` and permissions match.
            if "*" in r.get("services", []) and sorted(perms) == sorted(canonical["permissions"]):
                return
    # Mismatch — heal by appending a new version with the canonical roles.
    now = _now()
    client.insert(
        "group_contracts",
        [
            [
                DISCOVER_GROUP_ID,
                _json(DISCOVER_ROLES),
                group.get("join_policy", "open"),
                int(group.get("discoverable", 0)),
                group.get("created_at", now),
                now,
                0,
            ]
        ],
        column_names=["group_id", "roles", "join_policy", "discoverable", "created_at", "updated_at", "deleted"],
    )
    log.info("[v3] discover group: roles healed to canonical DISCOVER_ROLES")


# ---------------------------------------------------------------------------
# Documents
# ---------------------------------------------------------------------------


def insert_document(
    author_key: str,
    service: str,
    body: dict,
    ref_value: str = "",
    tags: list[str] | None = None,
    doc_id: str | None = None,
    ad_mode: str = "none",
    ad_target: str = "",
    posted_by: str = "",
    version_time: datetime | None = None,
) -> dict:
    """Insert a document into the documents table. Generates doc_id if not provided.

    `posted_by` is the human who authored the doc (group-as-author). Always
    populated: for a normal post it equals author_key; for a group-authored
    post it is the JWT username while author_key is the group_id. Server-set
    only — the caller must always provide it.
    """
    service = canonical_service(service)
    now = version_time or _now()
    if not doc_id:
        doc_id = _gen_doc_id()
    client.insert(
        "documents",
        [
            [
                doc_id,
                author_key,
                service,
                _json(body),
                ref_value or "",
                tags or [],
                now,
                now,
                0,
                ad_mode or "none",
                ad_target or "",
                posted_by or "",
            ]
        ],
    )
    return {
        "doc_id": doc_id,
        "author_key": author_key,
        "service": service,
        "body": body,
        "ref_value": ref_value,
        "tags": tags or [],
        "ad_mode": ad_mode or "none",
        "ad_target": ad_target or "",
        "posted_by": posted_by or "",
        "created_at": _iso_utc(now),
        "updated_at": _iso_utc(now),
    }


def read_documents(
    author_key: str | None,
    service: str,
    doc_id: str | None = None,
    limit: int = 50,
    offset: int = 0,
    sort_desc: bool = True,
) -> list[dict]:
    """Read documents by author and service. Optional doc_id filter."""
    conditions = ["collection_name = %(coll)s"]
    params = {"coll": service}

    if author_key:
        conditions.append("author_key = %(author)s")
        params["author"] = author_key

    if doc_id:
        conditions.append("doc_id = %(doc_id)s")
        params["doc_id"] = doc_id

    where = " AND ".join(conditions)
    order = "created_at DESC" if sort_desc else "created_at ASC"

    result = client.query(
        f"""
        SELECT doc_id, author_key, collection_name, body, ref_value, tags, created_at, updated_at, posted_by
        FROM (
            SELECT *, row_number() OVER (PARTITION BY doc_id, author_key ORDER BY updated_at DESC) AS rn
            FROM documents
            WHERE {where}
        )
        WHERE rn = 1 AND deleted = 0
        ORDER BY {order}
        LIMIT %(limit)s OFFSET %(offset)s
    """,
        {"limit": limit, "offset": offset, **params},
    )

    rows = []
    for row in result.result_rows:
        rows.append(
            {
                "doc_id": row[0],
                "author_key": row[1],
                "service": row[2],
                "body": _parse_json(row[3]),
                "ref_value": row[4],
                "tags": list(row[5]),
                "created_at": _iso_utc(row[6]),
                "updated_at": _iso_utc(row[7]),
                "posted_by": row[8] or "",
            }
        )
    return rows


def update_document(
    doc_id: str,
    author_key: str,
    service: str,
    body: dict,
    ref_value: str = "",
    tags: list[str] | None = None,
    ad_mode: str = "none",
    ad_target: str = "",
    posted_by: str | None = None,
) -> dict:
    """Update a document (insert new version with higher updated_at, preserve created_at).

    `posted_by` — when None, the existing value is preserved (the update
    doesn't change who authored the doc). When provided, it overrides.
    """
    existing = get_document(doc_id, author_key)
    if not existing:
        return None
    now = _now()
    created_at = _from_iso_utc(existing["created_at"])
    existing_posted_by = existing.get("posted_by", "") or ""
    client.insert(
        "documents",
        [
            [
                doc_id,
                author_key,
                service,
                _json(body),
                ref_value or "",
                tags or [],
                created_at,
                now,
                0,
                ad_mode or "none",
                ad_target or "",
                posted_by if posted_by is not None else existing_posted_by,
            ]
        ],
    )
    return {
        "doc_id": doc_id,
        "author_key": author_key,
        "service": service,
        "body": body,
        "ref_value": ref_value,
        "tags": tags or [],
        "ad_mode": ad_mode or "none",
        "ad_target": ad_target or "",
        "created_at": existing["created_at"],
        "updated_at": _iso_utc(now),
    }


def delete_document(doc_id: str, author_key: str, service: str):
    """Tombstone a document (insert deleted=1 version)."""
    client.command(
        "INSERT INTO documents (doc_id, author_key, collection_name, body, ref_value, tags, created_at, updated_at, deleted, posted_by) "
        "SELECT doc_id, author_key, collection_name, body, ref_value, tags, created_at, now64(6), 1, posted_by "
        "FROM documents WHERE doc_id = %(doc_id)s AND author_key = %(author_key)s AND collection_name = %(service)s AND deleted = 0",
        {"doc_id": doc_id, "author_key": author_key, "service": service},
    )


def get_document_version(doc_id: str, author_key: str) -> dict | None:
    """Exact latest history, including deletion, for durable-create reconciliation.

    Never filter deletion before ranking. A tombstone is an observed result,
    not an absent ID that a retry may recreate. Deletion wins timestamp ties.
    """
    result = client.query(
        "SELECT doc_id, author_key, collection_name, body, ref_value, tags, created_at, updated_at, "
        "ad_mode, ad_target, posted_by, deleted FROM documents "
        "WHERE doc_id = %(doc_id)s AND author_key = %(author_key)s "
        "ORDER BY updated_at DESC, deleted DESC LIMIT 1",
        {"doc_id": doc_id, "author_key": author_key},
    )
    if not result.result_rows:
        return None
    row = result.result_rows[0]
    return {
        "doc_id": row[0],
        "author_key": row[1],
        "service": row[2],
        "body": _parse_json(row[3]),
        "ref_value": row[4],
        "tags": list(row[5]),
        "created_at": _iso_utc(row[6]),
        "updated_at": _iso_utc(row[7]),
        "ad_mode": row[8] or "none",
        "ad_target": row[9] or "",
        "posted_by": row[10] or "",
        "deleted": bool(row[11]),
    }


def get_document(doc_id: str, author_key: str) -> dict | None:
    """Get a single document by doc_id and author_key."""
    result = client.query(
        "SELECT doc_id, author_key, collection_name, body, ref_value, tags, created_at, updated_at, ad_mode, ad_target, posted_by "
        "FROM documents WHERE doc_id = %(doc_id)s AND author_key = %(author_key)s AND deleted = 0 "
        "ORDER BY updated_at DESC LIMIT 1",
        {"doc_id": doc_id, "author_key": author_key},
    )
    if not result.result_rows:
        return None
    row = result.result_rows[0]
    return {
        "doc_id": row[0],
        "author_key": row[1],
        "service": row[2],
        "body": _parse_json(row[3]),
        "ref_value": row[4],
        "tags": list(row[5]),
        "created_at": _iso_utc(row[6]),
        "updated_at": _iso_utc(row[7]),
        "ad_mode": row[8] or "none",
        "ad_target": row[9] or "",
        "posted_by": row[10] or "",
    }


def get_document_any_author(doc_id: str) -> dict | None:
    """Get a document by doc_id without knowing the author.

    Used by the HLS manifest re-check (`services/hls.py`): the stream token
    carries the reader's username, and the endpoint must find the document
    to verify author/membership access — the caller already holds a
    document-bound sig, so this is not an enumeration surface.
    """
    result = client.query(
        "SELECT doc_id, author_key, collection_name, body, ref_value, tags, created_at, updated_at, posted_by "
        "FROM documents WHERE doc_id = %(doc_id)s AND deleted = 0 "
        "ORDER BY updated_at DESC LIMIT 1",
        {"doc_id": doc_id},
    )
    if not result.result_rows:
        return None
    row = result.result_rows[0]
    return {
        "doc_id": row[0],
        "author_key": row[1],
        "service": row[2],
        "body": _parse_json(row[3]),
        "ref_value": row[4],
        "tags": list(row[5]),
        "created_at": _iso_utc(row[6]),
        "updated_at": _iso_utc(row[7]),
        "posted_by": row[8] or "",
    }


def can_read_carrier_post(media_doc_id: str, media_author: str, reader: str, authenticated: bool = False) -> bool:
    """Current readable carriers may use their server-set human uploader (D68).

    Group authorship does not move the upload. Match the same
    `posted_by or author_key` owner used by media resolution, then recheck
    the actual carrier service through the normal read/visibility boundary.
    Candidate tuples rank tombstones first so removed references/links cannot
    revive, including deletion-winning timestamp ties.
    """
    from sqlglot import exp

    from app.v3.services.safe_query import build_safe_query

    log.info("[media] carrier access: started")
    result = client.query(
        "SELECT DISTINCT p.doc_id, p.author_key, p.collection_name, pg.group_id FROM ("
        "SELECT doc_id, author_key, posted_by, collection_name, body, deleted, "
        "row_number() OVER (PARTITION BY doc_id, author_key ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM documents) p JOIN ("
        "SELECT doc_id, group_id, deleted, row_number() OVER ("
        "PARTITION BY doc_id, group_id ORDER BY updated_at DESC, deleted DESC) AS rn FROM doc_groups"
        ") pg ON pg.doc_id = p.doc_id "
        "WHERE p.rn = 1 AND p.deleted = 0 AND pg.rn = 1 AND pg.deleted = 0 "
        "AND coalesce(nullIf(p.posted_by, ''), p.author_key) = %(author)s "
        "AND has(JSONExtractArrayRaw(p.body, 'media_refs'), %(media)s)",
        {"media": json.dumps(media_doc_id), "author": media_author},
    )
    candidates: dict[str, list[tuple[str, str, str]]] = {}
    for doc_id, author, service, group in result.result_rows:
        candidates.setdefault(service, []).append((doc_id, author, group))

    def literal(value):
        # Opaque values survive both compiler parser/generator passes.
        return exp.func("unhex", exp.Literal.string(value.encode("utf-8").hex()))

    for service, tuples in candidates.items():
        groups = readable_groups(reader, service, authenticated, list(dict.fromkeys(t[2] for t in tuples)))
        if not groups:
            continue
        query = (
            exp.select("doc_id")
            .from_(exp.Table(this=exp.to_identifier(service, quoted=True)))
            .where(
                exp.In(
                    this=exp.Tuple(expressions=[exp.column(c) for c in ("doc_id", "author_key", "group_id")]),
                    expressions=[exp.Tuple(expressions=[literal(v) for v in t]) for t in tuples],
                )
            )
            .where(
                exp.EQ(
                    this=exp.func(
                        "coalesce",
                        exp.func("nullIf", exp.column("posted_by"), exp.Literal.string("")),
                        exp.column("author_key"),
                    ),
                    expression=literal(media_author),
                )
            )
            .where(
                exp.func(
                    "has",
                    exp.func("JSONExtractArrayRaw", exp.column("body"), exp.Literal.string("media_refs")),
                    literal(json.dumps(media_doc_id)),
                )
            )
            .limit(1)
        )
        compiled = build_safe_query(query.sql(dialect="clickhouse"), {service: groups}, reader)
        if client.query(compiled).result_rows:
            log.info("[media] carrier access: allowed")
            return True
    log.info("[media] carrier access: denied")
    return False


# ---------------------------------------------------------------------------
# Doc Groups
# ---------------------------------------------------------------------------


def attach_doc_to_groups(doc_id: str, group_ids: list[str], version_time: datetime | None = None):
    """Attach a document to multiple groups."""
    if not group_ids:
        return
    now = version_time or _now()
    rows = [[doc_id, gid, now, now, 0] for gid in group_ids]
    client.insert("doc_groups", rows)


def detach_doc_from_groups(doc_id: str):
    """Tombstone all group attachments for a document.

    Uses millisecond precision and advances past any stored ``updated_at``
    (matching ``set_doc_attachment``) so a same-second detach always outranks
    an earlier attachment.
    """
    client.command(
        "INSERT INTO doc_groups (doc_id, group_id, created_at, updated_at, deleted) "
        "SELECT doc_id, group_id, min(created_at), "
        "greatest(now64(3), max(updated_at) + INTERVAL 1 MILLISECOND), 1 "
        "FROM doc_groups WHERE doc_id = %(doc_id)s AND deleted = 0 "
        "GROUP BY doc_id, group_id",
        {"doc_id": doc_id},
    )


def set_doc_attachment(doc_id: str, group_id: str, attached: bool):
    """Append only this target; sequential versions exceed stored millisecond time.

    Independent targets cannot clobber each other. This is not same-target CAS.
    """
    client.command(
        "INSERT INTO doc_groups (doc_id, group_id, created_at, updated_at, deleted) "
        "SELECT %(doc_id)s, %(group_id)s, "
        "if(count() = 0, now64(3), min(created_at)), "
        "greatest(now64(3), max(updated_at) + INTERVAL 1 MILLISECOND), %(deleted)s "
        "FROM doc_groups WHERE doc_id = %(doc_id)s AND group_id = %(group_id)s",
        {"doc_id": doc_id, "group_id": group_id, "deleted": int(not attached)},
    )


def replace_doc_groups(doc_id: str, group_ids: list[str]):
    """Tombstone old group attachments, insert new ones."""
    detach_doc_from_groups(doc_id)
    attach_doc_to_groups(doc_id, group_ids)


def get_doc_groups(doc_id: str) -> list[str]:
    """Get active group IDs for a document."""
    result = client.query(
        # Rank tombstones too: an old live attachment is not current authority.
        "SELECT group_id FROM ("
        "SELECT group_id, deleted, row_number() OVER ("
        "PARTITION BY doc_id, group_id ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM doc_groups WHERE doc_id = %(doc_id)s"
        ") WHERE rn = 1 AND deleted = 0",
        {"doc_id": doc_id},
    )
    return [row[0] for row in result.result_rows]


# ---------------------------------------------------------------------------
# Group Contracts
# ---------------------------------------------------------------------------


def create_group(
    group_id: str,
    roles: list[dict],
    join_policy: str,
    discoverable: bool | None = None,
    tags: list[str] | None = None,
    membership_visibility: str | None = None,
) -> dict:
    """Create a group contract.

    ``discoverable`` (D53, amended) lists the group in the public directory.
    It defaults to ``False`` — groups are NOT discoverable by default; listing
    is an opt-in the owner makes explicitly. Pass ``discoverable=True`` to list
    the group in the directory.

    ``tags`` (D78) is the group's generic label set — the platform stores and
    matches them (``has(tags, …)``); the app decides what they mean (e.g.
    ``web10-social-group``). Defaults to ``[]``.

    ``membership_visibility`` (D80) governs whether *who is in the group* is
    publicly enumerable: ``'public'`` → membership rows appear in the public
    reads (by-user, members/list, the memberships query CTE); ``'hidden'`` →
    they don't. Defaults to ``'hidden'`` (the conservative default).
    """
    roles = canonical_roles(roles)
    if discoverable is None:
        discoverable = False
    if tags is None:
        tags = []
    if membership_visibility is None:
        membership_visibility = "hidden"
    now = _now()
    client.insert(
        "group_contracts",
        [[group_id, _json(roles), join_policy, int(discoverable), now, now, 0, tags, membership_visibility]],
        column_names=[
            "group_id",
            "roles",
            "join_policy",
            "discoverable",
            "created_at",
            "updated_at",
            "deleted",
            "tags",
            "membership_visibility",
        ],
    )
    return {
        "group_id": group_id,
        "roles": roles,
        "join_policy": join_policy,
        "discoverable": discoverable,
        "tags": list(tags),
        "membership_visibility": membership_visibility,
        "created_at": _iso_utc(now),
    }


def get_group(group_id: str) -> dict | None:
    """Get a group contract (latest version).

    Dedup first (latest row wins, tombstones included) then filter deleted=0 —
    a deleted group must not be found by its stale active row.
    """
    result = client.query(
        "SELECT group_id, roles, join_policy, discoverable, tags, membership_visibility, created_at, updated_at "
        "FROM (SELECT group_id, roles, join_policy, discoverable, tags, membership_visibility, created_at, updated_at, deleted, "
        "row_number() OVER (PARTITION BY group_id ORDER BY updated_at DESC, deleted DESC) as rn "
        "FROM group_contracts WHERE group_id = %(group_id)s) "
        "WHERE rn = 1 AND deleted = 0",
        {"group_id": group_id},
    )
    if not result.result_rows:
        return None
    row = result.result_rows[0]
    return {
        "group_id": row[0],
        "roles": _parse_json(row[1]),
        "join_policy": row[2],
        "discoverable": bool(row[3]),
        "tags": list(row[4]),
        "membership_visibility": row[5],
        "created_at": _iso_utc(row[6]),
        "updated_at": _iso_utc(row[7]),
    }


def delete_group(group_id: str):
    """Tombstone a group contract and all its members."""
    # Tombstone the group contract
    client.command(
        "INSERT INTO group_contracts (group_id, roles, join_policy, discoverable, created_at, updated_at, deleted) "
        "SELECT group_id, roles, join_policy, discoverable, created_at, now64(6), 1 "
        "FROM group_contracts WHERE group_id = %(group_id)s AND deleted = 0",
        {"group_id": group_id},
    )
    # Tombstone all members
    client.command(
        "INSERT INTO group_members (group_id, member_key, role, joined_at, updated_at, deleted) "
        "SELECT group_id, member_key, role, joined_at, now64(6), 1 "
        "FROM group_members WHERE group_id = %(group_id)s AND deleted = 0",
        {"group_id": group_id},
    )
    # Tombstone all join requests
    client.command(
        "INSERT INTO group_join_requests (group_id, requester_key, status, requested_at, resolved_at, updated_at, deleted) "
        "SELECT group_id, requester_key, status, requested_at, resolved_at, now64(6), 1 "
        "FROM group_join_requests WHERE group_id = %(group_id)s AND deleted = 0",
        {"group_id": group_id},
    )


def update_group(group_id: str, **kwargs):
    """Update a group contract (insert new version)."""
    existing = get_group(group_id)
    if not existing:
        return None
    roles = canonical_roles(kwargs["roles"]) if "roles" in kwargs else existing["roles"]
    join_policy = kwargs.get("join_policy", existing["join_policy"])
    discoverable = kwargs.get("discoverable", existing["discoverable"])
    # tags (D78): None = leave unchanged; a list = replace.
    tags = kwargs.get("tags", existing.get("tags", []))
    # membership_visibility (D80): None = leave unchanged.
    membership_visibility = kwargs.get("membership_visibility", existing.get("membership_visibility", "hidden"))
    now = _now()
    client.insert(
        "group_contracts",
        [
            [
                group_id,
                _json(roles),
                join_policy,
                int(discoverable),
                existing["created_at"],
                now,
                0,
                tags,
                membership_visibility,
            ]
        ],
        column_names=[
            "group_id",
            "roles",
            "join_policy",
            "discoverable",
            "created_at",
            "updated_at",
            "deleted",
            "tags",
            "membership_visibility",
        ],
    )
    return {
        "group_id": group_id,
        "roles": roles,
        "join_policy": join_policy,
        "discoverable": discoverable,
        "tags": list(tags),
        "membership_visibility": membership_visibility,
        "updated_at": _iso_utc(now),
    }


# ---------------------------------------------------------------------------
# Group Members
# ---------------------------------------------------------------------------


def add_group_member(group_id: str, member_key: str, role: str) -> dict:
    """Add a member to a group."""
    now = _now()
    client.insert(
        "group_members",
        [[group_id, member_key, role, now, now, 0]],
    )
    return {
        "group_id": group_id,
        "member_key": member_key,
        "role": role,
        "joined_at": _iso_utc(now),
    }


def remove_group_member(group_id: str, member_key: str):
    """Tombstone a group member.

    now64(6) (microsecond) — not now() (second) — so the tombstone's
    updated_at is never earlier than the active row it supersedes when both
    land in the same second; the reader's row_number() keys off updated_at.
    """
    client.command(
        "INSERT INTO group_members (group_id, member_key, role, joined_at, updated_at, deleted) "
        "SELECT group_id, member_key, role, joined_at, now64(6), 1 "
        "FROM group_members WHERE group_id = %(group_id)s AND member_key = %(member_key)s AND deleted = 0",
        {"group_id": group_id, "member_key": member_key},
    )


def ensure_creator_owner(group_id: str, creator: str, roles: list[dict]) -> None:
    """Ensure the creator of a group holds the `owner` role.

    The creator is the `{creator}` segment of a created group id
    (`{provider}/groups/users/{creator}/{slug}`). The node resolves the acting
    user to the bare username, so a client that stores the owner row under a
    different key form (e.g. `{provider}/users/{creator}`) can leave the
    creator with no resolvable management role — a "dead" group. This inserts a
    current `owner` row for the creator's bare username when needed. The
    ReplacingMergeTree-style latest-row dedup used by readers makes the new row
    win over an older non-owner row.

    This is a no-op when the contract defines no `owner` role (for example, DM
    groups) or when the creator is already the owner.
    """
    if not any(isinstance(r, dict) and r.get("name") == "owner" for r in roles or []):
        return

    existing = get_group_member(group_id, creator)
    if existing and existing.get("role") == "owner":
        return

    add_group_member(group_id, creator, "owner")


def heal_followers_group_owner(group_id: str, user: str) -> None:
    """Self-heal the owner row of a user-created (followers) group.

    A user-created group's id is ``{provider}/groups/users/{creator}/{slug}`` —
    the creator is the owner by definition. When the creator's member row is
    missing or drifted to a non-owner role, the group is dead for its creator:
    ``get_user_groups`` (the ``/list`` read) drops it, so the client's
    followers-group heal (``ensureFollowers``) sees "not a member" and joins
    with the ``member`` role — which never upgrades the row back to owner, and
    every owner-only surface (the profile's posts read, the moderation gate)
    keeps failing. The join is a one-way ratchet into the dead state.

    The fix is the same latest-row dedup the readers use: insert a current
    ``owner`` row for the creator's bare username. It wins over the stale
    member row (higher ``updated_at``), and it is idempotent — a no-op when the
    creator already holds the owner role or the contract defines no owner role
    (DM groups, the discover board).
    """
    group = get_group(group_id)
    if not group:
        return
    ensure_creator_owner(group_id, user, group.get("roles") or [])


def get_group_members(group_id: str, limit: int = 100, offset: int = 0) -> list[dict]:
    """Get active members of a group (deduplicated by latest version).

    A remove/leave is a tombstone (deleted=1). We must dedup FIRST (latest
    row per member_key wins, tombstones included) and only then filter
    deleted=0 — filtering deleted=0 up front would let a stale active row
    resurrect a member who was removed or left.
    """
    result = client.query(
        "SELECT member_key, role, joined_at "
        "FROM (SELECT member_key, role, joined_at, deleted, "
        "row_number() OVER (PARTITION BY member_key ORDER BY updated_at DESC, deleted DESC) as rn "
        "FROM group_members "
        "WHERE group_id = %(group_id)s) "
        "WHERE rn = 1 AND deleted = 0 "
        "ORDER BY member_key "
        "LIMIT %(limit)s OFFSET %(offset)s",
        {"group_id": group_id, "limit": limit, "offset": offset},
    )
    return [{"member_key": row[0], "role": row[1], "joined_at": _iso_utc(row[2])} for row in result.result_rows]


def get_group_member(group_id: str, member_key: str) -> dict | None:
    """Get a specific member of a group (latest version).

    Dedups by updated_at (tombstones included) then filters deleted=0, so a
    removed/left member resolves to their current state, not a stale row.
    """
    result = client.query(
        "SELECT member_key, role, joined_at FROM (SELECT member_key, role, joined_at, deleted, "
        "row_number() OVER (PARTITION BY member_key ORDER BY updated_at DESC, deleted DESC) as rn "
        "FROM group_members "
        "WHERE group_id = %(group_id)s AND member_key = %(member_key)s) "
        "WHERE rn = 1 AND deleted = 0",
        {"group_id": group_id, "member_key": member_key},
    )
    if not result.result_rows:
        return None
    row = result.result_rows[0]
    return {"member_key": row[0], "role": row[1], "joined_at": _iso_utc(row[2])}


def is_group_member(group_id: str, member_key: str) -> bool:
    """Check if a user is an active member of a group."""
    return get_group_member(group_id, member_key) is not None


# ---------------------------------------------------------------------------
# D58 — effective roles (per-service permission maps + principal classes)
# ---------------------------------------------------------------------------
# A role's permissions are a per-service map {service: [ops]}. The legacy
# shape {services: [...], permissions: [...]} is normalized to the map on read
# (D58 transition — old clients keep working until they migrate). Access is
# granted to three nested principal classes, stored as reserved group_members
# keys: 'anyone' (every request), 'authenticated' (a valid token), and the
# principal's own member role (if a member). A principal's effective role is
# the UNION of the permission maps of every class they belong to. See
# groups/access.md + D58.


def _normalize_role_perms(role_def: dict) -> dict:
    """Normalize a role's permissions to the per-service map shape.

    Accepts both the D58 shape ``{permissions: {service: [ops]}}`` and the
    legacy ``{services: [...], permissions: [...]}`` (the flat list applied to
    each listed service; a missing/empty services list → the ``'*'`` wildcard
    key). Returns ``{service: [ops]}``.
    """
    if not isinstance(role_def, dict):
        return {}
    perms = role_def.get("permissions")
    if isinstance(perms, dict):
        return {svc: list(ops) for svc, ops in perms.items() if ops}
    services = role_def.get("services") or ["*"]
    flat = list(perms or [])
    return {svc: list(flat) for svc in services} if flat else {}


def effective_role_perms(group_id: str, principal: str, authenticated: bool = False) -> dict:
    """The union of the permission maps of every principal class ``principal``
    belongs to in ``group_id`` (D58). Returns ``{service: [ops]}``.

    Classes (nested, broadest first): the **public** class (every request —
    the ``'anyone'`` reserved key, or the legacy ``'anon'`` key until the D58
    backfill renames it), ``'authenticated'`` (if ``authenticated``), and the
    principal's own member role (if a member). An unknown group, or a principal
    in no class, → ``{}`` (no permissions).
    """
    group = get_group(group_id)
    if not group:
        return {}
    roles_by_name = {r.get("name"): r for r in group.get("roles", []) if isinstance(r, dict)}

    def perms_for(member_key: str) -> dict:
        m = get_group_member(group_id, member_key)
        if not m:
            return {}
        return _normalize_role_perms(roles_by_name.get(m["role"], {}))

    # The public class: 'anyone' (D58) or 'anon' (legacy key, renamed by the
    # backfill). Matching both keeps public groups readable during the
    # transition, before the rename lands.
    class_keys = ["anyone", "anon"]
    if authenticated:
        class_keys.append("authenticated")
    if principal and principal != "anon":
        class_keys.append(principal)

    merged: dict = {}
    for mk in class_keys:
        for svc, ops in perms_for(mk).items():
            bucket = merged.setdefault(svc, [])
            for op in ops:
                if op not in bucket:
                    bucket.append(op)
    return merged


def _effective_allows(perms: dict, service: str, op: str) -> bool:
    """Does the effective per-service map grant ``op`` on ``service``? The
    ``'*'`` wildcard key covers every document service."""
    try:
        service = canonical_service(service, metadata=True)
    except ValueError:
        return False
    if op in perms.get(service, []):
        return True
    return op in perms.get("*", [])


def can_read_group(group_id: str, principal: str, service: str, authenticated: bool = False) -> bool:
    """Can `principal` read `service` in `group_id` (D58 read gate)?

    A **member** can read all services in the group (membership grants read —
    the existing behavior; the per-service role scopes *write* access, not
    read). A **non-member** can read if the `anyone`/`authenticated` grant
    grants `readAll` on the service (D58: public / signed-in-only groups)."""
    if is_group_member(group_id, principal):
        return True
    perms = effective_role_perms(group_id, principal, authenticated)
    return _effective_allows(perms, service, "readAll")


def can_write_group(group_id: str, principal: str, service: str, authenticated: bool = True) -> bool:
    """Can `principal` create `service` content in `group_id` (D58 write gate —
    closes the attach hole)?

    A **member** can write to the group's content (membership grants write —
    the existing behavior; the per-service role scopes fine-grained control,
    e.g. a persona posts AND reacts on the board even though the board's member
    role lists only `posts`). A **non-member** can write only if the
    `anyone`/`authenticated` grant grants `create` on the service (a public
    board where anyone can post) — a bystander of a private group writes
    nothing (the attach hole stays closed)."""
    if is_group_member(group_id, principal):
        return True
    perms = effective_role_perms(group_id, principal, authenticated)
    return _effective_allows(perms, service, "create")


def can_submit_to_group(group_id: str, principal: str, service: str) -> bool:
    """May ``principal`` offer ``service`` content to this group for approval (D133)?"""
    return _effective_allows(effective_role_perms(group_id, principal, authenticated=True), service, "submit")


def readable_groups(principal: str, service: str, authenticated: bool, candidate_group_ids: list[str]) -> list[str]:
    """Production read gate: bounded metadata round-trips, with explicit rollback."""
    resolve = readable_groups_batched if settings.READABLE_RESOLUTION_MODE == "batched" else readable_groups_per_group
    return resolve(principal, service, authenticated, candidate_group_ids)


def readable_groups_per_group(
    principal: str, service: str, authenticated: bool, candidate_group_ids: list[str]
) -> list[str]:
    """Filter ``candidate_group_ids`` to the groups ``principal`` can read
    ``service`` in (D58). Order-preserving.

    Note: this is one effective-role check per candidate group (a few small
    metadata queries each). Correct first; a batched variant is the fast-follow
    for high-fanout feed reads.
    """
    return [g for g in candidate_group_ids if can_read_group(g, principal, service, authenticated)]


def readable_groups_batched(
    principal: str, service: str, authenticated: bool, candidate_group_ids: list[str]
) -> list[str]:
    """Batched version of :func:`readable_groups` for high-fanout reads (the
    people directory — every user's followers group at once).

    Identical semantics to :func:`readable_groups` (order-preserving; a group
    is readable iff the principal is a member, or — for a real principal — the
    group's ``anyone``/``authenticated`` grant allows ``readAll`` on
    ``service``), but it resolves byte-bounded chunks in up to three batched
    queries instead of a handful of point queries per group.

    Membership is deduped the same way the read path dedupes (latest row per
    (group, member) wins, tombstones included, then ``deleted = 0``) so a
    removed/left member does not count. As in can_read_group, an active
    membership itself grants reads; a non-member needs a live role contract.
    All-member candidate sets need only the membership query (including K=1).
    """
    if not candidate_group_ids:
        return []

    gids = list(dict.fromkeys(candidate_group_ids))  # dedupe, preserve order
    readable: set[str] = set()
    batch: list[str] = []
    size = 0
    for gid in gids:
        # Conservative escaped UTF-8 literal budget, below CH's default 256 KiB
        # query limit. Do not turn a large denied candidate set into a SQL error.
        cost = 2 * len(gid.encode("utf-8")) + 32
        if cost > 96 * 1024:
            readable.update(readable_groups_per_group(principal, service, authenticated, [gid]))
            continue  # A single huge ID retains the scalar path's existing limit.
        if batch and size + cost > 96 * 1024:
            readable.update(_readable_groups_batch(principal, service, authenticated, batch))
            batch, size = [], 0
        batch.append(gid)
        size += cost
    if batch:
        readable.update(_readable_groups_batch(principal, service, authenticated, batch))
    return [g for g in candidate_group_ids if g in readable]


def _readable_groups_batch(principal: str, service: str, authenticated: bool, gids: list[str]) -> list[str]:
    params: dict = {f"g{i}": g for i, g in enumerate(gids)}
    in_clause = ", ".join(f"%(g{i})s" for i in range(len(gids)))

    # 1. The principal's own active memberships among the candidates.
    result = client.query(
        "SELECT group_id FROM (SELECT group_id, deleted, "
        "row_number() OVER (PARTITION BY group_id, member_key ORDER BY updated_at DESC, deleted DESC) as rn "
        f"FROM group_members WHERE member_key = %(member_key)s AND group_id IN ({in_clause})) "
        "WHERE rn = 1 AND deleted = 0",
        {"member_key": principal, **params},
    )
    member_groups = {row[0] for row in result.result_rows}
    if member_groups == set(gids):
        return list(gids)

    # 2. The reserved public-class member rows among the candidates.
    class_keys = ["anyone", "anon"]
    if authenticated:
        class_keys.append("authenticated")
    class_params = {f"k{i}": k for i, k in enumerate(class_keys)}
    class_in = ", ".join(f"%(k{i})s" for i in range(len(class_keys)))
    result = client.query(
        "SELECT group_id, member_key, role FROM (SELECT group_id, member_key, role, deleted, "
        "row_number() OVER (PARTITION BY group_id, member_key ORDER BY updated_at DESC, deleted DESC) as rn "
        f"FROM group_members WHERE member_key IN ({class_in}) AND group_id IN ({in_clause})) "
        "WHERE rn = 1 AND deleted = 0",
        {**class_params, **params},
    )
    class_roles: dict[str, dict[str, str]] = {}
    for group_id, member_key, role in result.result_rows:
        class_roles.setdefault(group_id, {})[member_key] = role

    # 3. The role definitions for the candidate groups.
    result = client.query(
        "SELECT group_id, roles FROM (SELECT group_id, roles, deleted, "
        "row_number() OVER (PARTITION BY group_id ORDER BY updated_at DESC, deleted DESC) as rn "
        f"FROM group_contracts WHERE group_id IN ({in_clause})) "
        "WHERE rn = 1 AND deleted = 0",
        params,
    )
    roles_by_group: dict[str, list[dict]] = {row[0]: _parse_json(row[1]) for row in result.result_rows}

    readable: set[str] = set(member_groups)
    for gid in gids:
        if gid in readable:
            continue
        roles = roles_by_group.get(gid)
        if not roles:
            continue
        roles_by_name = {r.get("name"): r for r in roles if isinstance(r, dict)}
        merged: dict[str, list[str]] = {}
        for member_key, role_name in class_roles.get(gid, {}).items():
            for svc, ops in _normalize_role_perms(roles_by_name.get(role_name, {})).items():
                bucket = merged.setdefault(svc, [])
                for op in ops:
                    if op not in bucket:
                        bucket.append(op)
        if _effective_allows(merged, service, "readAll"):
            readable.add(gid)

    return [g for g in gids if g in readable]


def has_mgmt_permission(group_id: str, principal: str, permission: str) -> bool:
    """Does ``principal``'s effective role grant the management ``permission``
    (D58)? Structural ops on the group itself (manageRoles, assignRoles,
    revokeRoles, deleteGroup, the join/member ops) live under the reserved
    ``'group'`` key in the new role shape — but in the legacy flat shape they
    sit in the flat list, which normalizes under the ``'*'`` wildcard. Both are
    checked during the transition (until the backfill moves them to ``'group'``).

    Note: ``hideAll`` is NOT a structural op — it hides a *doc*, so it's a
    content op scoped to the service key (see ``can_moderate_service``)."""
    perms = effective_role_perms(group_id, principal, authenticated=True)
    return permission in perms.get("group", []) or permission in perms.get("*", [])


def can_moderate_service(group_id: str, principal: str, service: str) -> bool:
    """Can ``principal`` hide/restore content of ``service`` in ``group_id``
    (D58)? ``hideAll`` is a content op (it hides a *doc*), so it's scoped to the
    service key (or the ``'*'`` wildcard), not the structural ``'group'`` key.
    A moderator with ``hideAll`` on ``posts`` can hide posts but not comments."""
    perms = effective_role_perms(group_id, principal, authenticated=True)
    return _effective_allows(perms, service, "hideAll")


def can_moderate_group(group_id: str, principal: str) -> bool:
    """Can ``principal`` moderate ANY content in ``group_id`` (D58)? Checks
    whether the effective role grants ``hideAll`` on any service (or the ``'*'``
    wildcard). Used by the list-hidden-docs endpoint (a moderation read with no
    specific doc/service)."""
    perms = effective_role_perms(group_id, principal, authenticated=True)
    return any("hideAll" in ops for ops in perms.values())


def get_group_member_keys(group_id: str) -> list[str]:
    """All active member keys of a group (deduplicated, no limit).

    Used by the discover-group backfill to know who is already enrolled —
    one query instead of one membership check per user.
    """
    result = client.query(
        "SELECT member_key FROM (SELECT member_key, deleted, "
        "row_number() OVER (PARTITION BY member_key ORDER BY updated_at DESC, deleted DESC) as rn "
        "FROM group_members WHERE group_id = %(group_id)s) "
        "WHERE rn = 1 AND deleted = 0",
        {"group_id": group_id},
    )
    return [row[0] for row in result.result_rows]


def _get_group_member_counts(group_ids: list[str]) -> dict[str, int]:
    """Get deduplicated active member counts for a batch of groups.

    Returns {group_id: member_count}.  Uses a single query so the
    window function lives at the top level (ClickHouse cannot decorrelate
    window functions inside correlated scalar sub-queries).
    """
    if not group_ids:
        return {}
    result = client.query(
        "SELECT group_id, count() AS cnt "
        "FROM (SELECT group_id, member_key, deleted "
        "FROM group_members WHERE group_id IN %(group_ids)s "
        "QUALIFY row_number() OVER (PARTITION BY group_id, member_key ORDER BY updated_at DESC, deleted DESC) = 1) "
        "WHERE deleted = 0 "
        "GROUP BY group_id",
        {"group_ids": group_ids},
    )
    return {row[0]: row[1] for row in result.result_rows}


def group_member_counts(group_ids: list[str]) -> dict[str, int]:
    """Member counts from the kept sizes, a few seconds old at most, or counted now."""
    from app.v3.services import indexes

    if not indexes.ready("group_sizes"):
        return _get_group_member_counts(group_ids)
    return {group: n for group, (n, _) in indexes.group_sizes(group_ids).items()}


def list_discoverable_groups(limit: int = 50, offset: int = 0, sort: str = "name", q: str = "") -> list[dict]:
    """List the discoverable groups (the directory). Minimal: id, join_policy,
    roles. The endpoint layers on member count + identity (name, tags). ``q`` keeps
    groups whose name or owner contains it."""
    from app.v3.services import indexes

    order = {
        "name": "gc.group_id",
        "newest": "gc.made DESC, gc.group_id",
        "popular": "coalesce(mc.cnt, 0) DESC, gc.group_id",
    }[sort]
    counts_join = ""
    if sort == "popular":
        sizes = (
            "SELECT group_id, n AS cnt FROM group_sizes FINAL"
            if indexes.ready("group_sizes")
            else "SELECT group_id, count() AS cnt FROM (SELECT group_id, member_key FROM group_members "
            "GROUP BY group_id, member_key HAVING argMax(deleted, (updated_at, deleted)) = 0) GROUP BY group_id"
        )
        counts_join = f" LEFT JOIN ({sizes}) mc ON gc.group_id = mc.group_id "
    # The page is picked from short columns. Contracts can be long and are read for it alone.
    match = (
        "WHERE arrayExists(part -> positionCaseInsensitiveUTF8(part, %(q)s) > 0, "
        "arraySlice(splitByChar('/', group_id), -2)) "
        if q
        else ""
    )
    picked = [
        row[0]
        for row in client.query(
            "SELECT gc.group_id FROM (SELECT group_id, argMax(created_at, (updated_at, deleted)) AS made "
            f"FROM group_contracts {match}GROUP BY group_id HAVING argMax(deleted, (updated_at, deleted)) = 0 "
            f"AND argMax(discoverable, (updated_at, deleted)) = 1) gc {counts_join}ORDER BY {order} "
            "LIMIT %(limit)s OFFSET %(offset)s",
            {"limit": limit, "offset": offset, **({"q": q} if q else {})},
        ).result_rows
    ]
    if not picked:
        return []
    result = client.query(
        "SELECT group_id, join_policy, roles, created_at FROM (SELECT * FROM group_contracts WHERE group_id IN %(picked)s "
        "ORDER BY updated_at DESC, deleted DESC LIMIT 1 BY group_id) WHERE deleted = 0 AND discoverable = 1",
        {"picked": picked},
    )
    rows = sorted(result.result_rows, key=lambda row: picked.index(row[0]))
    return [
        {"group_id": row[0], "join_policy": row[1], "roles": _parse_json(row[2]), "created_at": _iso_utc(row[3])}
        for row in rows
    ]


def _memberships_table() -> str:
    """The same rows, sorted by member once the copy is complete."""
    from app.v3.services import indexes

    return "group_members_by_member" if indexes.ready("memberships") else "group_members"


def get_user_groups(member_key: str, tags: list[str] | None = None) -> list[dict]:
    """Get all groups a user belongs to (deduplicated by latest version).

    Dedup first (latest row wins, tombstones included) then filter deleted=0
    on both sides — a left group's stale active row must not linger here.

    ``tags`` (D78): an optional server-side tag filter — only groups that carry
    EVERY given tag are returned (``has(gc.tags, %(tagN)s)`` ANDed, the same
    idiom as the doc read). This is how a surface selects its groups (My Groups
    = ``tags=['web10-social-group']``) without client-side id-pattern matching.
    """
    params: dict = {"member_key": member_key}
    tag_where = ""
    if tags:
        tag_where = " AND (" + " AND ".join(f"has(gc.tags, %(tag{i})s)" for i in range(len(tags))) + ")"
        for i, t in enumerate(tags):
            params[f"tag{i}"] = t
    memberships = _memberships_table()
    result = client.query(
        "SELECT gc.group_id, gc.join_policy, gc.tags, gm.role AS my_role "
        "FROM (SELECT group_id, member_key, role, deleted, "
        "row_number() OVER (PARTITION BY group_id, member_key ORDER BY updated_at DESC, deleted DESC) as rn "
        f"FROM {memberships} WHERE member_key = %(member_key)s) gm "
        "JOIN (SELECT group_id, join_policy, tags, deleted, "
        "row_number() OVER (PARTITION BY group_id ORDER BY updated_at DESC, deleted DESC) as rn "
        f"FROM group_contracts WHERE group_id IN (SELECT group_id FROM {memberships} WHERE member_key = %(member_key)s)) gc "
        "ON gm.group_id = gc.group_id "
        "WHERE gm.rn = 1 AND gc.rn = 1 AND gm.deleted = 0 AND gc.deleted = 0 AND gm.member_key = %(member_key)s"
        + tag_where,
        params,
    )
    # Collect group ids for member-count lookup
    group_ids = [row[0] for row in result.result_rows]
    counts = group_member_counts(group_ids)

    seen = set()
    out = []
    for row in result.result_rows:
        if row[0] not in seen:
            seen.add(row[0])
            out.append(
                {
                    "group_id": row[0],
                    "join_policy": row[1],
                    "tags": list(row[2]),
                    "my_role": row[3],
                    "member_count": counts.get(row[0], 0),
                }
            )
    return out


def get_user_public_groups(member_key: str, tag: str | None = None, limit: int = 50, offset: int = 0) -> list[dict]:
    """D80: the public "what groups is user X in?" read.

    Returns the user's memberships in **``membership_visibility == 'public'``**
    groups only — the groups whose membership is publicly enumerable. Hidden
    groups (dm / close-friends) never surface here, so a reader can never
    enumerate who X is DMing. Anon-readable (no principal gate — the visibility
    is the group's own policy, not the reader's).

    ``tag`` (optional): filter to groups carrying that single tag (the D78 tag
    column) — e.g. ``"web10-social-followers"`` for the following-list.

    Paged (``limit`` / ``offset``), ordered by ``group_id`` (stable). Each row
    carries the group's metadata (``tags``, ``join_policy``, ``discoverable``)
    alongside the membership (``role``, ``joined_at``) so the app renders rich
    cards in one round-trip.
    """
    params: dict = {"member_key": member_key, "limit": limit, "offset": offset}
    tag_where = ""
    if tag:
        tag_where = " AND has(gc.tags, %(tag)s)"
        params["tag"] = tag
    memberships = _memberships_table()
    result = client.query(
        "SELECT gc.group_id, gm.role, gm.joined_at, gc.join_policy, gc.discoverable, gc.tags "
        "FROM (SELECT group_id, member_key, role, joined_at, deleted, "
        "row_number() OVER (PARTITION BY group_id, member_key ORDER BY updated_at DESC, deleted DESC) as rn "
        f"FROM {memberships} WHERE member_key = %(member_key)s) gm "
        "JOIN (SELECT group_id, join_policy, discoverable, tags, membership_visibility, deleted, "
        "row_number() OVER (PARTITION BY group_id ORDER BY updated_at DESC, deleted DESC) as rn "
        f"FROM group_contracts WHERE group_id IN (SELECT group_id FROM {memberships} WHERE member_key = %(member_key)s)) gc "
        "ON gm.group_id = gc.group_id "
        "WHERE gm.rn = 1 AND gc.rn = 1 AND gm.deleted = 0 AND gc.deleted = 0 "
        "AND gm.member_key = %(member_key)s AND gc.membership_visibility = 'public'"
        + tag_where
        + " ORDER BY gc.group_id LIMIT %(limit)s OFFSET %(offset)s",
        params,
    )
    return [
        {
            "group_id": row[0],
            "role": row[1],
            "joined_at": _iso_utc(row[2]),
            "join_policy": row[3],
            "discoverable": bool(row[4]),
            "tags": list(row[5]),
        }
        for row in result.result_rows
    ]


def count_user_public_groups(member_key: str, tag: str | None = None) -> dict[str, int]:
    """How many groups :func:`get_user_public_groups` lists in all, by role."""
    memberships = _memberships_table()
    result = client.query(
        "SELECT gm.role, count() FROM (SELECT group_id, argMax(role, (updated_at, deleted)) AS role "
        f"FROM {memberships} WHERE member_key = %(member_key)s GROUP BY group_id "
        "HAVING argMax(deleted, (updated_at, deleted)) = 0) gm "
        "JOIN (SELECT group_id FROM group_contracts "
        f"WHERE group_id IN (SELECT group_id FROM {memberships} WHERE member_key = %(member_key)s) GROUP BY group_id "
        "HAVING argMax(deleted, (updated_at, deleted)) = 0 "
        "AND argMax(membership_visibility, (updated_at, deleted)) = 'public'"
        + (" AND has(argMax(tags, (updated_at, deleted)), %(tag)s)" if tag else "")
        + ") gc ON gm.group_id = gc.group_id GROUP BY gm.role",
        {"member_key": member_key, **({"tag": tag} if tag else {})},
    )
    return {row[0]: int(row[1]) for row in result.result_rows}


def count_group_members(group_ids: list[str], reader: str | None, members: list[str]) -> dict[str, dict]:
    """Counts for many groups at once. ``reader`` is a certified principal, or None. The
    counts can be a few seconds old. The reader's own role and the visibility never are."""
    from app.v3.services import indexes

    group_ids = sorted(set(group_ids))
    mine = [reader] if reader else []
    if reader and "/" not in reader:
        mine.append(f"{settings.PROVIDER}/users/{reader}")  # D84: either form of a local person
    roles = {}
    if mine:
        rows = client.query(
            "SELECT group_id, argMax(role, (updated_at, deleted)) FROM group_members "
            "WHERE group_id IN %(groups)s AND member_key IN %(mine)s GROUP BY group_id, member_key "
            "HAVING argMax(deleted, (updated_at, deleted)) = 0",
            {"groups": group_ids, "mine": mine},
        ).result_rows
        roles = dict(rows)
    public = {
        row[0]: row[1] == "public"
        for row in client.query(
            "SELECT group_id, argMax(membership_visibility, (updated_at, deleted)) FROM group_contracts "
            "WHERE group_id IN %(groups)s GROUP BY group_id HAVING argMax(deleted, (updated_at, deleted)) = 0",
            {"groups": group_ids},
        ).result_rows
    }
    shown = [g for g in public if public[g] or g in roles]
    out = {g: {"joined": {}, "my_role": roles.get(g), "matching": 0} for g in shown}
    for group, (_, joined) in indexes.group_sizes(shown).items():
        out[group]["joined"] = joined
    if shown and members:
        makers = {g: g.partition("/groups/users/")[2].split("/")[0] for g in shown}
        found = client.query(
            "SELECT group_id, member_key FROM group_members WHERE group_id IN %(groups)s AND member_key IN %(members)s "
            "GROUP BY group_id, member_key HAVING argMax(deleted, (updated_at, deleted)) = 0",
            {"groups": shown, "members": members},
        ).result_rows
        for group, member in found:
            out[group]["matching"] += member != makers[group]
    return out


# ---------------------------------------------------------------------------
# Group Join Requests
# ---------------------------------------------------------------------------


def create_join_request(group_id: str, requester_key: str, status: str = "pending", role: str = "") -> dict:
    """Create a join request."""
    now = _now()
    # Explicit column list (robust to table column order) + a zero-datetime
    # sentinel for resolved_at (the column is non-Nullable; "not resolved yet").
    client.insert(
        "group_join_requests",
        [[group_id, requester_key, status, role, now, datetime(1970, 1, 1), now, 0]],
        column_names=[
            "group_id",
            "requester_key",
            "status",
            "role",
            "requested_at",
            "resolved_at",
            "updated_at",
            "deleted",
        ],
    )
    return {
        "group_id": group_id,
        "requester_key": requester_key,
        "status": status,
        "role": role,
        "requested_at": _iso_utc(now),
    }


def resolve_join_request(group_id: str, requester_key: str, status: str):
    """Update a join request status (approved/denied).

    now64(6) (microsecond) — not now() (second) — so the resolved row's
    updated_at is never earlier than the pending row it supersedes; the reader
    dedups by updated_at, so a second-precision timestamp can lose the tie.
    """
    client.command(
        "INSERT INTO group_join_requests (group_id, requester_key, status, role, requested_at, resolved_at, updated_at, deleted) "
        "SELECT group_id, requester_key, %(status)s, role, requested_at, now64(6), now64(6), 0 "
        "FROM group_join_requests WHERE group_id = %(group_id)s AND requester_key = %(requester_key)s AND deleted = 0",
        {"group_id": group_id, "requester_key": requester_key, "status": status},
    )


def get_pending_requests(group_id: str) -> list[dict]:
    """Get pending join requests for a group.

    Dedup first (latest request per requester wins) then filter to
    pending/invited — a resolved request (approved/denied is a new row) must
    not leave its old pending row showing.
    """
    result = client.query(
        "SELECT requester_key, status, role, requested_at "
        "FROM (SELECT requester_key, status, role, requested_at, deleted, "
        "row_number() OVER (PARTITION BY requester_key ORDER BY updated_at DESC, deleted DESC) as rn "
        "FROM group_join_requests WHERE group_id = %(group_id)s) "
        "WHERE rn = 1 AND status IN ('pending', 'invited') AND deleted = 0",
        {"group_id": group_id},
    )
    return [
        {"requester_key": row[0], "status": row[1], "role": row[2], "requested_at": _iso_utc(row[3])}
        for row in result.result_rows
    ]


def has_pending_or_invited_request(group_id: str, requester_key: str) -> bool:
    """Check if a user has a pending or invited join request for a group.

    Dedup first (latest request wins) then filter — a resolved request must
    not still count as pending.
    """
    result = client.query(
        "SELECT count() FROM (SELECT 1 FROM (SELECT status, deleted, "
        "row_number() OVER (PARTITION BY requester_key ORDER BY updated_at DESC, deleted DESC) as rn "
        "FROM group_join_requests "
        "WHERE group_id = %(group_id)s AND requester_key = %(requester_key)s) "
        "WHERE rn = 1 AND status IN ('pending', 'invited') AND deleted = 0)",
        {"group_id": group_id, "requester_key": requester_key},
    )
    return result.result_rows[0][0] > 0


# ---------------------------------------------------------------------------
# Group Hidden Docs (moderation)
# ---------------------------------------------------------------------------


def hide_doc_from_group(group_id: str, doc_id: str, moderator_key: str):
    """Hide a document from a group's discover. One that review already keeps out
    stays in review: hiding it must not turn into a way to release it."""
    review = get_review(group_id, doc_id)
    if review and review["state"] in HELD_STATES:
        return
    now = _now()
    client.insert(
        "group_hidden_docs",
        [[group_id, doc_id, moderator_key, now, now, 0]],
        column_names=["group_id", "doc_id", "moderator_key", "hidden_at", "updated_at", "deleted"],
    )


def unhide_doc_from_group(group_id: str, doc_id: str) -> bool:
    """Unhide a document from a group's discover. False when review keeps it out,
    which only a review decision can change.

    now64(6) (microsecond) — not now() (second) — so the tombstone's
    updated_at is never earlier than the active hide row it supersedes when
    both land in the same second; the reader's dedup keys off updated_at, so
    a second-precision tombstone would rank earlier and the restore would be
    invisible until a background merge (same house pattern as the unblock
    tombstones).
    """
    review = get_review(group_id, doc_id)
    if review and review["state"] in HELD_STATES:
        return False
    client.command(
        "INSERT INTO group_hidden_docs (group_id, doc_id, moderator_key, hidden_at, updated_at, deleted) "
        "SELECT group_id, doc_id, moderator_key, hidden_at, now64(6), 1 "
        "FROM group_hidden_docs WHERE group_id = %(group_id)s AND doc_id = %(doc_id)s AND deleted = 0",
        {"group_id": group_id, "doc_id": doc_id},
    )
    return True


# ---------------------------------------------------------------------------
# Reviews (D133) — a document's status in one group. Rules: services/reviews.py
# ---------------------------------------------------------------------------

# Kept out by review. 'hidden' is the older board takedown, which Unhide reverses.
HELD_STATES = ("pending", "rejected", "revoked")
_HELD = ", ".join(f"'{s}'" for s in HELD_STATES)
_LATEST_REVIEW = "row_number() OVER (PARTITION BY group_id, doc_id ORDER BY updated_at DESC, deleted DESC) AS rn"


def held_sql(where: str) -> str:
    """(group_id, doc_id) pairs that review currently keeps out."""
    return (
        f"SELECT group_id, doc_id FROM (SELECT group_id, doc_id, state, deleted, {_LATEST_REVIEW} "
        f"FROM group_hidden_docs WHERE {where}) WHERE rn = 1 AND deleted = 0 AND state IN ({_HELD})"
    )


def get_review(group_id: str, doc_id: str) -> dict | None:
    """The current record. ``state`` is '' once a hidden document was unhidden."""
    rows = client.query(
        "SELECT state, author_key, submitted_by, reasons, node, deleted FROM group_hidden_docs "
        "WHERE group_id = %(group_id)s AND doc_id = %(doc_id)s ORDER BY updated_at DESC, deleted DESC LIMIT 1",
        {"group_id": group_id, "doc_id": doc_id},
    ).result_rows
    if not rows:
        return None
    state, author, submitted_by, reasons, node, deleted = rows[0]
    return {
        "state": "" if deleted and state != "approved" else state,
        "author_key": author,
        "submitted_by": submitted_by,
        "reasons": reasons,
        "node": bool(node),
    }


def save_review(
    group_id: str,
    doc_id: str,
    state: str,
    *,
    author_key: str,
    submitted_by: str,
    reasons: list[str],
    node: bool,
    reviewer: str = "",
    note: str = "",
) -> None:
    """Append a status that outranks every earlier one. Approved rows count as
    removed, because reads leave out whatever is still listed."""
    client.command(
        "INSERT INTO group_hidden_docs (group_id, doc_id, moderator_key, hidden_at, updated_at, deleted, state, "
        "author_key, submitted_by, reasons, note, node) SELECT %(group_id)s, %(doc_id)s, %(reviewer)s, "
        + ("now64(3)" if state == "pending" else "if(count() = 0, now64(3), argMax(hidden_at, updated_at))")
        + ", greatest(now64(3), max(updated_at) + INTERVAL 1 MILLISECOND), %(deleted)s, %(state)s, %(author_key)s, "
        "%(submitted_by)s, %(reasons)s, %(note)s, %(node)s "
        "FROM group_hidden_docs WHERE group_id = %(group_id)s AND doc_id = %(doc_id)s",
        {
            "group_id": group_id,
            "doc_id": doc_id,
            "reviewer": reviewer,
            "deleted": int(state == "approved"),
            "state": state,
            "author_key": author_key,
            "submitted_by": submitted_by,
            "reasons": list(reasons),
            "note": note,
            "node": int(node),
        },
    )


def held_groups(doc_id: str) -> set[str]:
    """Groups where review currently keeps this document out."""
    rows = client.query(held_sql("doc_id = %(doc_id)s"), {"doc_id": doc_id}).result_rows
    return {row[0] for row in rows}


def list_reviews(
    status: str | None,
    *,
    group_id: str | None = None,
    author: str | None = None,
    services: list[str] | None = None,
    limit: int = 50,
    offset: int = 0,
) -> list[dict]:
    """Current records with their current documents, oldest submission first for
    pending ones. A board takedown is listed as revoked."""
    where, params = [], {"limit": int(limit), "offset": int(offset)}
    if group_id is not None:
        where.append("group_id = %(group_id)s")
        params["group_id"] = group_id
    if author is not None:
        where.append(
            "(submitted_by = %(author)s OR doc_id IN (SELECT doc_id FROM documents WHERE author_key = %(author)s))"
        )
        params["author"] = author
    only = ""
    if services is not None:
        if not services:
            return []
        only = "AND d.collection_name IN %(services)s "
        params["services"] = services
    current = {
        None: "(deleted = 0 OR state = 'approved')",
        "approved": "deleted = 1 AND state = 'approved'",
        "revoked": "deleted = 0 AND state IN ('revoked', 'hidden')",
    }.get(status, "deleted = 0 AND state = %(status)s")
    params["status"] = status or ""
    records = (
        "SELECT group_id, doc_id, moderator_key, hidden_at, updated_at, state, author_key, submitted_by, reasons, note, node "
        f"FROM (SELECT *, {_LATEST_REVIEW} FROM group_hidden_docs WHERE {' AND '.join(where) or '1 = 1'}) "
        f"WHERE rn = 1 AND {current}"
    )
    rows = client.query(
        "SELECT r.group_id, r.doc_id, r.moderator_key, r.hidden_at, r.updated_at, r.state, r.submitted_by, r.reasons, "
        "r.note, r.node, d.author_key, d.posted_by, d.collection_name, d.body, d.tags, d.ref_value, d.updated_at "
        f"FROM ({records}) r JOIN (SELECT * FROM (SELECT doc_id, author_key, posted_by, collection_name, body, tags, "
        "ref_value, updated_at, deleted, row_number() OVER (PARTITION BY doc_id, author_key "
        f"ORDER BY updated_at DESC, deleted DESC) AS rn FROM documents WHERE doc_id IN (SELECT doc_id FROM ({records}))) "
        "WHERE rn = 1 AND deleted = 0) d ON d.doc_id = r.doc_id "
        # A document taken out of the group is no longer waiting for it.
        "WHERE (r.author_key = '' OR d.author_key = r.author_key) "
        "AND (r.doc_id, r.group_id) IN (SELECT doc_id, group_id FROM (SELECT doc_id, group_id, deleted, "
        "row_number() OVER (PARTITION BY doc_id, group_id ORDER BY updated_at DESC, deleted DESC) AS rn FROM doc_groups "
        f"WHERE doc_id IN (SELECT doc_id FROM ({records}))) WHERE rn = 1 AND deleted = 0) {only}"
        f"ORDER BY r.hidden_at {'ASC' if status == 'pending' else 'DESC'}, r.doc_id, r.group_id "
        "LIMIT %(limit)s OFFSET %(offset)s",
        params,
    ).result_rows
    return [
        {
            "group_id": row[0],
            "doc_id": row[1],
            "status": "revoked" if row[5] == "hidden" else row[5],
            "submitted_at": _iso_utc(row[3]),
            "reviewed_at": None if row[5] == "pending" else _iso_utc(row[4]),
            "reviewed_by": "" if row[5] == "pending" else row[2],
            "submitted_by": row[6] or row[11] or row[10],
            "reasons": list(row[7]),
            "note": row[8],
            "node": bool(row[9]),
            "author_key": row[10],
            "posted_by": row[11],
            "service": row[12],
            "body": _parse_json(row[13]),
            "tags": list(row[14]),
            "ref_value": row[15],
            "version": _iso_utc(row[16]),
        }
        for row in rows
    ]


def hold_unreviewed(group_id: str, services: list[str], since: int, trusted: list[str]) -> None:
    """Send a group's documents written since then (microseconds) to review, unless a
    review came after the last edit. Used just before a private group becomes public."""
    if not services:
        return
    client.command(
        "INSERT INTO group_hidden_docs (group_id, doc_id, moderator_key, hidden_at, updated_at, deleted, state, "
        "author_key, submitted_by, reasons, note, node) SELECT %(group_id)s, d.doc_id, '', now64(3), "
        "greatest(now64(3), r.at + INTERVAL 1 MILLISECOND), 0, 'pending', d.author_key, d.human, [], '', 1 "
        "FROM (SELECT doc_id, author_key, updated_at, if(posted_by = '', author_key, posted_by) AS human FROM ("
        "SELECT doc_id, author_key, posted_by, updated_at, deleted, row_number() OVER (PARTITION BY doc_id, author_key "
        "ORDER BY updated_at DESC, deleted DESC) AS rn FROM documents WHERE collection_name IN %(services)s "
        "AND doc_id IN (SELECT doc_id FROM (SELECT doc_id, deleted, row_number() OVER (PARTITION BY doc_id "
        "ORDER BY updated_at DESC, deleted DESC) AS rn FROM doc_groups WHERE group_id = %(group_id)s) "
        "WHERE rn = 1 AND deleted = 0)) WHERE rn = 1 AND deleted = 0) d "
        "LEFT JOIN (SELECT doc_id, max(updated_at) AS at FROM group_hidden_docs WHERE group_id = %(group_id)s "
        "GROUP BY doc_id) r ON r.doc_id = d.doc_id "
        "WHERE d.updated_at >= fromUnixTimestamp64Micro(%(since)s) AND d.updated_at > r.at "
        "AND d.human NOT IN %(trusted)s",
        {"group_id": group_id, "services": services, "since": int(since), "trusted": trusted or [""]},
    )


def get_hidden_docs(group_id: str, service: str | None = None) -> list[dict]:
    """List documents hidden from a group (the moderation takedown list).

    Joins the documents table to surface author + body + service for the
    admin's restore list. Dedup first (latest row per doc, tombstones included)
    then filter deleted=0 — a restored doc's stale hidden row must not linger.
    When ``service`` is provided, only hidden docs belonging to that service
    are returned (D60 generic filter).
    """
    params: dict = {"group_id": group_id}
    service_clause = ""
    if service:
        service_clause = "AND d.collection_name = %(service)s "
        params["service"] = service
    result = client.query(
        "SELECT hd.doc_id, hd.moderator_key, hd.hidden_at, d.author_key, d.body, d.collection_name "
        "FROM (SELECT doc_id, moderator_key, hidden_at, deleted, "
        "row_number() OVER (PARTITION BY doc_id ORDER BY updated_at DESC, deleted DESC) as rn "
        "FROM group_hidden_docs WHERE group_id = %(group_id)s) hd "
        "LEFT JOIN (SELECT doc_id, author_key, body, collection_name FROM (SELECT doc_id, author_key, body, collection_name, deleted, "
        "row_number() OVER (PARTITION BY doc_id ORDER BY updated_at DESC) as rn "
        "FROM documents) WHERE rn = 1 AND deleted = 0) d ON d.doc_id = hd.doc_id "
        f"WHERE hd.rn = 1 AND hd.deleted = 0 {service_clause}"
        "ORDER BY hd.hidden_at DESC",
        params,
    )
    return [
        {
            "doc_id": row[0],
            "moderator_key": row[1],
            "hidden_at": _iso_utc(row[2]),
            "author_key": row[3] or "",
            "body": _parse_json(row[4]) if row[4] else {},
            "service": row[5] if len(row) > 5 and row[5] else "",
        }
        for row in result.result_rows
    ]


# ---------------------------------------------------------------------------
# Node-level ban (D59a) — banned_users table
# ---------------------------------------------------------------------------


def ban_user(username: str, banned_by: str) -> None:
    """Ban a username (their content is filtered out of every read path).

    ReplacingMergeTree: a new active row supersedes any prior tombstone.
    ``now64(6)`` (microsecond) so the ban's ``updated_at`` is never earlier
    than a same-second unban it supersedes (same house pattern as
    ``unhide_doc_from_group``).
    """
    now = _now()
    client.insert(
        "banned_users",
        [[username, banned_by, now, now, 0]],
    )


def unban_user(username: str) -> None:
    """Unban a username (their content returns to every read path).

    Tombstone: append a ``deleted=1`` row with a microsecond-precision
    ``updated_at`` so the ReplacingMergeTree dedup ranks it above the active
    ban row even when both land in the same second.
    """
    client.command(
        "INSERT INTO banned_users (username, banned_by, banned_at, updated_at, deleted) "
        "SELECT username, banned_by, banned_at, now64(6), 1 "
        "FROM banned_users WHERE username = %(username)s AND deleted = 0",
        {"username": username},
    )


def get_banned_users() -> list[str]:
    """The active (non-tombstoned) banned usernames. Dedup first (latest row
    per username, tombstones included), then filter deleted=0 — same pattern
    as every other ReplacingMergeTree read in this file."""
    result = client.query(
        "SELECT username FROM (SELECT username, deleted, "
        "row_number() OVER (PARTITION BY username ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM banned_users) WHERE rn = 1 AND deleted = 0"
    )
    return [row[0] for row in result.result_rows]


def get_banned_users_list() -> list[dict]:
    """The active banned users with metadata (for the admin UI)."""
    result = client.query(
        "SELECT username, banned_by, banned_at FROM (SELECT username, banned_by, banned_at, deleted, "
        "row_number() OVER (PARTITION BY username ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM banned_users) WHERE rn = 1 AND deleted = 0 ORDER BY banned_at DESC"
    )
    return [
        {
            "username": row[0],
            "banned_by": row[1],
            "banned_at": _iso_utc(row[2]),
        }
        for row in result.result_rows
    ]


# ---------------------------------------------------------------------------
# Content moderation (D59) — the review queue
# ---------------------------------------------------------------------------


def get_user_discover_posts(username: str) -> list[str]:
    """The doc_ids of ``username``'s docs attached to the discover group (the
    retroactive user-hide sweep, D59a). Service-agnostic — a hide is "take this
    user off the board", so EVERY doc they have on the board is swept, whatever
    service it lives in (the node stays generic, D60 — no ``posts`` hardcode).
    Dedup-then-filter (the tombstone read invariant); only live, not-deleted
    docs. ``username`` is the author_key (v3 same-node: the bare username).
    """
    result = client.query(
        "SELECT p.doc_id FROM (SELECT doc_id, author_key, deleted FROM (SELECT doc_id, author_key, deleted, "
        "row_number() OVER (PARTITION BY doc_id, author_key ORDER BY updated_at DESC) AS rn "
        "FROM documents) WHERE rn = 1 AND deleted = 0) p "
        "JOIN (SELECT doc_id, group_id FROM doc_groups WHERE deleted = 0 "
        "QUALIFY row_number() OVER (PARTITION BY doc_id, group_id ORDER BY updated_at DESC) = 1) pg "
        "ON p.doc_id = pg.doc_id WHERE p.author_key = %(author)s AND pg.group_id = %(group)s",
        {"author": username, "group": DISCOVER_GROUP_ID},
    )
    return [row[0] for row in result.result_rows]


def insert_moderation_flag(username: str, doc_id: str, matched_words: list[str], service: str = "") -> None:
    """Append a moderation flag (the review queue). Append-only — every flag is
    kept as an audit row; the queue is a GROUP BY view over them."""
    client.insert(
        "moderation_flags",
        [[username, doc_id, list(matched_words), service or "", _now()]],
        column_names=["username", "doc_id", "matched_words", "service", "created_at"],
    )


def get_moderation_flags(service: str | None = None) -> list[dict]:
    """The review queue: one row per flagged user — the flag count, the latest
    flag time, a sample of the matched words, and the flagged doc_ids. Newest
    first. When ``service`` is provided, only flags recorded for that service
    are included.

    ``arrayFlatten(groupArray(matched_words))`` collects EVERY matched word
    across a user's flags into a single array on a single row (one row per
    user). The earlier ``arrayJoin(groupArray(...))`` split a multi-flag user
    into one row PER flag (duplicating the user in the queue) — the flatten
    keeps the GROUP BY's one-row-per-user guarantee."""
    params: dict = {}
    where_clause = ""
    if service:
        where_clause = "WHERE service = %(service)s "
        params["service"] = service
    sql = (
        "SELECT username, count(*) AS flag_count, max(created_at) AS last_flagged, "
        "arrayFlatten(groupArray(matched_words)) AS all_words, "
        "groupUniqArray(doc_id) AS doc_ids "
        f"FROM moderation_flags {where_clause}GROUP BY username ORDER BY last_flagged DESC"
    )
    result = client.query(sql, params) if params else client.query(sql)
    flags = []
    for row in result.result_rows:
        # all_words is the flattened array of every matched word for the user;
        # surface a deduped sample (the queue UI shows a snippet, not a dump).
        words = list(dict.fromkeys(w for w in row[3] if w))
        doc_ids = list(dict.fromkeys(d for d in (row[4] if len(row) > 4 and row[4] else []) if d))
        flags.append(
            {
                "username": row[0],
                "flag_count": int(row[1]),
                "last_flagged": str(row[2]),
                "matched_words": words[:10],
                "doc_ids": doc_ids[:20],
            }
        )
    return flags


# ---------------------------------------------------------------------------
# App Contracts (per-app with per-service permissions)
# ---------------------------------------------------------------------------


def add_app_contract(user_key: str, allowed_origin: str, permissions: dict) -> dict:
    """Add a browser-origin app contract (one row per app, permissions is JSON).
    Upserts if exists. client_id = '' (the browser-origin key; the OAuth
    delegation key is grant_delegated_contract, D92)."""
    permissions = canonical_map(permissions)
    now = _now()
    client.insert(
        "app_contracts",
        [[user_key, allowed_origin, json.dumps(permissions), now, now, 0, ""]],
    )
    return {
        "user_key": user_key,
        "allowed_origin": allowed_origin,
        "permissions": permissions,
        "created_at": _iso_utc(now),
    }


def get_app_contracts(user_key: str) -> list[dict]:
    """Get active app contracts for a user (browser-origin + delegated OAuth).

    Dedup is by the effective key: ``client_id`` for a delegated contract
    (allowed_origin = ''), else ``allowed_origin``. Partitioning on
    allowed_origin alone would collapse every delegated contract (they all
    have allowed_origin = '') into one row.
    """
    result = client.query(
        "SELECT allowed_origin, client_id, permissions FROM (SELECT allowed_origin, client_id, permissions, deleted, "
        "row_number() OVER (PARTITION BY multiIf(client_id != '', client_id, allowed_origin) ORDER BY updated_at DESC) as rn "
        "FROM app_contracts WHERE user_key = %(user_key)s) WHERE rn = 1 AND deleted = 0",
        {"user_key": user_key},
    )
    return [
        {
            "allowed_origin": row[0],
            "client_id": row[1],
            "permissions": json.loads(row[2]) if row[2] else {},
        }
        for row in result.result_rows
    ]


def is_origin_allowed(user_key: str, allowed_origin: str) -> bool:
    """Check if an origin has an active contract for a user."""
    result = client.query(
        "SELECT count() FROM (SELECT deleted FROM app_contracts "
        "WHERE user_key = %(user_key)s AND allowed_origin = %(allowed_origin)s "
        "ORDER BY updated_at DESC LIMIT 1) WHERE deleted = 0",
        {"user_key": user_key, "allowed_origin": allowed_origin},
    )
    return result.result_rows[0][0] > 0


def get_app_permissions(user_key: str, allowed_origin: str, client_id: str | None = None) -> dict:
    """Get the permissions dict for a user's app contract. Returns {} if none.

    Keyed on ``client_id`` when provided (a delegated OAuth contract, D92),
    else on ``allowed_origin`` (a browser-origin contract). The two are
    mutually exclusive in a row, so the WHERE picks the right key.
    """
    if client_id:
        where = "user_key = %(user_key)s AND client_id = %(client_id)s"
        params = {"user_key": user_key, "client_id": client_id}
    else:
        where = "user_key = %(user_key)s AND allowed_origin = %(allowed_origin)s"
        params = {"user_key": user_key, "allowed_origin": allowed_origin}
    result = client.query(
        f"SELECT permissions FROM (SELECT permissions, deleted FROM app_contracts "
        f"WHERE {where} ORDER BY updated_at DESC LIMIT 1) WHERE deleted = 0",
        params,
    )
    rows = result.result_rows
    if not rows:
        return {}
    return json.loads(rows[0][0]) if rows[0][0] else {}


def has_permission(
    user_key: str, allowed_origin: str, service_name: str, operation: str, client_id: str | None = None
) -> bool:
    """Check if an app (by origin or by OAuth client_id) has permission for a
    specific service+operation. Default-deny: no contract → False."""
    try:
        service_name = canonical_service(service_name)
    except ValueError:
        return False
    perms = get_app_permissions(user_key, allowed_origin, client_id=client_id)
    if not perms:
        return False
    service_perms = perms.get(service_name, [])
    return operation in service_perms


def grant_delegated_contract(user_key: str, client_id: str, permissions: dict) -> dict:
    """Grant a delegated (OAuth) app contract (D92). One row per (user,
    client_id). The table merges rows on (user_key, allowed_origin), so the
    origin column holds the client too; left blank, a second app would erase
    the first. It is not a URL, so no browser origin can match it."""
    permissions = canonical_map(permissions)
    now = _now()
    client.insert(
        "app_contracts",
        [[user_key, f"client:{client_id}", json.dumps(permissions), now, now, 0, client_id]],
    )
    return {
        "user_key": user_key,
        "client_id": client_id,
        "permissions": permissions,
        "created_at": _iso_utc(now),
    }


def revoke_app_contract(user_key: str, allowed_origin: str, client_id: str | None = None):
    """Tombstone one app contract (one row = one app). By client_id when
    provided (delegated), else by allowed_origin (browser-origin)."""
    if client_id:
        where = "user_key = %(user_key)s AND client_id = %(client_id)s AND deleted = 0"
        params = {"user_key": user_key, "client_id": client_id}
    else:
        where = "user_key = %(user_key)s AND allowed_origin = %(allowed_origin)s AND deleted = 0"
        params = {"user_key": user_key, "allowed_origin": allowed_origin}
    client.command(
        "INSERT INTO app_contracts (user_key, allowed_origin, permissions, created_at, updated_at, deleted, client_id) "
        f"SELECT user_key, allowed_origin, permissions, created_at, now64(6), 1, client_id FROM app_contracts WHERE {where}",
        params,
    )


def revoke_all_app_contracts(user_key: str):
    """Tombstone all app contracts for a user."""
    client.command(
        "INSERT INTO app_contracts (user_key, allowed_origin, permissions, created_at, updated_at, deleted, client_id) "
        "SELECT user_key, allowed_origin, permissions, created_at, now64(6), 1, client_id "
        "FROM app_contracts WHERE user_key = %(user_key)s AND deleted = 0",
        {"user_key": user_key},
    )


def cleanup_stale_app_contracts(user_key: str) -> int:
    """Tombstone app contracts where allowed_origin is not a URL (stale service-name entries).

    Legitimate contracts always have allowed_origin starting with http:// or https://.
    Returns the number of contracts tombstoned.
    """
    result = client.command(
        "INSERT INTO app_contracts (user_key, allowed_origin, permissions, created_at, updated_at, deleted, client_id) "
        "SELECT user_key, allowed_origin, permissions, created_at, now64(6), 1, client_id "
        "FROM app_contracts "
        "WHERE user_key = %(user_key)s AND deleted = 0 AND client_id = '' "
        "AND allowed_origin NOT LIKE 'http://%%' AND allowed_origin NOT LIKE 'https://%%'",
        {"user_key": user_key},
    )
    return result.written_rows if hasattr(result, "written_rows") else 0


# ---------------------------------------------------------------------------
# OAuth 2.0 — client registry (D92)
# ---------------------------------------------------------------------------


def add_oauth_client(client_id: str, client_secret: str, client_name: str, redirect_uris: list[str]) -> dict:
    """Register an OAuth client (one row per app). Upserts if the client_id
    exists — a re-registration refreshes the secret + redirect URIs and
    un-tombstones (a new active row ranks latest, so the client re-enters the
    registry)."""
    now = _now()
    client.insert(
        "oauth_clients",
        [[client_id, client_secret, client_name, redirect_uris, now, now, 0]],
    )
    return {
        "client_id": client_id,
        "client_secret": client_secret,
        "client_name": client_name,
        "redirect_uris": redirect_uris,
        "created_at": _iso_utc(now),
    }


def get_oauth_client(client_id: str) -> dict | None:
    """Get an active OAuth client by id. Returns None if absent or tombstoned."""
    result = client.query(
        "SELECT client_id, client_secret, client_name, redirect_uris, created_at FROM ("
        "SELECT client_id, client_secret, client_name, redirect_uris, created_at, deleted, "
        "row_number() OVER (PARTITION BY client_id ORDER BY updated_at DESC) AS rn "
        "FROM oauth_clients WHERE client_id = %(client_id)s) WHERE rn = 1 AND deleted = 0",
        {"client_id": client_id},
    )
    rows = result.result_rows
    if not rows:
        return None
    row = rows[0]
    return {
        "client_id": row[0],
        "client_secret": row[1],
        "client_name": row[2],
        "redirect_uris": list(row[3]) if row[3] else [],
        "created_at": _iso_utc(row[4]),
    }


def list_oauth_clients() -> list[dict]:
    """List all active OAuth clients (admin view). Never returns the secret."""
    result = client.query(
        "SELECT client_id, client_name, redirect_uris, created_at FROM ("
        "SELECT client_id, client_name, redirect_uris, created_at, deleted, "
        "row_number() OVER (PARTITION BY client_id ORDER BY updated_at DESC) AS rn "
        "FROM oauth_clients) WHERE rn = 1 AND deleted = 0 ORDER BY client_id",
    )
    return [
        {
            "client_id": row[0],
            "client_name": row[1],
            "redirect_uris": list(row[2]) if row[2] else [],
            "created_at": _iso_utc(row[3]),
        }
        for row in result.result_rows
    ]


def revoke_oauth_client(client_id: str) -> None:
    """Tombstone an OAuth client (one row = one app)."""
    client.command(
        "INSERT INTO oauth_clients (client_id, client_secret, client_name, redirect_uris, created_at, updated_at, deleted) "
        "SELECT client_id, client_secret, client_name, redirect_uris, created_at, now64(6), 1 "
        "FROM oauth_clients WHERE client_id = %(client_id)s AND deleted = 0",
        {"client_id": client_id},
    )


# --- Authorization codes (D92, O5) ---


def is_past(moment: datetime) -> bool:
    """Whether a stored time has passed. The driver returns naive UTC."""
    return _now() > (moment if moment.tzinfo else moment.replace(tzinfo=UTC))


def _hash_secret(value: str) -> str:
    """SHA-256 hex of a secret (code / refresh token). Only the hash is stored."""
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def store_oauth_code(
    code: str, client_id: str, username: str, redirect_uri: str, ttl_seconds: int = 60, code_challenge: str = ""
) -> None:
    """Store a fresh authorization code (60s TTL, single-use). Only the hash
    is persisted — the raw code is returned to the client once and discarded."""
    now = _now()
    expires = now + timedelta(seconds=ttl_seconds)
    client.insert(
        "oauth_codes",
        [[_hash_secret(code), client_id, username, redirect_uri, now, expires, now, 0, code_challenge]],
    )


def _pkce_matches(challenge: str, verifier: str | None) -> bool:
    """RFC 7636 S256. A code minted without a challenge must not get a verifier."""
    if not challenge or not verifier:
        return not challenge and not verifier
    digest = hashlib.sha256(verifier.encode("utf-8")).digest()
    return secrets.compare_digest(base64.urlsafe_b64encode(digest).rstrip(b"=").decode(), challenge)


def redeem_oauth_code(code: str, client_id: str, redirect_uri: str, code_verifier: str | None = None) -> str | None:
    """Redeem a single-use authorization code. Returns the bound username, or
    None if the code is unknown, expired, already used, or bound to a
    different client/redirect_uri. A valid redemption tombstones the code."""
    code_hash = _hash_secret(code)
    result = client.query(
        "SELECT username, expires_at, client_id, redirect_uri, code_challenge FROM (SELECT username, expires_at, "
        "client_id, redirect_uri, code_challenge, deleted, "
        "row_number() OVER (PARTITION BY code_hash ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM oauth_codes WHERE code_hash = %(code_hash)s) WHERE rn = 1 AND deleted = 0",
        {"code_hash": code_hash},
    )
    rows = result.result_rows
    if not rows:
        return None
    username, expires_at, bound_client, bound_uri, challenge = rows[0]
    # Bound to the presenting client + redirect_uri (a different client or URI
    # cannot redeem it).
    if bound_client != client_id or bound_uri != redirect_uri:
        return None
    if not _pkce_matches(challenge, code_verifier):
        return None
    # 60s TTL — a code not redeemed in time is dead.
    if is_past(expires_at):
        return None
    # Single-use: tombstone the code so a second redemption fails.
    client.command(
        "INSERT INTO oauth_codes (code_hash, client_id, username, redirect_uri, created_at, expires_at, updated_at, deleted, code_challenge) "
        "SELECT code_hash, client_id, username, redirect_uri, created_at, expires_at, now64(6), 1, code_challenge "
        "FROM oauth_codes WHERE code_hash = %(code_hash)s AND deleted = 0",
        {"code_hash": code_hash},
    )
    return username


# --- Refresh tokens (D92, O6/O7) ---


def store_refresh_token(token: str, client_id: str, username: str, family_id: str, ttl_days: int = 60) -> None:
    """Store a fresh refresh token (60-day TTL). Only the hash is persisted."""
    now = _now()
    expires = now + timedelta(days=ttl_days)
    client.insert(
        "oauth_refresh_tokens",
        [[_hash_secret(token), client_id, username, family_id, now, expires, now, 0]],
    )


def get_refresh_token(token: str) -> dict | None:
    """Look up a refresh token by hash. Returns the row (with family_id) or
    None if unknown. Does NOT check expiry or tombstone state — the caller
    decides (replay detection needs to see a tombstoned row)."""
    token_hash = _hash_secret(token)
    result = client.query(
        "SELECT client_id, username, family_id, expires_at, deleted FROM (SELECT client_id, username, "
        "family_id, expires_at, deleted, row_number() OVER (PARTITION BY token_hash ORDER BY updated_at DESC) AS rn "
        "FROM oauth_refresh_tokens WHERE token_hash = %(token_hash)s) WHERE rn = 1",
        {"token_hash": token_hash},
    )
    rows = result.result_rows
    if not rows:
        return None
    row = rows[0]
    return {
        "client_id": row[0],
        "username": row[1],
        "family_id": row[2],
        "expires_at": row[3],
        "deleted": bool(row[4]),
    }


def rotate_refresh_token(
    old_token: str, new_token: str, client_id: str, username: str, family_id: str, ttl_days: int = 60
) -> None:
    """Rotate: tombstone the old token, store the new one (same family)."""
    old_hash = _hash_secret(old_token)
    client.command(
        "INSERT INTO oauth_refresh_tokens (token_hash, client_id, username, family_id, created_at, expires_at, updated_at, deleted) "
        "SELECT token_hash, client_id, username, family_id, created_at, expires_at, now64(6), 1 "
        "FROM oauth_refresh_tokens WHERE token_hash = %(token_hash)s AND deleted = 0",
        {"token_hash": old_hash},
    )
    store_refresh_token(new_token, client_id, username, family_id, ttl_days)


def invalidate_token_family(family_id: str) -> None:
    """Stolen-token detection: tombstone every token in a rotation family. A
    replayed (tombstoned) refresh token means the family is compromised."""
    client.command(
        "INSERT INTO oauth_refresh_tokens (token_hash, client_id, username, family_id, created_at, expires_at, updated_at, deleted) "
        "SELECT token_hash, client_id, username, family_id, created_at, expires_at, now64(6), 1 "
        "FROM oauth_refresh_tokens WHERE family_id = %(family_id)s AND deleted = 0",
        {"family_id": family_id},
    )


# ---------------------------------------------------------------------------
# Blacklists
# ---------------------------------------------------------------------------


def block_user(user_key: str, blocked_key: str):
    """Block a user (user-wide blacklist)."""
    now = _now()
    client.insert("user_blacklist", [[user_key, blocked_key, now, now, 0]])


def unblock_user(user_key: str, blocked_key: str):
    """Remove a user block (tombstone via INSERT SELECT).

    now64(6) (microsecond) — not now() (second) — so the tombstone's
    updated_at is never earlier than the active row it supersedes when both
    land in the same second; the reader's row_number() keys off updated_at.
    """
    client.command(
        "INSERT INTO user_blacklist (user_key, blocked_key, created_at, updated_at, deleted) "
        "SELECT user_key, blocked_key, created_at, now64(6), 1 "
        "FROM user_blacklist WHERE user_key = %(user_key)s AND blocked_key = %(blocked_key)s AND deleted = 0",
        {"user_key": user_key, "blocked_key": blocked_key},
    )


def is_user_blocked(user_key: str, blocked_key: str) -> bool:
    """Check if a user has blocked another user."""
    result = client.query(
        "SELECT count() FROM (SELECT 1 FROM user_blacklist WHERE user_key = %(user_key)s AND blocked_key = %(blocked_key)s AND deleted = 0 "
        "ORDER BY updated_at DESC LIMIT 1)",
        {"user_key": user_key, "blocked_key": blocked_key},
    )
    return result.result_rows[0][0] > 0


def block_user_in_group(user_key: str, group_id: str, blocked_key: str):
    """Block a user from seeing content in a specific group."""
    now = _now()
    client.insert("group_blacklist", [[user_key, group_id, blocked_key, now, now, 0]])


def unblock_user_in_group(user_key: str, group_id: str, blocked_key: str):
    """Remove a per-group block (tombstone via INSERT SELECT).

    now64(6) (microsecond) — not now() (second) — so the tombstone's
    updated_at is never earlier than the active row it supersedes when both
    land in the same second; the reader's row_number() keys off updated_at.
    """
    client.command(
        "INSERT INTO group_blacklist (user_key, group_id, blocked_key, created_at, updated_at, deleted) "
        "SELECT user_key, group_id, blocked_key, created_at, now64(6), 1 "
        "FROM group_blacklist WHERE user_key = %(user_key)s AND group_id = %(group_id)s AND blocked_key = %(blocked_key)s AND deleted = 0",
        {"user_key": user_key, "group_id": group_id, "blocked_key": blocked_key},
    )


# ---------------------------------------------------------------------------
# User Group Sharing
# ---------------------------------------------------------------------------


def set_user_group_sharing(user_key: str, group_id: str, enabled: bool):
    """Set sharing toggle for a user in a group."""
    now = _now()
    client.insert(
        "user_group_sharing",
        [[user_key, group_id, 1 if enabled else 0, now, now, 0]],
    )


def is_sharing_enabled(user_key: str, group_id: str) -> bool:
    """Check if sharing is enabled for a user in a group. Default: True (opt-out model)."""
    result = client.query(
        "SELECT sharing_enabled FROM user_group_sharing "
        "WHERE user_key = %(user_key)s AND group_id = %(group_id)s AND deleted = 0 "
        "ORDER BY updated_at DESC LIMIT 1",
        {"user_key": user_key, "group_id": group_id},
    )
    if not result.result_rows:
        return True  # Default on (opt-out model)
    return result.result_rows[0][0] == 1


# ---------------------------------------------------------------------------
# Cross-group document reads (the core v3 query)
# ---------------------------------------------------------------------------


def _power_mean_score(age_ms: float, likes: int, comments: int, sort: dict) -> float:
    """Compute the power-mean score for one post (the feed knobs, server-side).

    Mirrors marketing-ui/src/lib/powerMean.ts exactly so client and server
    score identically: the normalizers are set-independent saturating curves
    (recency = exp decay, likes/comments = log1p then saturate), a dead
    weighted signal is floored to the signal floor (0.05 — at the old 1e-12
    epsilon the geometric mean made one dead signal a near-veto, ln(1e-12) ≈
    27.6 log points, that no recency weight could outrank) so p <= 0 never
    nukes a post for one dead signal, and the weighted power mean is
    (Σ wᵢ·xᵢ^p / Σ wᵢ)^(1/p) with p = 0 the weighted geometric mean.
    Recency-only (the "Newest" preset) short-circuits to pure reverse-chron.
    The app's recency detents run 0..8 (steeper than the likes/comments 0..1
    scale) so a cranked Recency outweighs a little engagement; the node just
    consumes the weights it is sent (no range gate — D60: the app owns the
    tuning).
    """
    wr = float(sort.get("recency", 0.0))
    wl = float(sort.get("likes", 0.0))
    wc = float(sort.get("comments", 0.0))
    half_life = float(sort.get("half_life_ms", 0.0))
    p = float(sort.get("character", -1.0))

    # Recency-only shortcut: the "Newest" preset guarantees this regardless of
    # engagement — return negative age so newer posts score higher.
    if wr > 0 and wl <= 0 and wc <= 0:
        return -age_ms

    # Normalizers (set-independent, saturating).
    r = 1.0 if half_life <= 0 else math.exp(-age_ms / half_life)
    likes_n = math.log1p(likes) / (1 + math.log1p(likes))
    c = (0.5 * math.log1p(comments)) / (1 + 0.5 * math.log1p(comments))

    # Signal floor so p <= 0 never nukes a post for one dead signal (parity
    # with the client's SIGNAL_FLOOR).
    SIGNAL_FLOOR = 0.05
    r = max(SIGNAL_FLOOR, min(1.0, r))
    likes_n = max(SIGNAL_FLOOR, min(1.0, likes_n))
    c = max(SIGNAL_FLOOR, min(1.0, c))

    # Weighted power mean. Zero-weighted signals are excluded from both the
    # numerator and the denominator.
    signals = (r, likes_n, c)
    weights = (wr, wl, wc)
    total_weight = 0.0
    total = 0.0
    for i in range(3):
        if weights[i] <= 0:
            continue
        total_weight += weights[i]
        if abs(p) < 1e-9:
            total += weights[i] * math.log(signals[i])
        else:
            total += weights[i] * (signals[i] ** p)

    if total_weight <= 0:
        return 0.0
    if abs(p) < 1e-9:
        return math.exp(total / total_weight)
    return (total / total_weight) ** (1.0 / p)


def _power_mean_score_sql(
    created_ms: str, reactions: str, comments: str, sort: dict, now_expr: str = "now64(3)"
) -> str:
    """SQL expression for the power-mean score (the v1 scale-up).

    Mirrors `_power_mean_score` (and marketing-ui/src/lib/powerMean.ts) exactly
    so the node ranks identically to the client: the same saturating
    normalizers (recency = exp decay, likes/comments = log1p then saturate),
    the same signal floor (0.05 — a dead weighted signal is a small cost, not
    a veto), p = 0 the weighted geometric mean, and the recency-only
    reverse-chron shortcut. `created_ms` / `reactions` /
    `comments` are SQL expressions for the post's created_at (a DateTime64
    column), its reaction count, and its comment count. `now_expr` defaults to
    the query time; a fixed value makes the age deterministic (tests).
    """
    wr = float(sort.get("recency", 0.0))
    wl = float(sort.get("likes", 0.0))
    wc = float(sort.get("comments", 0.0))
    p = float(sort.get("character", -1.0))

    age = f"greatest(0, toUnixTimestamp64Milli({now_expr}) - toUnixTimestamp64Milli({created_ms}))"

    # Recency-only shortcut: the "Newest" preset → pure reverse-chron.
    if wr > 0 and wl <= 0 and wc <= 0:
        return f"-({age})"
    # No weighted signal at all → score 0 (the caller falls back to chronological).
    if wr <= 0 and wl <= 0 and wc <= 0:
        return "0"

    eps = 0.05
    r = f"least(1, greatest({eps}, if(%(hl)s <= 0, 1, exp(-({age}) / %(hl)s))))"
    likes_n = f"least(1, greatest({eps}, ln(1 + ({reactions})) / (1 + ln(1 + ({reactions})))))"
    c = f"least(1, greatest({eps}, 0.5 * ln(1 + ({comments})) / (1 + 0.5 * ln(1 + ({comments})))))"

    tw = "(if(%(wr)s > 0, %(wr)s, 0) + if(%(wl)s > 0, %(wl)s, 0) + if(%(wc)s > 0, %(wc)s, 0))"
    if abs(p) < 1e-9:
        num = (
            f"(if(%(wr)s > 0, %(wr)s * ln({r}), 0) "
            f"+ if(%(wl)s > 0, %(wl)s * ln({likes_n}), 0) "
            f"+ if(%(wc)s > 0, %(wc)s * ln({c}), 0))"
        )
        return f"exp({num} / {tw})"
    num = (
        f"(if(%(wr)s > 0, %(wr)s * pow({r}, %(p)s), 0) "
        f"+ if(%(wl)s > 0, %(wl)s * pow({likes_n}, %(p)s), 0) "
        f"+ if(%(wc)s > 0, %(wc)s * pow({c}, %(p)s), 0))"
    )
    return f"pow({num} / {tw}, 1 / %(p)s)"


def _board_base_sql(
    group_ids: list[str],
    require_membership: bool = True,
    tags: list[str] | None = None,
) -> str:
    """Board base SQL (shared by the no-sort and ranked read paths).

    documents JOIN doc_groups [JOIN group_members], filtered by tombstones,
    blacklists, sharing, hidden docs, and the node-level ban (D59a). Selects
    (doc_id, author_key, body, tags, created_at, ref_value, ad_mode, ad_target).
    Placeholders: %(coll)s, %(member_key)s, %(g0)s..%(gN)s, %(tag0)s..%(tagN)s.

    ``require_membership`` (D58): when True (the legacy path), the read is
    gated on the reader being a member of each group — the group_members JOIN +
    the ``gm.member_key`` WHERE clause. When False, the caller has ALREADY
    filtered ``group_ids`` to the readable set (the D58 effective-role gate),
    so the membership JOIN is dropped; the blacklist/sharing/hidden filters
    (keyed on ``member_key``) are kept.

    ``tags`` (optional): a server-side tag filter — the doc must carry EVERY
    given tag (``has(p.tags, %(tagN)s)`` ANDed). The idiom the node-ad read
    already uses (``has(tags, 'node_ad')``, below); generalized to N tags. The
    Shorts feed uses it to pull only ``short``-tagged posts (shorts.md) — the
    tag is the cheap, indexable server filter; the render-time 9:16 gate on the
    client stays the backstop that drops fakes.

    The node-level ban (D59a) is a LEFT ANTI JOIN against the ``banned_users``
    table (dedup first, then deleted=0) — same pattern as the other
    ReplacingMergeTree anti-joins. A banned author's docs are filtered out,
    service-agnostic (D60).
    """
    membership_join = (
        "JOIN (SELECT group_id, member_key, role FROM (SELECT group_id, member_key, role, deleted, "
        "row_number() OVER (PARTITION BY group_id, member_key ORDER BY updated_at DESC) as rn "
        "FROM group_members) WHERE rn = 1 AND deleted = 0) gm ON pg.group_id = gm.group_id "
        if require_membership
        else ""
    )
    membership_where = "gm.member_key = %(member_key)s AND " if require_membership else ""
    tag_where = " AND (" + " AND ".join(f"has(p.tags, %(tag{i})s)" for i in range(len(tags))) + ")" if tags else ""
    return (
        "SELECT p.doc_id AS doc_id, p.author_key, p.body, p.tags, p.created_at, p.ref_value, p.ad_mode, p.ad_target, p.posted_by "
        "FROM (SELECT doc_id, author_key, body, tags, created_at, ref_value, ad_mode, ad_target, posted_by, deleted "
        "FROM (SELECT *, row_number() OVER (PARTITION BY doc_id, author_key ORDER BY updated_at DESC) AS rn "
        "FROM documents WHERE collection_name = %(coll)s) "
        "WHERE rn = 1 AND deleted = 0) p "
        "JOIN (SELECT doc_id, group_id FROM doc_groups WHERE deleted = 0 "
        "QUALIFY row_number() OVER (PARTITION BY doc_id, group_id ORDER BY updated_at DESC) = 1) pg "
        "ON p.doc_id = pg.doc_id "
        + membership_join
        + "LEFT ANTI JOIN (SELECT user_key, blocked_key FROM (SELECT user_key, blocked_key, deleted, "
        "row_number() OVER (PARTITION BY user_key, blocked_key ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM user_blacklist) WHERE rn = 1 AND deleted = 0) ub "
        "ON ub.user_key = p.author_key AND ub.blocked_key = %(member_key)s "
        "LEFT ANTI JOIN (SELECT user_key, group_id, blocked_key FROM (SELECT user_key, group_id, blocked_key, deleted, "
        "row_number() OVER (PARTITION BY user_key, group_id, blocked_key ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM group_blacklist) WHERE rn = 1 AND deleted = 0) gb "
        "ON gb.user_key = p.author_key AND gb.group_id = pg.group_id AND gb.blocked_key = %(member_key)s "
        "LEFT ANTI JOIN (SELECT user_key, group_id, sharing_enabled FROM (SELECT user_key, group_id, sharing_enabled, deleted, "
        "row_number() OVER (PARTITION BY user_key, group_id ORDER BY updated_at DESC) AS rn "
        "FROM user_group_sharing) WHERE rn = 1 AND deleted = 0) ugs "
        "ON ugs.user_key = p.author_key AND ugs.group_id = pg.group_id AND ugs.sharing_enabled = 0 "
        "AND p.author_key != %(member_key)s "
        "LEFT ANTI JOIN (SELECT group_id, doc_id FROM (SELECT group_id, doc_id, deleted, "
        "row_number() OVER (PARTITION BY group_id, doc_id ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM group_hidden_docs) WHERE rn = 1 AND deleted = 0) hd "
        "ON hd.doc_id = p.doc_id AND hd.group_id = pg.group_id "
        "LEFT ANTI JOIN (SELECT username FROM (SELECT username, deleted, "
        "row_number() OVER (PARTITION BY username ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM banned_users) WHERE rn = 1 AND deleted = 0) bu "
        "ON bu.username = p.author_key "
        "WHERE "
        + membership_where
        + "pg.group_id IN (%(g0)s"
        + "".join(f", %(g{i})s" for i in range(1, len(group_ids)))
        + ")"
        + tag_where
    )


def _group_docs_query(
    group_ids: list[str],
    member_key: str,
    service: str,
    limit: int | None,
    offset: int,
    require_membership: bool = True,
    tags: list[str] | None = None,
) -> list[dict]:
    """The core v3 discover query (no ranking).

    documents JOIN doc_groups [JOIN group_members], filtered by tombstones,
    blacklists, hidden docs, and the node-level ban (D59a). `limit=None`
    fetches the full membership (no LIMIT clause). `require_membership=False`
    (D58) drops the membership JOIN — the caller pre-filtered `group_ids` to the
    readable set. `tags` filters to docs carrying every given tag (the
    server-side tag filter, shorts.md).
    """
    from app.v3.services import indexes

    if limit is not None and not require_membership and len(tags or []) <= 1 and indexes.ready():
        from app.v3.services.safe_query import quote_sql_string as quote

        index = indexes.TAGGED if tags else indexes.NEWEST
        where = f"tag = {quote(tags[0])}" if tags else "1 = 1"

        def page(extra: str) -> list:
            return client.query(
                f"SELECT doc_id, author_key FROM ({indexes.table_sql(service, index, False, group_ids, member_key)}) "
                f"WHERE {where}{extra} ORDER BY newest_first LIMIT {int(limit)} OFFSET {int(offset)}"
            ).result_rows

        # Merging row versions reads a whole group first, which is slow for a big one. So find
        # a time that is surely late enough, and merge only what is newer.
        cutoff = indexes.cutoff(service, index, group_ids, tags[0] if tags else "", 2 * (limit + offset) + 100)
        picked = page(f" AND newest_first <= {cutoff}") if cutoff is not None else []
        if len(picked) < limit:
            picked = page("")
        return _documents_in_order(service, picked)

    limit_clause = "LIMIT %(limit)s OFFSET %(offset)s" if limit is not None else ""
    params: dict = {
        "member_key": member_key,
        "coll": service,
        "offset": offset,
        **{f"g{i}": gid for i, gid in enumerate(group_ids)},
        **{f"tag{i}": t for i, t in enumerate(tags or [])},
    }
    if limit is not None:
        params["limit"] = limit
    result = client.query(
        _board_base_sql(group_ids, require_membership, tags) + " ORDER BY p.created_at DESC " + limit_clause,
        params,
    )
    return [
        {
            "doc_id": row[0],
            "author_key": row[1],
            "body": _parse_json(row[2]),
            "tags": list(row[3]),
            "created_at": _iso_utc(row[4]),
            "ref_value": row[5],
            "ad_mode": row[6] or "none",
            "ad_target": row[7] or "",
            "posted_by": row[8] or "",
            "service": service,
        }
        for row in result.result_rows
    ]


def _group_docs_ranked_query(
    group_ids: list[str],
    member_key: str,
    service: str,
    sort: dict,
    limit: int,
    offset: int,
    require_membership: bool = True,
    tags: list[str] | None = None,
) -> list[dict]:
    """The v3 discover query with power-mean ranking in SQL (the v1 scale-up).

    The board base (documents JOIN doc_groups JOIN group_members + the
    block/share/hidden anti-joins) is joined to EXACT engagement counts — one
    grouped scan of the reactions and comments collections, no per-row
    subquery, no maintained counter table (feed-lens-integration.md, option B).
    The power-mean score is computed in SQL (mirroring
    `_power_mean_score`), and ORDER BY + LIMIT/OFFSET happen in ClickHouse —
    no full membership fetch into Python, no in-process sort. `tags` filters to
    docs carrying every given tag (the server-side tag filter, shorts.md).
    """
    wr = float(sort.get("recency", 0.0))
    wl = float(sort.get("likes", 0.0))
    wc = float(sort.get("comments", 0.0))

    score = _power_mean_score_sql(
        "b.created_at",
        "coalesce(eng.reaction_count, 0)",
        "coalesce(cmt.comment_count, 0)",
        sort,
    )

    # Degenerate all-zero config: v0 scored every post 0 and the stable sort
    # preserved the board's created_at DESC order — match it (chronological).
    order_by = f"{score} DESC" if (wr > 0 or wl > 0 or wc > 0) else "toUnixTimestamp64Milli(b.created_at) DESC"

    params: dict = {
        "member_key": member_key,
        "coll": service,
        "limit": limit,
        "offset": offset,
        "wr": wr,
        "wl": wl,
        "wc": wc,
        "hl": float(sort.get("half_life_ms", 0.0)),
        "p": float(sort.get("character", -1.0)),
        **{f"g{i}": gid for i, gid in enumerate(group_ids)},
        **{f"tag{i}": t for i, t in enumerate(tags or [])},
    }

    sql = (
        "SELECT b.doc_id, b.author_key, b.body, b.tags, b.created_at, b.ref_value, b.ad_mode, b.ad_target, b.posted_by "
        "FROM (" + _board_base_sql(group_ids, require_membership, tags) + ") b "
        "LEFT JOIN (SELECT ref_value, count() AS reaction_count FROM (SELECT ref_value FROM documents "
        "WHERE deleted = 0 AND collection_name = 'reactions' "
        "QUALIFY row_number() OVER (PARTITION BY doc_id, author_key ORDER BY updated_at DESC) = 1) "
        "WHERE ref_value != '' GROUP BY ref_value) eng ON eng.ref_value = b.doc_id "
        "LEFT JOIN (SELECT ref_value, count() AS comment_count FROM (SELECT ref_value FROM documents "
        "WHERE deleted = 0 AND collection_name = 'comments' "
        "QUALIFY row_number() OVER (PARTITION BY doc_id, author_key ORDER BY updated_at DESC) = 1) "
        "WHERE ref_value != '' GROUP BY ref_value) cmt ON cmt.ref_value = b.doc_id "
        "ORDER BY " + order_by + " "
        "LIMIT %(limit)s OFFSET %(offset)s"
    )
    result = client.query(sql, params)
    return [
        {
            "doc_id": row[0],
            "author_key": row[1],
            "body": _parse_json(row[2]),
            "tags": list(row[3]),
            "created_at": _iso_utc(row[4]),
            "ref_value": row[5],
            "ad_mode": row[6] or "none",
            "ad_target": row[7] or "",
            "posted_by": row[8] or "",
            "service": service,
        }
        for row in result.result_rows
    ]


def read_documents_in_groups(
    group_ids: list[str],
    member_key: str,
    service: str,
    limit: int | None = 50,
    offset: int = 0,
    sort: dict | None = None,
    require_membership: bool = True,
    tags: list[str] | None = None,
) -> list[dict]:
    """Read documents attached to groups the reader can access.

    This is the core v3 discover query: documents JOIN doc_groups [JOIN
    group_members], filtered by tombstones, blacklists, hidden docs, and the
    node-level ban (D59a).

    ``require_membership`` (D58): when True (the legacy path) the read is
    gated on the reader being a member of each group. When False, the caller
    has pre-filtered ``group_ids`` to the readable set (the effective-role
    gate) and the membership JOIN is dropped.

    ``tags`` (optional): a generic server-side tag filter — the doc must carry
    EVERY given tag (``has(tags, …)``, the idiom the node-ad read already uses).
    It is a platform primitive, not a social concept: any service's read can
    filter by its own tags. The Shorts feed is the first consumer (``['short']``);
    the render-time 9:16 gate on the client stays the backstop that drops fakes.

    The node-level ban (D59a) is enforced by a LEFT ANTI JOIN against the
    ``banned_users`` table inside the board base SQL — a banned author's docs
    are filtered out, service-agnostic.

    Blocking/sharing enforcement (KB: security/overview.md "Blocking and
    Sharing", social/cross-app-sharing.md):
    - user_blacklist — the author blocked the reader: the author's content
      is hidden from the reader, everywhere.
    - group_blacklist — the author blocked the reader in THIS group: the
      author's content in this group is hidden from the reader; the reader
      still sees everyone else's content, and the author still sees the
      reader's content (the block is one-directional).
    - user_group_sharing — the author paused sharing in THIS group: same
      shape as a per-group block, but the author's own reads are exempt
      (the author keeps seeing their own posts — "pause sharing without
      leaving").

    All these tables are ReplacingMergeTree: block/unblock/toggle append a
    new version and the old row survives until a background merge. The
    anti-joins therefore dedup first (latest row per key, tombstones
    included) and then filter deleted = 0 — a raw `deleted = 0` join would
    keep matching the stale pre-unblock row and the unblock would not take
    effect until a merge happened (nondeterministic).
    """
    if not group_ids:
        return []

    if sort:
        # Power-mean ranking in SQL (the v1 scale-up): the board base is joined
        # to exact engagement counts, scored in SQL (mirroring the client), and
        # paged in ClickHouse — no full membership fetch into Python
        return _group_docs_ranked_query(group_ids, member_key, service, sort, limit, offset, require_membership, tags)

    return _group_docs_query(group_ids, member_key, service, limit, offset, require_membership, tags)


class QueryExecutionError(Exception):
    """A compiled (structurally safe) query failed in ClickHouse. The
    boundary was already enforced at compile time, so a failure here is the
    caller's SQL — a column the boundary CTE doesn't expose, a bad function
    argument, a type mismatch — not a boundary breach."""


def execute_query(
    compiled_sql: str, settings: dict | None = None, stats: dict | None = None
) -> tuple[list[str], list[tuple]]:
    """Run a compiled (trusted) query and return ``(column_names, rows)``.

    The execution half of the flexible read: the SQL is already compiled by
    the safe-query engine (boundary CTEs injected, everything validated), so
    this just runs it. A ClickHouse error is re-raised as
    ``QueryExecutionError`` (the caller's SQL is the problem); a transport /
    node failure propagates as-is (a 500, not the caller's fault). ``stats``, when
    given, is filled with the rows and bytes the database read.
    """
    if stats is not None:
        # The summary header is only complete once the query has finished.
        settings = {**(settings or {}), "wait_end_of_query": 1}
    try:
        result = client.query(compiled_sql, settings=settings)
    except _ch_exceptions.Error as e:
        raise QueryExecutionError(str(e)) from e
    if stats is not None:
        summary = result.summary or {}
        stats.update(rows_read=int(summary.get("read_rows", 0)), bytes_read=int(summary.get("read_bytes", 0)))
    return list(result.column_names), list(result.result_rows)


def _documents_in_order(service: str, picked: list[tuple[str, str]]) -> list[dict]:
    """Current documents for (doc_id, author_key) rows an index already limited to
    the reader. Repeats stay (one per group); anything deleted since is dropped."""
    from app.v3.services.safe_query import quote_sql_string as quote

    found = {}
    identities = sorted({(author, doc) for doc, author in picked})
    for at in range(0, len(identities), 500):
        pairs = ", ".join(f"({quote(author)}, {quote(doc)})" for author, doc in identities[at : at + 500])
        for row in client.query(
            "SELECT doc_id, author_key, body, ref_value, tags, created_at, updated_at, ad_mode, ad_target, posted_by "
            "FROM (SELECT *, row_number() OVER (PARTITION BY doc_id, author_key ORDER BY updated_at DESC) AS rn "
            f"FROM documents WHERE (author_key, doc_id) IN ({pairs})) "
            f"WHERE rn = 1 AND deleted = 0 AND collection_name = {quote(service)}"
        ).result_rows:
            found[row[1], row[0]] = {
                "doc_id": row[0],
                "author_key": row[1],
                "body": _parse_json(row[2]),
                "ref_value": row[3],
                "tags": list(row[4]),
                "created_at": _iso_utc(row[5]),
                "updated_at": _iso_utc(row[6]),
                "ad_mode": row[7] or "none",
                "ad_target": row[8] or "",
                "posted_by": row[9] or "",
                "service": service,
            }
    return [dict(found[author, doc]) for doc, author in picked if (author, doc) in found]


def read_docs_by_ref(
    service: str,
    ref_values: str | list[str],
    group_ids: list[str],
    member_key: str,
    limit: int = 50,
    cursor: str | None = None,
    order: str = "asc",
) -> list[dict]:
    """Read docs by ref_value, through the safe-query engine (the full
    boundary: group filter + block/sharing/hidden anti-joins). The flexible
    read, phase 1 — the "give me the comments/reactions for these posts"
    shape, routed through ``build_safe_query`` so it carries the same
    visibility rules as the existing read path (a blocked user's comment is
    hidden, a hidden doc is hidden).

    ``ref_values`` is a single doc_id or a list (the engagement-count shape).
    ``group_ids`` is the reader's readable groups for ``service`` (the D58 read
    gate). ``member_key`` is the reader (the anti-join key; ``"anon"`` for a
    token-less read).

    Cursor paging (the comment thread, comments.md): results are ordered by
    ``created_at`` (tie-broken by ``doc_id``) and ``cursor`` is a keyset
    cursor — the ``"<created_at>|<doc_id>"`` of the last row of the previous
    page. The server returns the next page after the cursor (``created_at > c``
    / ``doc_id > d`` for the same ``created_at``, ascending; the reverse for
    descending). ``cursor=None`` is the first page. A composite keyset is what
    makes paging exact when many rows share a ``created_at`` (a bare
    ``created_at > c`` would skip them).
    """
    from app.v3.services.safe_query import build_safe_query, quote_sql_string

    refs = [ref_values] if isinstance(ref_values, str) else list(ref_values)
    if not refs:
        return []
    quoted = ", ".join(quote_sql_string(r) for r in refs)
    ref_clause = f"ref_value = {quoted}" if len(refs) == 1 else f"ref_value IN ({quoted})"

    direction = "DESC" if str(order).lower() == "desc" else "ASC"
    cursor_clause = ""
    if cursor:
        cur_created, _, cur_doc = str(cursor).partition("|")
        cur_created_sql = quote_sql_string(cur_created)
        cur_doc_sql = quote_sql_string(cur_doc)
        if direction == "ASC":
            cursor_clause = (
                f" AND (created_at > {cur_created_sql} OR (created_at = {cur_created_sql} AND doc_id > {cur_doc_sql}))"
            )
        else:
            cursor_clause = (
                f" AND (created_at < {cur_created_sql} OR (created_at = {cur_created_sql} AND doc_id < {cur_doc_sql}))"
            )

    order_by = f"ORDER BY created_at {direction}, doc_id {direction} LIMIT {int(limit)}"
    from app.v3.services import indexes

    if indexes.ready():
        picked = client.query(
            build_safe_query(
                f"SELECT doc_id, author_key FROM `{service}`.linked WHERE {ref_clause}{cursor_clause} {order_by}",
                {service: group_ids},
                member_key,
                index_sql={
                    (service, "linked"): indexes.table_sql(service, indexes.LINKED, False, group_ids, member_key)
                },
            )
        ).result_rows
        return _documents_in_order(service, picked)
    query = (
        f"SELECT doc_id, author_key, body, ref_value, tags, created_at, updated_at "
        f"FROM {service} WHERE {ref_clause}{cursor_clause} {order_by}"
    )
    # The engine injects the boundary CTE for `service` (group filter +
    # anti-joins) and validates the query (rejects raw tables / table
    # functions). `service` is a service name, not a raw table — the engine
    # treats it as a CTE to be built.
    compiled = build_safe_query(query, {service: group_ids}, member_key)
    result = client.query(compiled)
    return [
        {
            "doc_id": row[0],
            "author_key": row[1],
            "body": _parse_json(row[2]),
            "ref_value": row[3],
            "tags": list(row[4]),
            "created_at": _iso_utc(row[5]),
            "updated_at": _iso_utc(row[6]),
            "service": service,
        }
        for row in result.result_rows
    ]


def read_ref_counts_by_ref(
    service: str,
    ref_values: str | list[str],
    group_ids: list[str],
    member_key: str,
) -> dict[str, int]:
    """Count docs by ref_value, through the safe-query engine (the full
    boundary: group filter + block/sharing/hidden anti-joins). The
    engagement-count shape: "how many comments/reactions in my readable groups
    reference these posts." Returns ``{ref_value: count}`` — a ref with no docs
    is absent (the caller treats absent as 0).

    This is the server-side version of the feed/trending "read a capped sample,
    count client-side" pattern. The ``GROUP BY ref_value`` runs over the
    boundary CTE (deduped + group-filtered + anti-joined), so the count is
    exact for the caller's readable groups and never undercounts (no cap) —
    and a caller can never count engagement on a post they can't see.
    """
    from app.v3.services.safe_query import build_safe_query, quote_sql_string

    refs = [ref_values] if isinstance(ref_values, str) else list(ref_values)
    if not refs:
        return {}
    quoted = ", ".join(quote_sql_string(r) for r in refs)
    ref_clause = f"ref_value = {quoted}" if len(refs) == 1 else f"ref_value IN ({quoted})"
    from app.v3.services import indexes

    index_sql, source = None, service
    if indexes.ready():
        # Count rows, not the shared total: this read hides blocked authors.
        source = f"`{service}`.linked"
        index_sql = {(service, "linked"): indexes.table_sql(service, indexes.LINKED, False, group_ids, member_key)}
    query = f"SELECT ref_value, count() AS n FROM {source} WHERE {ref_clause} GROUP BY ref_value"
    compiled = build_safe_query(query, {service: group_ids}, member_key, index_sql=index_sql)
    result = client.query(compiled)
    return {row[0]: row[1] for row in result.result_rows}


# ---------------------------------------------------------------------------
# Read by doc_id with group permission check
# ---------------------------------------------------------------------------


def read_document_by_id(doc_id: str, member_key: str, service: str, authenticated: bool = False) -> dict | None:
    """Read a single document by doc_id with group permission check.

    Returns the doc's `ad_mode`/`ad_target` so the caller can serve the pinned
    ad inline (the post detail deep link is a read — same as the feed read).

    The read gate is the D58 principal-class half (the same gate the board
    read's `can_read_group` applies): the reader reads the doc if they're a
    literal member of a group it belongs to, OR the group carries the
    `anyone` grant (always — the public class), OR the `authenticated` grant
    (real users). Without the class rows, anon (reader = "anon") can't read a
    public (discover) post by id — the discover group's public member is the
    `anyone` class (D58 renamed the legacy `anon` row), so a literal
    `member_key = "anon"` join 404s. That is the watch page's post read.

    The user_blacklist anti-join dedups first (latest row per key,
    tombstones included) then filters deleted = 0 — same reason as
    read_documents_in_groups: a raw `deleted = 0` join keeps matching the
    stale pre-unblock row until a background merge.

    The DOCUMENTS read is tombstone-safe the same way (the house dedup the
    board/author reads carry): `documents` is a ReplacingMergeTree, so a
    delete's tombstone row and the live row coexist until a background
    merge. A raw `deleted = 0` filter would keep serving the live row in
    that window (a deleted post lingering on its detail / collection
    items). The latest version per (doc_id, author_key) is ranked with the
    deletion winning timestamp ties, then `deleted = 0` filters the
    tombstoned doc — the single-doc read degrades as soon as the delete
    lands, like the group reads.

    Memberships and attachments are ranked the same way: a removed member, a
    removed ``anyone`` grant or a detached document stops reading at once,
    not whenever ClickHouse merges the old row away.
    """
    # The reader's allowed member_keys: their own membership + the reserved
    # public-class rows (anyone — always; authenticated — for real users).
    class_keys = ["anyone"] + (["authenticated"] if authenticated else [])
    keys = [member_key, *class_keys]
    key_ph = ", ".join(f"%(key{i})s" for i in range(len(keys)))
    params: dict = {
        "doc_id": doc_id,
        "coll": service,
        "member_key": member_key,
        **{f"key{i}": k for i, k in enumerate(keys)},
    }
    result = client.query(
        "SELECT p.doc_id, p.author_key, p.body, p.tags, p.created_at, p.ref_value, p.ad_mode, p.ad_target, p.posted_by "
        "FROM ( "
        "SELECT doc_id, author_key, body, tags, created_at, ref_value, ad_mode, ad_target, posted_by, deleted, "
        "row_number() OVER (PARTITION BY doc_id, author_key ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM documents "
        "WHERE doc_id = %(doc_id)s AND collection_name = %(coll)s "
        ") p "
        "LEFT SEMI JOIN ( "
        "SELECT pg.doc_id FROM (SELECT doc_id, group_id, deleted, "
        "row_number() OVER (PARTITION BY doc_id, group_id ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM doc_groups WHERE doc_id = %(doc_id)s) pg "
        "JOIN (SELECT group_id, deleted, "
        "row_number() OVER (PARTITION BY group_id, member_key ORDER BY updated_at DESC, deleted DESC) AS rn "
        f"FROM group_members WHERE member_key IN ({key_ph})) gm ON pg.group_id = gm.group_id "
        "WHERE pg.rn = 1 AND gm.rn = 1 AND pg.deleted = 0 AND gm.deleted = 0 "
        ") membership ON membership.doc_id = p.doc_id "
        "LEFT ANTI JOIN (SELECT user_key, blocked_key FROM (SELECT user_key, blocked_key, deleted, "
        "row_number() OVER (PARTITION BY user_key, blocked_key ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM user_blacklist) WHERE rn = 1 AND deleted = 0) ub "
        "ON ub.user_key = p.author_key AND ub.blocked_key = %(member_key)s "
        "WHERE p.rn = 1 "
        "AND p.deleted = 0",
        params,
    )
    if not result.result_rows:
        return None
    row = result.result_rows[0]
    return {
        "doc_id": row[0],
        "author_key": row[1],
        "body": _parse_json(row[2]),
        "tags": list(row[3]),
        "created_at": _iso_utc(row[4]),
        "ref_value": row[5],
        "ad_mode": row[6] or "none",
        "ad_target": row[7] or "",
        "posted_by": row[8],
        "service": service,
    }


def resolve_pinned_ads(docs: list[dict], reader: str) -> dict[str, dict]:
    """Resolve the pinned ads for a list of docs (the v3 ad preference).

    For each doc with `ad_mode='pinned'` + a non-empty `ad_target`, fetch the
    pinned ad (by doc_id) — but ONLY if the reader is a member of the ad's group
    (I3: the ad rides the reader's access, not just the doc's). A pinned ad the
    reader can't see is simply not returned (the doc comes back with no ad).

    Membership, attachment, and group-hide versions are ranked before removal
    filtering; tombstones win timestamp ties. A newer rejoin, reattachment, or
    unhide restores access. At least one current, readable, unhidden group
    attachment must exist for the creative (a hidden attachment cannot authorize
    delivery, while another readable unhidden attachment still can).

    Service-agnostic (D75): the ad is whatever doc `ad_target` references — the
    node does not vet its `collection_name`. The `ad` tag + the `ad_preference`
    pointer + group membership (I3) are the whole model; "an ad is a post" is a
    web10-social shape (the app's catalog), not a protocol rule. A non-social
    app can pin an ad that is any doc it references.
    Returns a map of ad_target -> the ad dict, for the ads the reader can see.
    """
    targets = sorted({d["ad_target"] for d in docs if d.get("ad_mode") == "pinned" and d.get("ad_target")})
    if not targets:
        return {}
    placeholders = ", ".join(f"%(t{i})s" for i in range(len(targets)))
    params = {**{f"t{i}": t for i, t in enumerate(targets)}, "reader": reader}
    log.info("[ads] pinned membership read: started targets=%d", len(targets))
    result = client.query(
        "SELECT ad.doc_id, ad.author_key, ad.body, ad.tags, ad.posted_by "
        "FROM (SELECT doc_id, author_key, body, tags, deleted, posted_by, "
        "row_number() OVER (PARTITION BY doc_id, author_key ORDER BY updated_at DESC, deleted DESC) AS rn "
        f"FROM documents WHERE doc_id IN ({placeholders})) ad "
        "WHERE ad.rn = 1 AND ad.deleted = 0 "
        "AND ad.doc_id IN (SELECT pg.doc_id FROM (SELECT doc_id, group_id, deleted, "
        "row_number() OVER (PARTITION BY doc_id, group_id ORDER BY updated_at DESC, deleted DESC) AS rn "
        f"FROM doc_groups WHERE doc_id IN ({placeholders})) pg "
        "JOIN (SELECT group_id, deleted, "
        "row_number() OVER (PARTITION BY group_id, member_key ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM group_members WHERE member_key = %(reader)s) gm ON pg.group_id = gm.group_id "
        "WHERE pg.rn = 1 AND gm.rn = 1 AND pg.deleted = 0 AND gm.deleted = 0 "
        "AND (pg.doc_id, pg.group_id) NOT IN (SELECT doc_id, group_id FROM ("
        "SELECT doc_id, group_id, deleted, "
        "row_number() OVER (PARTITION BY doc_id, group_id ORDER BY updated_at DESC, deleted DESC) AS rn "
        f"FROM group_hidden_docs WHERE doc_id IN ({placeholders})) hd "
        "WHERE hd.rn = 1 AND hd.deleted = 0))",
        params,
    )
    log.info("[ads] pinned membership read: completed creatives=%d", len(result.result_rows))
    return {
        row[0]: {
            "doc_id": row[0],
            "author_key": row[1],
            "body": _parse_json(row[2]),
            "tags": list(row[3]),
            "posted_by": row[4],
        }
        for row in result.result_rows
    }


def attach_pinned_ads(docs: list[dict], reader: str) -> list[dict]:
    """Attach each doc's pinned ad inline (the v3 read serves doc + ad).

    For a doc with `ad_mode='pinned'`, sets `doc['ad']` to the pinned ad's body
    (I3-checked via `resolve_pinned_ads`). A doc with `ad_mode='none'` (or a
    pinned ad the reader can't see) gets no `ad` key. The ad's media URLs are
    resolved by the caller's existing `resolve_media_urls_in_docs` pass.
    """
    ads = resolve_pinned_ads(docs, reader)
    for doc in docs:
        if doc.get("ad_mode") == "pinned" and doc.get("ad_target") in ads:
            doc["ad"] = ads[doc["ad_target"]]
    return docs


# ---------------------------------------------------------------------------
# Node ads (D57) — the operator's ad inventory, read-time attachment
# ---------------------------------------------------------------------------


# (index version, loaded at, ads). The list is public and the same for every reader.
_node_ads: tuple[int, float, list[dict]] | None = None
# Bounds how long an ad can outlive a write whose index refresh failed.
_NODE_ADS_TTL_S = 30


def get_active_node_ads() -> list[dict]:
    """Fetch active node ads from the discover group (bounded, D57).

    A node ad is a doc tagged `ad` + `node_ad`, on the discover group, with
    `status = 'active'` in the body. Service-agnostic (D75): the node does not
    vet the ad's `collection_name` — the `node_ad` tag + the discover-group
    attachment are the whole model, so any app's doc can be a node ad. Bounded
    at 20 (the operator can't have 1000 active node ads). Returns [] on any
    error (node ads are an enhancement, not a critical path — the feed works
    without them).

    Discover attachments are ranked before removal filtering, with deletion
    winning timestamp ties. Other live group attachments do not grant inventory.
    Document history is likewise ranked before deletion/tag filtering, so an
    ineligible current version cannot resurrect an older creative.

    The discover group id is the canonical ``DISCOVER_GROUP_ID`` (derived from
    ``settings.PROVIDER``) — the same source that creates the group and that
    every other read uses. (It was previously derived from the editable
    node_config ``provider`` field, which drifts from ``settings.PROVIDER`` on
    deployed nodes → the query matched nothing → node ads never attached.)
    """
    global _node_ads
    try:
        log.info("[ads] node inventory read: started")
        from app.v3.services import indexes

        # Identity keys only narrow the read; every rule below still decides.
        only, version = "", None
        if indexes.ready():
            # Any change to one of these ads is refreshed under a higher version.
            version = client.query(
                f"SELECT max(version) FROM index_entries WHERE idx = '{indexes.TAGGED.id}' "
                "AND group_id = %(discover)s AND k1 = 'node_ad'",
                {"discover": DISCOVER_GROUP_ID},
            ).result_rows[0][0]
            held = _node_ads
            if held and held[0] == version and time.monotonic() - held[1] < _NODE_ADS_TTL_S:
                log.info("[ads] node inventory read: unchanged creatives=%d", len(held[2]))
                return copy.deepcopy(held[2])
            only = (
                " WHERE (author_key, doc_id) IN (SELECT author_key, doc_id FROM index_entries FINAL "
                f"WHERE idx = '{indexes.TAGGED.id}' AND group_id = %(discover)s AND k1 = 'node_ad')"
            )
        result = client.query(
            "SELECT doc_id, author_key, body, tags, posted_by "
            "FROM (SELECT doc_id, author_key, body, tags, deleted, updated_at, posted_by, "
            "row_number() OVER (PARTITION BY doc_id, author_key ORDER BY updated_at DESC, deleted DESC) AS rn "
            f"FROM documents{only}) "
            "WHERE rn = 1 AND deleted = 0 AND has(tags, 'node_ad') "
            "AND doc_id IN (SELECT pg.doc_id FROM (SELECT doc_id, group_id, deleted, "
            "row_number() OVER (PARTITION BY doc_id, group_id ORDER BY updated_at DESC, deleted DESC) AS rn "
            "FROM doc_groups WHERE group_id = %(discover)s"
            + (
                only.replace(
                    " WHERE (author_key, doc_id) IN (SELECT author_key, doc_id", " AND doc_id IN (SELECT doc_id"
                )
            )
            + ") pg WHERE pg.rn = 1 AND pg.deleted = 0) "
            # An ad still waiting for approval, or refused, is not inventory (D133).
            f"AND doc_id NOT IN (SELECT doc_id FROM ({held_sql('group_id = %(discover)s')}) h) "
            "ORDER BY updated_at DESC LIMIT 20",
            {"discover": DISCOVER_GROUP_ID},
        )
        ads = []
        for row in result.result_rows:
            body = _parse_json(row[2])
            if body.get("status") == "active":
                ads.append(
                    {
                        "doc_id": row[0],
                        "author_key": row[1],
                        "body": body,
                        "tags": list(row[3]),
                        "posted_by": row[4],
                    }
                )
        log.info("[ads] node inventory read: completed creatives=%d", len(ads))
        if version is not None:
            _node_ads = (version, time.monotonic(), copy.deepcopy(ads))
        return ads
    except Exception:
        log.warning("[ads] node inventory read: failed")
        return []


def _node_ad_hash(doc_id: str, reader: str) -> int:
    """Deterministic hash of (doc_id, reader) → [0, 100).

    The same user sees the same node ads on refresh; different users see
    different posts with node ads.
    """
    import hashlib

    h = hashlib.sha256(f"{doc_id}:{reader}".encode()).digest()
    return int.from_bytes(h[:4], "big") % 100


def attach_node_ads(docs: list[dict], reader: str) -> list[dict]:
    """Attach node ads to docs at the configured percentage (D57, the third join).

    For each doc, if the deterministic hash of (doc_id, reader) is below the
    configured `node_ad_percentage`, attach a node ad as `doc['node_ad']`
    (round-robin through active node ads). The creator's `ad_mode` column is
    never modified. By default both `doc['ad']` (creator's pinned ad) and
    `doc['node_ad']` (node's ad) can be present on the same post (the D57
    non-steal principle — the creator's monetization is never suppressed).

    `node_ad_overwrite` (ad-improvements.md): when true, a node ad that fires on
    a post that already has a creator's `ad` DROPS the creator's ad (sets
    `doc['ad']` empty) so only the node ad shows. When false (default), both
    attach. Format-agnostic — it doesn't matter if the ads are inline or post
    format; the node ad simply replaces the creator's in the `ad` slot.

    Returns docs unchanged on any error (node ads are an enhancement, not a
    critical path).
    """
    try:
        from app.services import config as cfg

        percentage = cfg.get_config_field("node_ad_percentage", 10)
        if not percentage or percentage <= 0:
            return docs

        overwrite = bool(cfg.get_config_field("node_ad_overwrite", False))

        node_ads = get_active_node_ads()
        if not node_ads:
            return docs

        for i, doc in enumerate(docs):
            if _node_ad_hash(doc.get("doc_id", ""), reader) < percentage:
                if overwrite and doc.get("ad"):
                    # The node ad overwrites the creator's ad on this post.
                    doc["ad"] = None
                doc["node_ad"] = node_ads[i % len(node_ads)]
        return docs
    except Exception:
        return docs


# ---------------------------------------------------------------------------
# Groups: manages
# ---------------------------------------------------------------------------


def get_groups_manages(member_key: str) -> list[dict]:
    """Get groups where the user has management permissions.

    Fetches all groups the user belongs to, then filters in Python by
    checking if the group's roles JSON grants manageRoles to the user's role.
    Deduplicates group_members and group_contracts by latest version.
    """
    memberships = _memberships_table()
    result = client.query(
        "SELECT gc.group_id, gc.join_policy, gc.roles, gc.discoverable, gm.role AS my_role "
        "FROM (SELECT group_id, member_key, role, deleted, "
        "row_number() OVER (PARTITION BY group_id, member_key ORDER BY updated_at DESC, deleted DESC) as rn "
        f"FROM {memberships} WHERE member_key = %(member_key)s) gm "
        "JOIN (SELECT group_id, join_policy, roles, discoverable, deleted, "
        "row_number() OVER (PARTITION BY group_id ORDER BY updated_at DESC, deleted DESC) as rn "
        f"FROM group_contracts WHERE group_id IN (SELECT group_id FROM {memberships} WHERE member_key = %(member_key)s)) gc "
        "ON gm.group_id = gc.group_id "
        "WHERE gm.rn = 1 AND gc.rn = 1 AND gm.deleted = 0 AND gc.deleted = 0 AND gm.member_key = %(member_key)s",
        {"member_key": member_key},
    )
    # Collect group ids for member-count lookup
    group_ids = [row[0] for row in result.result_rows]
    counts = _get_group_member_counts(group_ids)

    out = []
    seen = set()
    for row in result.result_rows:
        group_id, join_policy, roles_json, discoverable, my_role = row
        if group_id in seen:
            continue
        seen.add(group_id)
        # Check if the user's role has manageRoles permission (D58: under the
        # 'group' key in the new shape, or the flat list / '*' wildcard in the
        # legacy shape — normalize + check both).
        roles_list = _parse_json(roles_json) if roles_json else []
        if isinstance(roles_list, list):
            role_def = next((r for r in roles_list if r.get("name") == my_role), {})
        else:
            role_def = roles_list.get(my_role, {})
        role_perms = _normalize_role_perms(role_def)
        if "manageRoles" in role_perms.get("group", []) or "manageRoles" in role_perms.get("*", []):
            out.append(
                {
                    "group_id": group_id,
                    "join_policy": join_policy,
                    "roles": roles_list,
                    "discoverable": bool(discoverable),
                    "my_role": my_role,
                    "member_count": counts.get(group_id, 0),
                }
            )
    return out


# ---------------------------------------------------------------------------
# Group members list (the getMembers call)
# ---------------------------------------------------------------------------


# (get_group_members already exists above — used by getMembers)


# ---------------------------------------------------------------------------
# Block in group
# ---------------------------------------------------------------------------


# (block_user_in_group and unblock_user_in_group already exist above)


# ---------------------------------------------------------------------------
# Provider service contracts
# ---------------------------------------------------------------------------


def add_provider_service_contract(provider_key: str, allowed_origin: str) -> dict:
    """Add a provider-level service contract (node trust)."""
    now = _now()
    client.insert(
        "provider_service_contracts",
        [[provider_key, allowed_origin, now, now, 0]],
    )
    return {
        "provider_key": provider_key,
        "allowed_origin": allowed_origin,
        "created_at": _iso_utc(now),
    }


def get_provider_service_contracts(provider_key: str) -> list[dict]:
    """Get active provider service contracts."""
    result = client.query(
        "SELECT allowed_origin FROM (SELECT allowed_origin, deleted, "
        "row_number() OVER (PARTITION BY allowed_origin ORDER BY updated_at DESC) as rn "
        "FROM provider_service_contracts WHERE provider_key = %(provider_key)s) WHERE rn = 1 AND deleted = 0",
        {"provider_key": provider_key},
    )
    return [{"allowed_origin": row[0]} for row in result.result_rows]


def is_provider_origin_allowed(provider_key: str, allowed_origin: str) -> bool:
    """Check if an origin is allowed at the provider level."""
    result = client.query(
        "SELECT count() FROM (SELECT deleted FROM provider_service_contracts "
        "WHERE provider_key = %(provider_key)s AND allowed_origin = %(allowed_origin)s "
        "ORDER BY updated_at DESC LIMIT 1) WHERE deleted = 0",
        {"provider_key": provider_key, "allowed_origin": allowed_origin},
    )
    return result.result_rows[0][0] > 0


def revoke_provider_service_contract(provider_key: str, allowed_origin: str):
    """Tombstone a provider service contract."""
    client.command(
        "INSERT INTO provider_service_contracts (provider_key, allowed_origin, created_at, updated_at, deleted) "
        "SELECT provider_key, allowed_origin, created_at, now64(6), 1 "
        "FROM provider_service_contracts "
        "WHERE provider_key = %(provider_key)s AND allowed_origin = %(allowed_origin)s AND deleted = 0",
        {"provider_key": provider_key, "allowed_origin": allowed_origin},
    )


# ---------------------------------------------------------------------------
# Media (v3 — inline resolution, no separate list)
# ---------------------------------------------------------------------------


def _hls_settings_for_ref(meta: dict) -> dict | None:
    """The media doc's `transcoding_settings` for a resolved media ref.

    Carries everything except the read-minted `manifest_url` (the endpoint's
    mint pass injects a fresh per-reader sig — a sig minted for one reader
    must never ride the read to another). None when the doc has no HLS
    settings (the common case — images, untranscoded video).
    """
    ts = meta.get("transcoding_settings")
    if not isinstance(ts, dict) or not ts:
        return None
    safe = {k: v for k, v in ts.items() if k != "manifest_url"}
    return safe or None


def resolve_media_urls(doc_body: dict, user_key: str) -> dict:
    """Resolve media references in a document body to presigned URLs.

    Looks for media_refs array in the body, batches all refs into a single
    query across media_metadata and public_media collections, and returns
    the body with read_urls injected. The read_url is a FRESH presigned URL
    minted from the metadata's object_key on every read (document-typing:
    the document never stores a live URL) — a legacy stored `url` is only
    used when no object_key exists.

    Stored original/thumbnail keys must belong to user_key's object namespace;
    metadata row ownership alone cannot authorize a foreign object.

    Dedups to the LATEST version per doc (the house pattern): `documents`
    is a ReplacingMergeTree, so a transcoded media doc has several live
    rows (created → processing → done) until a background merge collapses
    them. Without the dedup, the read served an arbitrary version — a
    stale `processing` row meant the feed missed the `transcoding_settings`
    (and the minted manifest_url) and fell back to the raw MP4.
    """
    media_refs = doc_body.get("media_refs") or []
    if not media_refs:
        return doc_body

    ref_strs = [str(m) for m in media_refs]
    placeholders = ", ".join(f"%(r{i})s" for i in range(len(ref_strs)))
    params = {"author_key": user_key, **{f"r{i}": rs for i, rs in enumerate(ref_strs)}}

    result = client.query(
        f"SELECT doc_id, body, collection_name FROM ("
        f"SELECT doc_id, body, collection_name, "
        f"row_number() OVER (PARTITION BY doc_id, author_key ORDER BY updated_at DESC) AS rn "
        f"FROM documents "
        f"WHERE doc_id IN ({placeholders}) AND author_key = %(author_key)s "
        f"AND collection_name IN ('media_metadata', 'public_media') AND deleted = 0"
        f") WHERE rn = 1",
        params,
    )

    # Build lookup: doc_id -> metadata
    meta_map = {}
    for row in result.result_rows:
        meta_map[row[0]] = _parse_json(row[1])

    # Fresh presigned URLs for every object_key + thumbnail_object_key
    # (offline — no network call).
    prefix = user_key + "/" if isinstance(user_key, str) and user_key else None

    def owned_key(key):
        return isinstance(key, str) and prefix is not None and key.startswith(prefix) and len(key) > len(prefix)

    def resolved_url(key, legacy_url):
        if key is None or (isinstance(key, str) and key == ""):
            return legacy_url
        return presigned.get(key) if owned_key(key) else None

    # Metadata ownership does not authorize arbitrary stored object references.
    object_keys = [m.get("object_key") for m in meta_map.values() if owned_key(m.get("object_key"))]
    thumbnail_keys = [
        m.get("thumbnail_object_key") for m in meta_map.values() if owned_key(m.get("thumbnail_object_key"))
    ]
    presigned = {}
    log.info("[media] metadata signing: accepted keys=%d", len(set(object_keys + thumbnail_keys)))
    if object_keys or thumbnail_keys:
        signing_client = None if settings.MEDIA_DELIVERY_ENABLED else get_s3_signing_client()
        for key in dict.fromkeys(object_keys + thumbnail_keys):
            presigned[key] = get_url(key, signing_client)
        log.info("[media] metadata signing: completed")

    resolved = []
    for mref in media_refs:
        mref_str = str(mref)
        meta = meta_map.get(mref_str, {})
        object_key = meta.get("object_key")
        thumbnail_key = meta.get("thumbnail_object_key")
        resolved.append(
            {
                "doc_id": mref_str,
                "object_key": object_key,
                "mime_type": meta.get("mime_type"),
                "filename": meta.get("filename"),
                "size_bytes": meta.get("size_bytes"),
                "read_url": resolved_url(object_key, meta.get("url")),
                # Dimensions + duration + thumbnail: the metadata doc stores
                # these (the composer measures them on upload), but the read
                # path used to drop them — so the client fell back to a 1:1
                # crop. Carrying them lets the feed render at the media's
                # natural aspect ratio (no crop, no layout shift).
                "width": meta.get("width"),
                "height": meta.get("height"),
                "duration_seconds": meta.get("duration_seconds"),
                "thumbnail_url": resolved_url(thumbnail_key, meta.get("thumbnail_url")),
                # The media doc's transcoding_settings (D44): status +
                # variants let the client pick the player (hls.js when
                # done, native <video> otherwise). The read-minted
                # manifest_url is NOT carried — the read path mints a fresh
                # sig per reader (documents.py _mint_hls_manifest_urls).
                "transcoding_settings": _hls_settings_for_ref(meta),
            }
        )

    if resolved:
        resolved_body = dict(doc_body)
        resolved_body["media_refs"] = resolved
        return resolved_body
    return doc_body


def resolve_minio_types(doc_body: dict, media_owner: str) -> dict:
    """Sign owned raw MinIO leaves without mutation or rejected-URL fallback."""
    prefix = media_owner + "/" if isinstance(media_owner, str) and media_owner else None
    signing_client = None
    found = False

    def visit(obj):
        nonlocal signing_client, found
        if isinstance(obj, dict):
            if obj.get("type") == "minio":
                found = True
                key = obj.get("value")
                url = None
                if prefix and isinstance(key, str) and key.startswith(prefix) and len(key) > len(prefix):
                    log.info("[media] raw signing: started")
                    if signing_client is None and not settings.MEDIA_DELIVERY_ENABLED:
                        signing_client = get_s3_signing_client()
                    url = get_url(key, signing_client)
                    log.info("[media] raw signing: completed")
                else:
                    log.info("[media] raw signing: denied invalid owner or key")
                return {**obj, "url": url}
            return {k: visit(v) for k, v in obj.items()}
        if isinstance(obj, list):
            return [visit(item) for item in obj]
        return obj

    resolved = visit(doc_body)
    return resolved if found else doc_body


def resolve_media_urls_in_docs(docs: list[dict]) -> list[dict]:
    """Resolve media URLs in a list of documents.

    Two mechanisms, both applied on read:
    1. media_refs — an array of media_metadata doc_ids, resolved to
       {object_key, mime_type, filename, size_bytes, read_url}.
    2. minio types — {type: 'minio', value: object_key} leaf values anywhere in
       the body, each converted to a fresh presigned `url` (the KB's document
       typing: the API turns a minio type into a presigned URL on read).
    """
    resolved = []
    for doc in docs:
        body = doc.get("body", {})
        author = doc.get("posted_by", "") or doc.get("author_key", "")
        if body.get("media_refs"):
            # The media owner is always posted_by (the human who uploaded it).
            # The backfill guarantees posted_by is populated on every row; the
            # `or author_key` is a safety net for the narrow window between the
            # column add and the backfill completing.
            body = resolve_media_urls(body, author)
        body = resolve_minio_types(body, author)
        doc_with_media = dict(doc)
        doc_with_media["body"] = body
        # The v3 pinned ad (inline, `doc["ad"]`) — resolve its media the same
        # way so the ad's creative renders. Service-agnostic (D75): the ad is
        # whatever doc `ad_target` references, not necessarily a posts doc.
        ad = doc.get("ad")
        if ad:
            ad_body = ad.get("body", {})
            ad_owner = ad.get("posted_by", "") or ad.get("author_key", "")
            if ad_body.get("media_refs"):
                ad_body = resolve_media_urls(ad_body, ad_owner)
            ad_body = resolve_minio_types(ad_body, ad_owner)
            doc_with_media["ad"] = {**ad, "body": ad_body}
        # The node ad (D57, `doc["node_ad"]`) — resolve its media the same way.
        node_ad = doc.get("node_ad")
        if node_ad:
            na_body = node_ad.get("body", {})
            na_owner = node_ad.get("posted_by", "") or node_ad.get("author_key", "")
            if na_body.get("media_refs"):
                na_body = resolve_media_urls(na_body, na_owner)
            na_body = resolve_minio_types(na_body, na_owner)
            doc_with_media["node_ad"] = {**node_ad, "body": na_body}
        resolved.append(doc_with_media)
    return resolved


# ---------------------------------------------------------------------------
# User stats (v3 equivalent of /stats)
# ---------------------------------------------------------------------------

# Object-store (MinIO/S3) media size — v3-native. The v2 implementation
# scanned MongoDB metadata (body.size_bytes) for this number, but v3 has no
# Mongo: media documents carry only {type:'minio', value: key} references,
# so the object store IS the source of truth for blob bytes. A bucket scan
# is a real cost, so it's cached with a short TTL — /stats is polled by the
# marketing site, and the number only needs to be roughly right.
_S3_SIZE_CACHE: int = 0
_S3_SIZE_CACHE_TIME: float = 0.0
_S3_SIZE_TTL = 60  # seconds — don't re-scan the bucket on every /stats


def total_s3_size() -> int:
    """Sum of object sizes in the media bucket (MinIO/S3)."""
    global _S3_SIZE_CACHE, _S3_SIZE_CACHE_TIME
    now = time.time()
    if now - _S3_SIZE_CACHE_TIME < _S3_SIZE_TTL:
        return _S3_SIZE_CACHE
    total = 0
    s3 = get_s3_client()
    paginator = s3.get_paginator("list_objects_v2")
    for page in paginator.paginate(Bucket=settings.S3_BUCKET):
        for obj in page.get("Contents", []):
            total += int(obj.get("Size", 0))
    _S3_SIZE_CACHE = total
    _S3_SIZE_CACHE_TIME = now
    return total


def get_app_metrics(app_urls: list[str]) -> dict:
    """Realtime store metrics per app (D49): `visits` (count of the windowed,
    anon-free rows) + `users_1d/30d/90d/1y` (distinct real users in the
    trailing window). Apps with no rows are absent — the caller merges zeros.
    countDistinct* is exact (not the approximate uniq()), so the numbers a
    visitor sees are trustworthy."""
    if not app_urls:
        return {}
    placeholders = ", ".join(f"%(u{i})s" for i in range(len(app_urls)))
    params = {f"u{i}": u for i, u in enumerate(app_urls)}
    result = client.query(
        f"SELECT app_url, count() AS visits, "
        f"countDistinctIf(username, seen_at > now() - INTERVAL 1 DAY) AS users_1d, "
        f"countDistinctIf(username, seen_at > now() - INTERVAL 30 DAY) AS users_30d, "
        f"countDistinctIf(username, seen_at > now() - INTERVAL 90 DAY) AS users_90d, "
        f"countDistinctIf(username, seen_at > now() - INTERVAL 365 DAY) AS users_1y "
        f"FROM app_visits WHERE app_url IN ({placeholders}) GROUP BY app_url",
        params,
    )
    return {
        row[0]: {
            "visits": int(row[1]),
            "users_1d": int(row[2]),
            "users_30d": int(row[3]),
            "users_90d": int(row[4]),
            "users_1y": int(row[5]),
        }
        for row in result.result_rows
    }


def get_node_app_activity() -> tuple[int, dict[str, int]]:
    """Retained visits and windowed active users across all apps (D49)."""
    result = client.query(
        "SELECT "
        "count() AS app_visits, "
        "countDistinctIf(username, seen_at > now() - INTERVAL 1 DAY) AS users_1d, "
        "countDistinctIf(username, seen_at > now() - INTERVAL 30 DAY) AS users_30d, "
        "countDistinctIf(username, seen_at > now() - INTERVAL 90 DAY) AS users_90d, "
        "countDistinctIf(username, seen_at > now() - INTERVAL 365 DAY) AS users_1y "
        "FROM app_visits"
    )
    row = result.result_rows[0] if result.result_rows else (0, 0, 0, 0, 0)
    return int(row[0]), {
        "users_1d": int(row[1]),
        "users_30d": int(row[2]),
        "users_90d": int(row[3]),
        "users_1y": int(row[4]),
    }


def list_store_apps(limit: int = 20, offset: int = 0) -> dict:
    """The public store list (D49): approved apps with realtime metrics,
    sorted by users_30d desc (visits tiebreak), paginated. Returns
    {apps: [...], total: N}."""
    apps = list_apps(approved_only=True)
    metrics = get_app_metrics([a["url"] for a in apps])
    zero = {"visits": 0, "users_1d": 0, "users_30d": 0, "users_90d": 0, "users_1y": 0}
    enriched = []
    for a in apps:
        m = metrics.get(a["url"], zero)
        enriched.append({**a, **m})
    enriched.sort(key=lambda a: (a["users_30d"], a["visits"]), reverse=True)
    total = len(enriched)
    return {"apps": enriched[offset : offset + limit], "total": total}


def get_node_stats() -> dict:
    """Node-level stats (D49): user/doc/group counts, storage, the approved-
    app count, retained app visits, and node-wide active-user windows.
    The per-app array moved to list_store_apps (paginated)."""
    # Count ACCOUNTS (the users table), not content authors. A user can
    # legitimately have zero documents (fresh signup, or post-migration before
    # content is ported) — counting document authors under-reports the real
    # account count (the v2→v3 cutover migrated logins, not content). Dedup to
    # the latest row per username (ReplacingMergeTree) so pre-merge duplicates
    # don't inflate the count.
    user_result = client.query(
        "SELECT count() FROM (SELECT username, deleted, "
        "row_number() OVER (PARTITION BY username ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM users) WHERE rn = 1 AND deleted = 0"
    )
    user_count = user_result.result_rows[0][0] if user_result.result_rows else 0
    doc_result = client.query("SELECT count() FROM documents WHERE deleted = 0")
    doc_count = doc_result.result_rows[0][0] if doc_result.result_rows else 0
    group_result = client.query("SELECT count() FROM group_contracts WHERE deleted = 0")
    group_count = group_result.result_rows[0][0] if group_result.result_rows else 0
    app_count_result = client.query("SELECT count(DISTINCT url) FROM apps WHERE deleted = 0 AND approved = 1")
    app_count = app_count_result.result_rows[0][0] if app_count_result.result_rows else 0

    # Storage — ClickHouse on-disk bytes + S3 media blob bytes
    try:
        storage_result = client.query("SELECT sum(bytes_on_disk) FROM system.parts WHERE active = 1")
        storage = (
            int(storage_result.result_rows[0][0])
            if storage_result.result_rows and storage_result.result_rows[0][0] is not None
            else 0
        )
    except Exception:
        storage = 0
    try:
        storage += total_s3_size()
    except Exception:
        pass  # S3 unavailable — keep ClickHouse bytes

    app_visits, active_users = get_node_app_activity()
    return {
        "users": user_count,
        "documents": doc_count,
        "groups": group_count,
        "app_count": app_count,
        "app_visits": app_visits,
        "active_users": active_users,
        "storage": storage,
    }


def node_has_users() -> bool:
    """True if the ClickHouse users table has any non-deleted records."""
    result = client.query("SELECT count() FROM users WHERE deleted = 0")
    return bool(result.result_rows[0][0] > 0)


# ---------------------------------------------------------------------------
# Node config (v3 has no Mongo — the v2 web10.config collection, moved here)
# ---------------------------------------------------------------------------


def get_node_config() -> dict:
    """The node config document (config_id='node'), or {} if unset.

    Dedup-then-filter: saves append a new row, so the latest row per
    config_id wins (tombstones included in the dedup, then deleted = 0).
    """
    result = client.query(
        "SELECT body FROM (SELECT body, config_id, deleted, "
        "row_number() OVER (PARTITION BY config_id ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM node_config) WHERE rn = 1 AND deleted = 0 AND config_id = 'node'",
    )
    if not result.result_rows:
        return {}
    return _parse_json(result.result_rows[0][0])


def save_node_config(body: dict) -> dict:
    """Append a new version of the node config (latest row wins on read)."""
    client.insert(
        "node_config",
        [["node", _json(body), _now(), 0]],
        column_names=["config_id", "body", "updated_at", "deleted"],
    )
    return body


def save_jwt_key(key_data: dict) -> dict:
    """Persist a JWT signing key record under config_id='jwt:<kid>'."""
    client.insert(
        "node_config",
        [[f"jwt:{key_data['kid']}", _json(key_data), _now(), 0]],
        column_names=["config_id", "body", "updated_at", "deleted"],
    )
    return key_data


def get_latest_jwt_key() -> dict | None:
    """The most recently saved JWT signing key record, or None."""
    result = client.query(
        "SELECT body FROM (SELECT body, deleted, updated_at, "
        "row_number() OVER (PARTITION BY config_id ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM node_config WHERE config_id LIKE 'jwt:%') WHERE rn = 1 AND deleted = 0 "
        "ORDER BY updated_at DESC LIMIT 1",
    )
    if not result.result_rows:
        return None
    return _parse_json(result.result_rows[0][0])


# ---------------------------------------------------------------------------
# Users (account management)
# ---------------------------------------------------------------------------


def create_user(
    username: str, password_hash: str, phone: str = "", email: str = "", analytics_context: str | None = None
) -> dict:
    """Create a user account and auto-enroll them in the discover group.

    Auto-enrollment (KB: social-contracts.md — "Everyone (auto-join)"): every
    account is a member of the universal public board by default, so their
    posts are discoverable the moment they attach one to the group. The group
    contract is created at boot (ensure_discover_group); the lightweight
    guard here covers the edge where a signup races the boot pass.
    """
    existing = client.query(
        "SELECT count() FROM (SELECT 1 FROM users WHERE username = %(username)s AND deleted = 0 "
        "ORDER BY updated_at DESC LIMIT 1)",
        {"username": username},
    )
    if existing.result_rows[0][0] > 0:
        return None
    now = _now()
    from app.services.product_analytics import signup_context

    telemetry = signup_context(username, now, analytics_context)
    client.insert(
        "users",
        [[username, password_hash, phone, 0, email, 0, now, now, 0, telemetry]],
        column_names=[
            "username",
            "password_hash",
            "phone",
            "phone_verified",
            "email",
            "email_verified",
            "created_at",
            "updated_at",
            "deleted",
            "analytics_context",
        ],
    )
    _ensure_discover_group_contract()
    add_group_member(DISCOVER_GROUP_ID, username, "member")
    return {"username": username, "phone": phone, "email": email}


def migrate_user(
    username: str,
    password_hash: str,
    phone: str = "",
    phone_verified: bool = False,
    email: str = "",
    email_verified: bool = False,
) -> dict:
    """Idempotently migrate a v2 account into the v3 users table.

    The v2→v3 account migration (Phase 1/3). Unlike create_user, the bcrypt
    hash is carried over verbatim (no re-hash) and the verified flags are
    carried over too (create_user hardcodes them to 0). Enrolls the account in
    the node-default discover group the same way a fresh signup is.

    Idempotent: an existing user is not re-inserted (the users table is
    ReplacingMergeTree keyed on username), but discover-group membership is
    still ensured. Returns {"username", "created", "enrolled"}.
    """
    created = get_user(username) is None
    if created:
        now = _now()
        client.insert(
            "users",
            [
                [
                    username,
                    password_hash,
                    phone,
                    1 if phone_verified else 0,
                    email,
                    1 if email_verified else 0,
                    now,
                    now,
                    0,
                ]
            ],
            column_names=[
                "username",
                "password_hash",
                "phone",
                "phone_verified",
                "email",
                "email_verified",
                "created_at",
                "updated_at",
                "deleted",
            ],
        )
    _ensure_discover_group_contract()
    enrolled = False
    if username not in get_group_member_keys(DISCOVER_GROUP_ID):
        add_group_member(DISCOVER_GROUP_ID, username, "member")
        enrolled = True
    return {"username": username, "created": created, "enrolled": enrolled}


def list_users(include_created_at: bool = False) -> list[dict]:
    """All active users (deduplicated to the latest row per username)."""
    result = client.query(
        f"SELECT username{', created_at' if include_created_at else ''} FROM (SELECT username, created_at, deleted, "
        "row_number() OVER (PARTITION BY username ORDER BY updated_at DESC, deleted DESC) as rn "
        "FROM users) WHERE rn = 1 AND deleted = 0",
    )
    return [
        {"username": row[0], **({"created_at": _iso_utc(row[1])} if include_created_at else {})}
        for row in result.result_rows
    ]


def _profile_fields() -> tuple[str, tuple[str, ...]]:
    """The word index someone declared on ``profile``, if any: its id and fields."""
    from app.v3.services import indexes

    for index in indexes.for_service("profile").values() if indexes.ready() else ():
        if getattr(index, "text", ()) and indexes.ready(f"index:profile:{index.id}"):
            return index.id, index.text
    return "", ()


def _user_matches(q: str, username: str, face: dict, fields: tuple[str, ...]) -> bool:
    """The handle, or a profile field that is indexed for search."""
    return any(q.lower() in str(v).lower() for v in (username, *(face.get(f) or "" for f in fields)))


def _latest_faces(docs: list[dict]) -> dict[str, dict]:
    found: dict[str, dict] = {}
    for doc in docs:
        current = found.get(doc["author_key"])
        if current is None or doc["created_at"] > current["created_at"]:
            found[doc["author_key"]] = doc
    return found


def _public_users_page(reader: str, authenticated: bool, limit: int, offset: int, sort: str, q: str) -> list[dict]:
    """The same directory, a page at a time. A readable group always has a member row for
    the reader or for everyone, so those rows give every candidate. Candidates are taken
    in order, and each still goes through :func:`readable_groups_batched`."""
    from app.v3.services.safe_query import quote_sql_string as quote

    prefix, suffix = f"{settings.PROVIDER}/groups/users/", "/followers"
    keys = ["anyone", "anon", *(["authenticated"] if authenticated else []), reader]
    name = f"substring(group_id, {len(prefix) + 1}, length(group_id) - {len(prefix) + len(suffix)})"
    groups = (
        f"SELECT group_id FROM group_members_by_member WHERE member_key IN ({', '.join(map(quote, keys))}) "
        f"AND deleted = 0 AND startsWith(group_id, {quote(prefix)}) AND endsWith(group_id, {quote(suffix)})"
    )
    index_id, fields = _profile_fields() if q else ("", ())
    match = ""
    if q:
        match = f" AND (positionCaseInsensitiveUTF8(username, {quote(q)}) > 0"
        if index_id:
            like = q.lower().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            match += (
                f" OR username IN (SELECT author_key FROM index_texts FINAL WHERE service = 'profile' "
                f"AND idx = {quote(index_id)} AND lowerUTF8(text) LIKE {quote(f'%{like}%')})"
            )
        match += ")"
    if sort == "newest":
        candidates = (
            "SELECT username FROM (SELECT username, argMax(created_at, (updated_at, deleted)) AS made, "
            f"argMax(deleted, (updated_at, deleted)) AS gone FROM users WHERE username IN (SELECT {name} FROM ({groups})) "
            f"GROUP BY username) WHERE gone = 0{match} ORDER BY made DESC, username"
        )
    else:
        candidates = (
            f"SELECT username FROM (SELECT {name} AS username, n FROM group_sizes FINAL WHERE group_id IN ({groups})) "
            f"WHERE 1 = 1{match} ORDER BY n DESC, username"
        )
    found: list[dict] = []
    at, size = 0, max(100, 2 * (offset + limit))
    while len(found) < offset + limit:
        names = [row[0] for row in client.query(f"{candidates} LIMIT {size} OFFSET {at}").result_rows]
        if not names:
            break
        by_group = {f"{prefix}{username}{suffix}": username for username in names}
        readable = readable_groups_batched(reader, "profile", authenticated, list(by_group))
        made = dict(
            client.query(
                "SELECT username, argMax(created_at, (updated_at, deleted)) FROM users WHERE username IN %(names)s "
                "GROUP BY username HAVING argMax(deleted, (updated_at, deleted)) = 0",
                {"names": names},
            ).result_rows
        )
        keep = [(g, by_group[g]) for g in readable if by_group[g] in made]
        faces = _page_faces(keep, reader) if q else {}
        for group, username in keep:
            if not q or _user_matches(q, username, faces.get(username, {}), fields):
                found.append({"group": group, "username": username, "created_at": _iso_utc(made[username])})
        at, size = at + size, size * 2
    page = found[offset : offset + limit]
    faces = _page_faces([(row["group"], row["username"]) for row in page], reader)
    counts = group_member_counts([row["group"] for row in page])
    return [
        {
            "username": row["username"],
            "follower_count": counts.get(row["group"], 0),
            "profile": faces.get(row["username"]) or {"display_name": row["username"]},
            "created_at": row["created_at"],
        }
        for row in page
    ]


def _page_faces(people: list[tuple[str, str]], reader: str) -> dict[str, dict]:
    """The profile each person keeps in their own followers group."""
    if not people:
        return {}
    names = {username for _, username in people}
    docs = read_documents_in_groups(
        [group for group, _ in people], reader, "profile", limit=10_000, require_membership=False
    )
    return {author: doc["body"] for author, doc in _latest_faces(docs).items() if author in names}


def list_public_users(
    reader: str, authenticated: bool, limit: int = 20, offset: int = 0, sort: str = "popular", q: str = ""
) -> list[dict]:
    """The public people directory (D0, discover-reorg): one server-side
    composition returning a page of user cards ranked by follower count.

    Pipeline: ``list_users()`` -> derive each user's followers group ->
    :func:`readable_groups_batched` (the D58 I3 read gate on the ``profile``
    service) -> batch-read the profile faces from the readable followers
    groups -> :func:`_get_group_member_counts` (the unspoofable membership
    aggregate, ``count(group_members)`` — not a stored field) -> rank by
    follower count desc -> ``limit``/``offset``.

    Principal-based: ``anon`` sees the public subset (followers groups whose
    ``anyone``/``anon`` grant allows reading ``profile``); a signed-in reader
    sees more (their follows + ``authenticated`` grants). The I3 read-gate
    (``readable_groups_batched``) is the access boundary — a user is in the
    directory iff their followers group is readable by the reader. A user with
    no profile face yet is STILL listed (with a username-only face) — a
    username + follower count is public identity, so a fresh account is
    discoverable from birth instead of the directory reading empty until every
    user opens their profile.

    The node stays generic (D60): it returns the universal primitives — the
    user, the unspoofable follower count, and the profile face. It does NOT
    compute app-specific social signals (e.g. "mutuals" / "how much in
    common"); those are derived client-side from the generic membership
    primitive (a user's followers = the member list of their followers
    group), so the node never learns an app's concepts.
    """
    from app.v3.services import indexes

    if all(map(indexes.ready, ("builtin", "memberships", "group_sizes"))):
        return _public_users_page(reader, authenticated, limit, offset, sort, q)

    users = list_users(include_created_at=True)
    if not users:
        return []

    # Each user's followers group (the deterministic id the node and the social
    # app derive: {provider}/groups/users/{username}/followers).
    user_to_group = {u["username"]: f"{settings.PROVIDER}/groups/users/{u['username']}/followers" for u in users}
    group_ids = list(user_to_group.values())

    # I3 read gate: which followers groups can the reader read `profile` in?
    readable = readable_groups_batched(reader, "profile", authenticated, group_ids)
    if not readable:
        return []
    readable_set = set(readable)

    # Batch the profile faces for the readable users in one query.
    # require_membership=False is safe: `readable` is already the D58-gated set,
    # and the block/sharing/hidden anti-joins still apply (a user who blocked
    # the reader, or paused sharing, drops out — same as any group read).
    faces = read_documents_in_groups(
        group_ids=readable,
        member_key=reader,
        service="profile",
        limit=None,
        require_membership=False,
    )
    # One profile doc per user; if stale duplicates exist, the latest wins.
    # The read returns `created_at` (not `updated_at` — `_group_docs_query`
    # dedups per (doc_id, author_key) by updated_at in SQL, so within a doc the
    # latest version already won; the Python loop only disambiguates multiple
    # DISTINCT profile docs, where the newest face has the newest created_at).
    # Store the DOC (not the body) so the comparison key is available; the body
    # is extracted per user below.
    face_by_user = _latest_faces(faces)

    # The unspoofable follower count: count(group_members) per followers group.
    counts = _get_group_member_counts(readable)

    created = {u["username"]: u.get("created_at") for u in users}
    fields = _profile_fields()[1] if q else ()
    rows = []
    for username, gid in user_to_group.items():
        if gid not in readable_set:
            continue
        # A user with no profile face yet is still listed — a username-only
        # face (public identity; the I3 gate already bounds who is readable).
        # This is a generic listing decision (list readable users), not an
        # app concept: the directory is populated from birth instead of reading
        # empty until every user opens their profile.
        face = (face_by_user.get(username) or {}).get("body") or {"display_name": username}
        if q and not _user_matches(q, username, face, fields):
            continue
        rows.append(
            {
                "username": username,
                "follower_count": counts.get(gid, 0),
                "profile": face,
                "created_at": created[username],
            }
        )

    # Rank by follower count desc; stable tie-break by username.
    rows.sort(key=lambda r: (-r["follower_count"], r["username"]))
    if sort == "newest":
        # Stable username ties; the canonical account date never changes on a face edit.
        rows.sort(key=lambda r: r["username"])
        rows.sort(key=lambda r: r["created_at"] or "", reverse=True)
    return rows[offset : offset + limit]


def get_user(username: str) -> dict | None:
    """Get a user record."""
    result = client.query(
        "SELECT username, password_hash, phone, phone_verified, email, email_verified, created_at "
        "FROM (SELECT * FROM users WHERE username = %(username)s ORDER BY updated_at DESC, deleted DESC LIMIT 1) "
        "WHERE deleted = 0",
        {"username": username},
    )
    if not result.result_rows:
        return None
    row = result.result_rows[0]
    return {
        "username": row[0],
        "password_hash": row[1],
        "phone": row[2],
        "phone_verified": bool(row[3]),
        "email": row[4],
        "email_verified": bool(row[5]),
        "created_at": _iso_utc(row[6]),
    }


def authenticate_user(username: str, plain_password: str) -> bool:
    """Check if the provided password matches the stored hash."""
    from app.services.auth import verify_password

    user = get_user(username)
    if not user:
        return False
    return verify_password(plain_password, user["password_hash"])


def ensure_users_domain_schema() -> None:
    """Upgrade existing volumes; fail boot rather than serve a partial schema."""
    client.command("ALTER TABLE users ADD COLUMN IF NOT EXISTS domain String DEFAULT '' AFTER email_verified")
    client.command("ALTER TABLE users ADD COLUMN IF NOT EXISTS domain_verified UInt8 DEFAULT 0 AFTER domain")
    client.command("ALTER TABLE users ADD COLUMN IF NOT EXISTS analytics_context String DEFAULT '{}' ")


def ensure_account_properties_schema() -> None:
    """Named per-account node data, separate from ``users`` so the writers that
    copy a users row by explicit column list cannot drop a property."""
    client.command(
        "CREATE TABLE IF NOT EXISTS account_properties ("
        "username String, name String, value String, updated_at DateTime64(6, 'UTC')"
        ") ENGINE = ReplacingMergeTree(updated_at) ORDER BY (username, name)"
    )


def ensure_app_actions_schema() -> None:
    """What each connected app did as each person. Private to that person."""
    client.command(
        "CREATE TABLE IF NOT EXISTS app_actions ("
        "username String, client_id String, action String, service String, doc_id String, at DateTime64(3, 'UTC')"
        ") ENGINE = MergeTree ORDER BY (username, at) TTL toDateTime(at) + INTERVAL 1 YEAR"
    )


def record_app_action(username: str, client_id: str, action: str, service: str, doc_id: str) -> None:
    client.insert("app_actions", [[username, client_id, action, service, doc_id, _now()]])


def list_app_actions(username: str, limit: int) -> list[dict]:
    """Newest first. Rows older than the live account belonged to a deleted
    account of the same name."""
    result = client.query(
        "SELECT client_id, action, service, doc_id, at FROM app_actions WHERE username = %(username)s "
        "AND at >= (SELECT created_at FROM users WHERE username = %(username)s ORDER BY updated_at DESC LIMIT 1) "
        "ORDER BY at DESC LIMIT %(limit)s",
        {"username": username, "limit": limit},
    )
    return [
        {"client_id": r[0], "action": r[1], "service": r[2], "doc_id": r[3], "at": _iso_utc(r[4])}
        for r in result.result_rows
    ]


def get_account_property(username: str, name: str) -> str:
    """Current value, or ''. A property older than the live account belonged to
    a deleted account of the same name and never carries over."""
    result = client.query(
        "SELECT p.value FROM (SELECT value, updated_at FROM account_properties "
        "WHERE username = %(username)s AND name = %(name)s ORDER BY updated_at DESC LIMIT 1) p "
        "CROSS JOIN (SELECT created_at, deleted FROM users WHERE username = %(username)s "
        "ORDER BY updated_at DESC, deleted DESC LIMIT 1) u "
        "WHERE u.deleted = 0 AND p.updated_at >= u.created_at",
        {"username": username, "name": name},
    )
    return result.result_rows[0][0] if result.result_rows else ""


def set_account_property(username: str, name: str, value: str) -> None:
    client.insert(
        "account_properties",
        [[username, name, value, _now()]],
        column_names=["username", "name", "value", "updated_at"],
    )


def ensure_external_identities_schema() -> None:
    """Create the external_identities table used by opt-in OIDC login (idempotent)."""
    client.command(
        "CREATE TABLE IF NOT EXISTS external_identities ("
        "provider String, subject String, username String, email String DEFAULT '', "
        "created_at DateTime64(3, 'UTC')"
        ") ENGINE = ReplacingMergeTree(created_at) ORDER BY (provider, subject)"
    )


def get_external_identity(provider: str, subject: str) -> dict | None:
    """Look up a linked web10 username by immutable external (provider, subject)."""
    result = client.query(
        "SELECT username, email FROM external_identities "
        "WHERE provider = %(provider)s AND subject = %(subject)s "
        "ORDER BY created_at DESC LIMIT 1",
        {"provider": provider, "subject": subject},
    )
    if not result.result_rows:
        return None
    return {"username": result.result_rows[0][0], "email": result.result_rows[0][1]}


def save_external_identity(provider: str, subject: str, username: str, email: str = "") -> None:
    """Bind an external (provider, subject) to a newly created web10 username."""
    client.insert(
        "external_identities",
        [[provider, subject, username, email, _now()]],
        column_names=["provider", "subject", "username", "email", "created_at"],
    )


def get_user_domain(username: str) -> dict | None:
    result = client.query(
        "SELECT domain, domain_verified FROM "
        "(SELECT * FROM users WHERE username = %(username)s ORDER BY updated_at DESC, deleted DESC LIMIT 1) "
        "WHERE deleted = 0",
        {"username": username},
    )
    if not result.result_rows:
        return None
    domain, verified = result.result_rows[0]
    return {"domain": domain or None, "verified": bool(domain and verified)}


def domain_claimed_by_other(domain: str, username: str) -> bool:
    # Deduplicate BEFORE filtering aliases/deletions, so released historical
    # claims cannot block a new owner. This is not an atomic uniqueness gate.
    result = client.query(
        "SELECT username FROM (SELECT username, domain, deleted, "
        "row_number() OVER (PARTITION BY username ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM users) WHERE rn = 1 AND deleted = 0 AND domain = %(domain)s AND username != %(username)s LIMIT 1",
        {"domain": domain, "username": username},
    )
    return bool(result.result_rows)


def set_domain(username: str, domain: str, verified: int) -> None:
    # DateTime64(3) can collapse immediate verify/release writes into a tie.
    # Advance beyond the copied version, even within the same millisecond.
    client.command(
        "INSERT INTO users (username, password_hash, phone, phone_verified, email, email_verified, domain, domain_verified, created_at, updated_at, deleted, analytics_context) "
        "SELECT username, password_hash, phone, phone_verified, email, email_verified, %(domain)s, %(verified)s, created_at, "
        "greatest(toDateTime64(%(updated_at)s, 3), addMilliseconds(updated_at, 1)), 0, analytics_context "
        "FROM (SELECT * FROM users WHERE username = %(username)s ORDER BY updated_at DESC, deleted DESC LIMIT 1) WHERE deleted = 0",
        {"username": username, "domain": domain, "verified": verified, "updated_at": _ch_ts(_now())},
    )


def change_password(username: str, new_password_hash: str):
    """Change a user's password.

    The new row's ``updated_at`` is bound as an ISO-8601 UTC string
    (``_ch_ts(_now())``), the same way every other table writes it. Binding a
    raw datetime here would let clickhouse-connect's command() parameter binding
    truncate it to second precision — and a second-precision row can lose the
    ``ORDER BY updated_at DESC`` dedup to the microsecond-precision row
    ``create_user`` wrote in the same second, so the read returns the stale row
    (old hash) and the new password 401s (the recovery password-change flake).
    """
    client.command(
        "INSERT INTO users (username, password_hash, phone, phone_verified, email, email_verified, domain, domain_verified, created_at, updated_at, deleted, analytics_context) "
        "SELECT username, %(new_hash)s, phone, phone_verified, email, email_verified, domain, domain_verified, created_at, %(updated_at)s, 0, analytics_context "
        "FROM (SELECT * FROM users WHERE username = %(username)s ORDER BY updated_at DESC, deleted DESC LIMIT 1) WHERE deleted = 0",
        {"username": username, "new_hash": new_password_hash, "updated_at": _ch_ts(_now())},
    )


def change_phone(username: str, phone: str):
    """Change a user's phone number (unverified).

    ``updated_at`` is bound as an ISO-8601 UTC string (see ``change_password``)
    so the new row strictly outranks the old one in the ``updated_at``-ordered
    dedup read.
    """
    client.command(
        "INSERT INTO users (username, password_hash, phone, phone_verified, email, email_verified, domain, domain_verified, created_at, updated_at, deleted, analytics_context) "
        "SELECT username, password_hash, %(phone)s, 0, email, email_verified, domain, domain_verified, created_at, %(updated_at)s, 0, analytics_context "
        "FROM (SELECT * FROM users WHERE username = %(username)s ORDER BY updated_at DESC, deleted DESC LIMIT 1) WHERE deleted = 0",
        {"username": username, "phone": phone, "updated_at": _ch_ts(_now())},
    )


def set_email(username: str, email: str):
    """Set a user's email (unverified).

    ``updated_at`` is bound as an ISO-8601 UTC string (see ``change_password``)
    so the new row strictly outranks the old one in the ``updated_at``-ordered
    dedup read.
    """
    client.command(
        "INSERT INTO users (username, password_hash, phone, phone_verified, email, email_verified, domain, domain_verified, created_at, updated_at, deleted, analytics_context) "
        "SELECT username, password_hash, phone, phone_verified, %(email)s, 0, domain, domain_verified, created_at, %(updated_at)s, 0, analytics_context "
        "FROM (SELECT * FROM users WHERE username = %(username)s ORDER BY updated_at DESC, deleted DESC LIMIT 1) WHERE deleted = 0",
        {"username": username, "email": email, "updated_at": _ch_ts(_now())},
    )


def verify_phone(username: str):
    """Mark phone as verified.

    Selects only the LATEST row — selecting every row would re-insert each one
    (duplicating them), and the updated_at-ordered read could then pick a stale
    row (e.g. one with an old password_hash after a change_password). The new
    row's ``updated_at`` is bound as an ISO-8601 UTC string (see
    ``change_password``) so it strictly outranks the row it copies.
    """
    client.command(
        "INSERT INTO users (username, password_hash, phone, phone_verified, email, email_verified, domain, domain_verified, created_at, updated_at, deleted, analytics_context) "
        "SELECT username, password_hash, phone, 1, email, email_verified, domain, domain_verified, created_at, %(updated_at)s, 0, analytics_context "
        "FROM (SELECT * FROM users WHERE username = %(username)s ORDER BY updated_at DESC, deleted DESC LIMIT 1) WHERE deleted = 0",
        {"username": username, "updated_at": _ch_ts(_now())},
    )


def verify_email(username: str):
    """Mark email as verified (latest row only — see verify_phone)."""
    client.command(
        "INSERT INTO users (username, password_hash, phone, phone_verified, email, email_verified, domain, domain_verified, created_at, updated_at, deleted, analytics_context) "
        "SELECT username, password_hash, phone, phone_verified, email, 1, domain, domain_verified, created_at, %(updated_at)s, 0, analytics_context "
        "FROM (SELECT * FROM users WHERE username = %(username)s ORDER BY updated_at DESC, deleted DESC LIMIT 1) WHERE deleted = 0",
        {"username": username, "updated_at": _ch_ts(_now())},
    )


def get_user_profile(username: str) -> dict | None:
    """Get public profile (no password hash)."""
    user = get_user(username)
    if not user:
        return None
    return {
        "username": user["username"],
        "phone": user["phone"],
        "phone_verified": user["phone_verified"],
        "email": user["email"],
        "email_verified": user["email_verified"],
    }


def get_phone_number(username: str) -> str | None:
    """Get the phone number for a user."""
    user = get_user(username)
    return user["phone"] if user else None


def get_phone_record(phone_number: str) -> dict | None:
    """Find a user by phone number (for recovery)."""
    result = client.query(
        "SELECT username, phone FROM users WHERE phone = %(phone)s AND deleted = 0 ORDER BY updated_at DESC LIMIT 1",
        {"phone": phone_number},
    )
    if not result.result_rows:
        return None
    row = result.result_rows[0]
    return {"username": row[0], "phone": row[1]}


def get_users_by_contact(contact: str) -> list[dict]:
    """All active users whose current phone OR email matches the contact (D61).

    Deduped to the latest row per username (the ReplacingMergeTree current
    state), then filtered by the contact column. A contact can carry many
    usernames (the "pick one of the users" step). Phones are compared by digits
    (the stored format varies: with/without a leading +, spaces, dashes);
    emails by exact (lowercased, trimmed) match.
    """
    c = (contact or "").strip()
    if "@" in c:
        where = "email = %(contact)s"
        norm = c.lower()
    else:
        digits = re.sub(r"\D", "", c)
        if not digits:
            return []
        where = "replaceRegexpAll(phone, '[^0-9]', '') = %(contact)s"
        norm = digits
    result = client.query(
        "SELECT username, phone, email, phone_verified, email_verified FROM ("
        "SELECT username, phone, email, phone_verified, email_verified, "
        "row_number() OVER (PARTITION BY username ORDER BY updated_at DESC, deleted DESC) as rn "
        "FROM users WHERE deleted = 0"
        ") WHERE rn = 1 AND " + where,
        {"contact": norm},
    )
    return [
        {
            "username": row[0],
            "phone": row[1],
            "email": row[2],
            "phone_verified": bool(row[3]),
            "email_verified": bool(row[4]),
        }
        for row in result.result_rows
    ]


# ---------------------------------------------------------------------------
# Recovery codes (D61 local-Twilio mode) — a real table, not in-memory.
#
# The API runs multiple uvicorn workers (WEB_CONCURRENCY), each a separate
# process. An in-memory code store would set the code in one worker and check
# it in another (always a miss). A ClickHouse table is shared across workers,
# so the e2e's fixed code ("123456") survives the worker hop. Only ever used
# when TWILIO_E2E is on (the e2e stack) — prod uses Twilio Verify.
# ---------------------------------------------------------------------------

_RECOVERY_CODES_TABLE = """
CREATE TABLE IF NOT EXISTS recovery_codes (
    contact String,
    code String,
    created_at DateTime
) ENGINE = MergeTree()
ORDER BY contact
"""


def _ensure_recovery_codes_table():
    try:
        client.command(_RECOVERY_CODES_TABLE)
    except Exception:
        pass


def set_recovery_code(contact: str, code: str):
    """Store a recovery code for a contact (latest wins on read)."""
    _ensure_recovery_codes_table()
    client.insert(
        "recovery_codes",
        [[contact, code, _now()]],
    )


def check_recovery_code(contact: str, code: str) -> bool:
    """True if the stored code for the contact matches. False if none set."""
    _ensure_recovery_codes_table()
    result = client.query(
        "SELECT code FROM recovery_codes WHERE contact = %(contact)s ORDER BY created_at DESC LIMIT 1",
        {"contact": contact},
    )
    if not result.result_rows:
        return False
    return result.result_rows[0][0] == code


# ---------------------------------------------------------------------------
# Media (upload confirm, list)
# ---------------------------------------------------------------------------


def confirm_media_upload(
    user_key: str, metadata: dict, doc_id: str | None = None, version_time: datetime | None = None
) -> dict:
    """Confirm a media upload by storing metadata in documents table.

    Returns the standard document envelope (same shape as create/read) — the
    metadata is the document's `body`. A flat `{doc_id, **metadata}` broke
    every client that maps the response through the V3Document shape
    (web10-social's profile photo upload 500'd into a client TypeError).
    """
    now = version_time or _now()
    doc_id = doc_id or _gen_doc_id()
    # Positional insert — must match the documents column count (12, including
    # the v3 ad_preference columns ad_mode/ad_target + the group-as-author
    # posted_by column). A media doc never carries an ad, so both are their
    # defaults; posted_by is empty (media docs are not authored by a group).
    client.insert(
        "documents",
        [[doc_id, user_key, "media_metadata", _json(metadata), "", [], now, now, 0, "none", "", ""]],
    )
    return {
        "doc_id": doc_id,
        "author_key": user_key,
        "service": "media_metadata",
        "body": metadata,
        "ref_value": "",
        "tags": [],
        "created_at": _iso_utc(now),
        "updated_at": _iso_utc(now),
    }


def list_media(
    user_key: str,
    limit: int = 50,
    offset: int = 0,
    doc_ids: list[str] | None = None,
) -> list[dict]:
    """List media metadata for a user.

    Returns document envelopes (same shape as create/read). `doc_ids`
    narrows the list to specific documents — the exact-ref resolution the
    app's avatar/banner/post media refs need (a bare latest-N list misses
    refs older than the window).

    Dedups to the LATEST version per doc (the house pattern — `documents`
    is a ReplacingMergeTree, so a transcoded media doc has several live
    rows until a background merge; without the dedup the list served an
    arbitrary version).
    """
    params: dict = {"user_key": user_key, "limit": limit, "offset": offset}
    doc_id_filter = ""
    if doc_ids:
        placeholders = ", ".join(f"%(d{i})s" for i in range(len(doc_ids)))
        doc_id_filter = f"AND doc_id IN ({placeholders}) "
        params.update({f"d{i}": d for i, d in enumerate(doc_ids)})
    result = client.query(
        "SELECT doc_id, author_key, collection_name, body, ref_value, tags, created_at, updated_at FROM ("
        "SELECT doc_id, author_key, collection_name, body, ref_value, tags, created_at, updated_at, "
        "row_number() OVER (PARTITION BY doc_id, author_key ORDER BY updated_at DESC) AS rn "
        "FROM documents "
        "WHERE author_key = %(user_key)s "
        "AND collection_name IN ('media_metadata', 'public_media') "
        "AND deleted = 0 " + doc_id_filter + ") "
        "WHERE rn = 1 ORDER BY created_at DESC "
        "LIMIT %(limit)s OFFSET %(offset)s",
        params,
    )
    return [
        {
            "doc_id": row[0],
            "author_key": row[1],
            "service": row[2],
            "body": _parse_json(row[3]),
            "ref_value": row[4],
            "tags": list(row[5]),
            "created_at": _iso_utc(row[6]),
            "updated_at": _iso_utc(row[7]),
        }
        for row in result.result_rows
    ]


def delete_media(user_key: str, doc_id: str):
    """Tombstone a media record."""
    client.command(
        "INSERT INTO documents (doc_id, author_key, collection_name, body, ref_value, tags, created_at, updated_at, deleted) "
        "SELECT doc_id, author_key, collection_name, body, ref_value, tags, created_at, now(), 1 "
        "FROM documents WHERE doc_id = %(doc_id)s AND author_key = %(user_key)s AND deleted = 0",
        {"doc_id": doc_id, "user_key": user_key},
    )


# ---------------------------------------------------------------------------
# App Store
# ---------------------------------------------------------------------------


def _canonical_app_url(url: str) -> str:
    """Canonical app identity (D49 / hardening #4): lowercase host, no
    leading www., exactly one trailing slash, no query/fragment. `app.com`,
    `app.com/`, `WWW.App.com`, `app.com?x=1` all → `https://app.com/`. One
    row per app, not per URL spelling."""
    from urllib.parse import urlparse, urlunparse

    raw = url.strip()
    if not raw.startswith(("http://", "https://")):
        raw = "https://" + raw
    p = urlparse(raw)
    scheme = p.scheme.lower()
    host = (p.hostname or "").lower()
    if host.startswith("www."):
        host = host[4:]
    netloc = host
    port = p.port
    if port and not (scheme == "http" and port == 80) and not (scheme == "https" and port == 443):
        netloc = f"{host}:{port}"
    path = p.path or "/"
    # A trailing /index.html is the server's way of serving the directory
    # app — the directory IS the app (D47). Fold it, or a demo loaded via
    # its index.html link forks into a second store entry whose manifest
    # lookup (.../index.html/manifest.json) 404s: icon-less, name-less card.
    # The trailing-slash form (.../index.html/) is handled too — rows
    # registered between hardening #4 and this fix carry it.
    if path.endswith("/index.html/"):
        path = path[: -len("index.html/")]
    elif path.endswith("/index.html"):
        path = path[: -len("index.html")]
    if not path.endswith("/"):
        path += "/"
    return urlunparse((scheme, netloc, path, "", "", ""))


def _verified_username(token: str | None) -> str | None:
    """The real user behind a ping, or None (D49). I2: the signature is
    verified — an unsigned/forged/expired token yields None (anon), never a
    username. Only the node mints these tokens, at login, so an app cannot
    fake another user's visit."""
    if not token:
        return None
    try:
        from app.services.auth import decode_token

        decoded = decode_token(token, private_key=True)
        return decoded.username or None
    except Exception:
        return None


# D49 ingest gate: one counted visit per (app, user) per this window.
_APP_VISIT_WINDOW_SECONDS = 3 * 3600


def _count_app_visit(app_url: str, username: str) -> None:
    """Append an app_visits row if the (app, user) gate allows: no prior row,
    or the latest seen_at is older than the window. Bounded growth — a user
    navigating 100x in an hour produces one row (D49: 'if >3h, insert')."""
    result = client.query(
        "SELECT max(seen_at) FROM app_visits WHERE app_url = %(u)s AND username = %(x)s",
        {"u": app_url, "x": username},
    )
    last = result.result_rows[0][0] if result.result_rows else None
    if last is not None:
        last_dt = last if isinstance(last, datetime) else _from_iso_utc(last)
        if (datetime.utcnow() - last_dt).total_seconds() < _APP_VISIT_WINDOW_SECONDS:
            return  # within the window — gated out, no row
    client.insert(
        "app_visits",
        [[app_url, username, datetime.utcnow()]],
        column_names=["app_url", "username", "seen_at"],
    )


# ---------------------------------------------------------------------------
# D86 content analytics — the generic per-content performance engine
# ---------------------------------------------------------------------------
#
# `content_events` is the generic analytics log (D86): one row per (doc,
# reader, surface, event) the node recorded. Two tiers of impression:
#   - `delivery` — written by the read path (server-side, un-gameable). The
#     node returned the doc to the reader, so it counts; the client has no
#     lever to fire it.
#   - `viewport` / `click` — written by the gated `trackContentEvent` endpoint
#     (client-reported, gated on a preceding delivery so a reader cannot report
#     on a doc the node never served them).
#
# It is `app_visits` (D49) generalized from the *app* level to the *document*
# level, and it obeys the D60 test: a notes app wants "how many times was my
# note read," a music app "how many plays," a shop "how many views." Same
# table, no app-specific columns — the app interprets `surface` + `payload`.
#
# Anti-gaming (the D49 pattern, generalized): only a *verified* reader is
# counted (anon reads log nothing — D41's "readable by design" is for the
# board, not the metrics), and every event is deduped + windowed so a reader
# refreshing 100× produces one row, not 100.

# Delivery is deduped per (doc, reader, surface) per this window: a reader
# refreshing the feed 100× in a day produces one delivery row per (doc,
# surface), not 100. 24h is the "a reader counts once a day per surface"
# rule (D86; app_visits' 3h generalized to the document level).
_CONTENT_EVENT_DELIVERY_WINDOW_S = 24 * 3600
# Viewport / click are deduped per (doc, reader, surface, type) per this
# window — a reader re-watching a short or re-clicking a CTA within the window
# is one event, not N. 1h is the "a reader counts once an hour" rule.
_CONTENT_EVENT_SIGNAL_WINDOW_S = 3600


def log_content_deliveries(doc_ids: list[str], service: str, reader_key: str, surface: str) -> None:
    """Log a delivery impression per returned doc (the read path's side effect).

    Called by the read path after it has resolved the docs it is serving to
    the reader — the server-side, un-gameable floor (D86). Anon is dropped by
    the caller (only a verified reader is counted). Best-effort: a failure
    here never fails the read (metrics are an enhancement, not the read).

    Batched: ONE dedupe query (the latest delivery per doc for this reader +
    surface) + ONE multi-row insert (the docs outside the window). A feed of N
    docs is 2 round-trips, not 2N."""
    if not doc_ids or reader_key == "anon":
        return
    try:
        unique = list(dict.fromkeys(doc_ids))  # dedupe, preserve order
        placeholders = ", ".join(f"%(d{i})s" for i in range(len(unique)))
        params = {f"d{i}": d for i, d in enumerate(unique)}
        result = client.query(
            f"SELECT doc_id, max(seen_at) FROM content_events "
            f"WHERE service = %(svc)s AND reader_key = %(r)s AND surface = %(u)s "
            f"AND event_type = 'delivery' AND doc_id IN ({placeholders}) "
            f"GROUP BY doc_id",
            {"svc": service, "r": reader_key, "u": surface, **params},
        )
        last_by_doc = {row[0]: row[1] for row in result.result_rows}
        now = datetime.utcnow()
        rows = []
        for doc_id in unique:
            last = last_by_doc.get(doc_id)
            if last is not None:
                last_dt = last if isinstance(last, datetime) else _from_iso_utc(last)
                if (now - last_dt).total_seconds() < _CONTENT_EVENT_DELIVERY_WINDOW_S:
                    continue  # within the window — gated out
            rows.append([doc_id, service, reader_key, surface, "delivery", "", now])
        if rows:
            client.insert(
                "content_events",
                rows,
                column_names=["doc_id", "service", "reader_key", "surface", "event_type", "payload", "seen_at"],
            )
    except Exception as e:
        log.warning("[content_events] delivery log failed (non-fatal) reader=%s: %s", reader_key, e)


def _has_preceding_delivery(doc_id: str, service: str, reader_key: str, surface: str) -> bool:
    """True if the node served this doc to this reader on this surface within
    the delivery window — the gate that keeps a client from reporting a
    viewport/click on a doc it was never shown (D86: bounded gaming)."""
    result = client.query(
        "SELECT count() FROM content_events "
        "WHERE doc_id = %(d)s AND service = %(s)s AND reader_key = %(r)s "
        "AND surface = %(u)s AND event_type = 'delivery' "
        "AND seen_at > now() - INTERVAL 1 DAY",
        {"d": doc_id, "s": service, "r": reader_key, "u": surface},
    )
    return bool(result.result_rows and result.result_rows[0][0] > 0)


def _log_content_signal(
    doc_id: str, service: str, reader_key: str, surface: str, event_type: str, payload: str
) -> bool:
    """Append a `viewport`/`click` content_event if the gate allows: a
    preceding delivery exists AND no same-type row within the signal window.
    The gate is the anti-gaming move — a reader cannot report on a doc the
    node never served them (D86). Returns True if a row was appended, False if
    gated out."""
    if not _has_preceding_delivery(doc_id, service, reader_key, surface):
        return False  # no preceding delivery — drop (the reader was never served this doc)
    result = client.query(
        "SELECT max(seen_at) FROM content_events "
        "WHERE doc_id = %(d)s AND service = %(s)s AND reader_key = %(r)s "
        "AND surface = %(u)s AND event_type = %(t)s",
        {"d": doc_id, "s": service, "r": reader_key, "u": surface, "t": event_type},
    )
    last = result.result_rows[0][0] if result.result_rows else None
    if last is not None:
        last_dt = last if isinstance(last, datetime) else _from_iso_utc(last)
        if (datetime.utcnow() - last_dt).total_seconds() < _CONTENT_EVENT_SIGNAL_WINDOW_S:
            return False  # within the window — gated out, no row
    client.insert(
        "content_events",
        [[doc_id, service, reader_key, surface, event_type, payload or "", datetime.utcnow()]],
        column_names=["doc_id", "service", "reader_key", "surface", "event_type", "payload", "seen_at"],
    )
    return True


def record_content_event(
    doc_id: str, service: str, reader_key: str, surface: str, event_type: str, payload: str = ""
) -> bool:
    """Record a client-reported content event (viewport / click / app-defined).

    Gated on a preceding delivery (the reader must have been served this doc
    on this surface) + deduped per (doc, reader, surface, type) per window
    (D86). Returns True if a row was appended, False if gated out. Anon is
    dropped by the caller (only a verified reader is counted)."""
    if reader_key == "anon":
        return False
    return _log_content_signal(doc_id, service, reader_key, surface, event_type, payload)


def content_event_reach(doc_ids: list[str], service: str, window_days: int = 30) -> dict[str, int]:
    """Reach per doc: the count of DISTINCT readers who saw the doc (D86).

    This is the on-surface "N views" number — distinct readers, not
    revisits. `countDistinct(reader_key)` over delivery rows in the trailing
    window. A doc with no events is absent (the caller treats absent as 0).
    """
    if not doc_ids:
        return {}
    placeholders = ", ".join(f"%(d{i})s" for i in range(len(doc_ids)))
    params = {f"d{i}": d for i, d in enumerate(doc_ids)}
    result = client.query(
        f"SELECT doc_id, countDistinct(reader_key) AS reach "
        f"FROM content_events "
        f"WHERE service = %(svc)s AND doc_id IN ({placeholders}) "
        f"AND event_type = 'delivery' "
        f"AND seen_at > now() - INTERVAL {int(window_days)} DAY "
        f"GROUP BY doc_id",
        {"svc": service, **params},
    )
    return {row[0]: int(row[1]) for row in result.result_rows}


def content_event_metrics(doc_ids: list[str], service: str, window_days: int = 30) -> dict[str, dict]:
    """Per-doc content metrics over the trailing window (D86): impressions
    (delivery rows), reach (distinct readers), clicks (click rows), and avg
    watch % (mean of payload.watched_ms / payload.duration_ms over viewport
    rows). A doc with no events is absent (the caller treats absent as 0)."""
    if not doc_ids:
        return {}
    placeholders = ", ".join(f"%(d{i})s" for i in range(len(doc_ids)))
    params = {f"d{i}": d for i, d in enumerate(doc_ids)}
    result = client.query(
        f"SELECT doc_id, "
        f"countIf(event_type = 'delivery') AS impressions, "
        f"countDistinctIf(reader_key, event_type = 'delivery') AS reach, "
        f"countIf(event_type = 'click') AS clicks, "
        f"avgIf(JSONExtractFloat(payload, 'watched_ms') / "
        f"nullIf(JSONExtractFloat(payload, 'duration_ms'), 0), event_type = 'viewport') AS avg_watch_pct "
        f"FROM content_events "
        f"WHERE service = %(svc)s AND doc_id IN ({placeholders}) "
        f"AND seen_at > now() - INTERVAL {int(window_days)} DAY "
        f"GROUP BY doc_id",
        {"svc": service, **params},
    )
    out = {}
    for row in result.result_rows:
        doc_id, impressions, reach, clicks, avg_watch = row
        out[doc_id] = {
            "impressions": int(impressions or 0),
            "reach": int(reach or 0),
            "clicks": int(clicks or 0),
            "avg_watch_pct": float(avg_watch) if avg_watch is not None else None,
        }
    return out


def content_event_surface_breakdown(
    doc_ids: list[str], service: str, window_days: int = 30
) -> dict[str, dict[str, int]]:
    """Impressions per doc, grouped by surface (D86): the "where is my content
    finding an audience" breakdown (YouTube's "views by source"). Returns
    {doc_id: {surface: impressions}}. A doc with no events is absent."""
    if not doc_ids:
        return {}
    placeholders = ", ".join(f"%(d{i})s" for i in range(len(doc_ids)))
    params = {f"d{i}": d for i, d in enumerate(doc_ids)}
    result = client.query(
        f"SELECT doc_id, surface, count() AS n "
        f"FROM content_events "
        f"WHERE service = %(svc)s AND doc_id IN ({placeholders}) "
        f"AND event_type = 'delivery' "
        f"AND seen_at > now() - INTERVAL {int(window_days)} DAY "
        f"GROUP BY doc_id, surface",
        {"svc": service, **params},
    )
    out: dict[str, dict[str, int]] = {}
    for doc_id, surface, n in result.result_rows:
        out.setdefault(doc_id, {})[surface] = int(n)
    return out


def content_event_timeseries(doc_ids: list[str], service: str, window_days: int = 30) -> dict[str, dict[str, int]]:
    """Impressions per doc per day over the trailing window (D86): the
    time-series line graph. Returns {doc_id: {date: impressions}} where date
    is `YYYY-MM-DD`. A doc with no events is absent."""
    if not doc_ids:
        return {}
    placeholders = ", ".join(f"%(d{i})s" for i in range(len(doc_ids)))
    params = {f"d{i}": d for i, d in enumerate(doc_ids)}
    result = client.query(
        f"SELECT doc_id, toString(toDate(seen_at)) AS day, count() AS n "
        f"FROM content_events "
        f"WHERE service = %(svc)s AND doc_id IN ({placeholders}) "
        f"AND event_type = 'delivery' "
        f"AND seen_at > now() - INTERVAL {int(window_days)} DAY "
        f"GROUP BY doc_id, day",
        {"svc": service, **params},
    )
    out: dict[str, dict[str, int]] = {}
    for doc_id, day, n in result.result_rows:
        out.setdefault(doc_id, {})[day] = int(n)
    return out


def content_event_views_for_docs(doc_ids: list[str], service: str, group_ids: list[str]) -> dict[str, dict]:
    """On-surface view metrics per doc (D86): **impressions** (total delivery
    events — `count()`) + **reach** (distinct readers — `countDistinct`). The
    on-surface "N views" shows both (the eye = impressions, the person = reach).
    I3-scoped: the doc must be in one of the reader's readable groups for the
    service (the ``doc_groups`` join), so a reader only sees the metrics for
    docs they can read. The counts themselves are global — the group filter
    limits WHICH docs the reader can query, not the count. No window filter:
    the on-surface number is a lifetime count. A doc with no events is absent
    (the caller treats absent as 0).

    Kept totals answer this once they are built. Reach is then exact for small
    documents and within about 1% for large ones."""
    from app.v3.services import indexes

    if not doc_ids or not group_ids:
        return {}
    unique = list(dict.fromkeys(doc_ids))
    placeholders = ", ".join(f"%(d{i})s" for i in range(len(unique)))
    group_placeholders = ", ".join(f"%(g{i})s" for i in range(len(group_ids)))
    params = {f"d{i}": d for i, d in enumerate(unique)}
    params.update({f"g{i}": g for i, g in enumerate(group_ids)})
    kept = indexes.ready("event_totals")
    result = client.query(
        f"SELECT e.doc_id, "
        f"{'sum(e.n)' if kept else 'count()'} AS impressions, "
        f"{'uniqCombined64Merge(e.readers)' if kept else 'countDistinct(e.reader_key)'} AS reach "
        f"FROM {'content_event_totals' if kept else 'content_events'} e "
        f"WHERE e.service = %(svc)s "
        f"AND e.event_type = 'delivery' "
        f"AND e.doc_id IN ({placeholders}) "
        # Naming the documents lets the lookup seek; ranking first keeps a removed
        # attachment from counting as a current one.
        f"AND e.doc_id IN (SELECT doc_id FROM (SELECT doc_id, deleted, row_number() OVER ("
        f"PARTITION BY doc_id, group_id ORDER BY updated_at DESC, deleted DESC) AS rn FROM doc_groups "
        f"WHERE doc_id IN ({placeholders}) AND group_id IN ({group_placeholders})) WHERE rn = 1 AND deleted = 0) "
        f"GROUP BY e.doc_id",
        {"svc": service, **params},
    )
    return {row[0]: {"impressions": int(row[1] or 0), "reach": int(row[2] or 0)} for row in result.result_rows}


def content_event_creator_rows(author_key: str, service: str, window_days: int = 30) -> list[dict]:
    """The creator's own content metrics over the trailing window (D86) — the
    dashboard's data source. I3-bound by construction: the aggregate is scoped
    to docs the caller AUTHORED (``documents.author_key = author_key``), so a
    creator can only ever see their own content's events — never another
    creator's. The doc-id subquery dedupes the ReplacingMergeTree versions
    (``GROUP BY doc_id``) so a doc's multiple versions don't multiply rows.

    Returns one row per (doc, surface, day) at the finest granularity the
    dashboard needs: the client aggregates up to totals / per-surface /
    time-series / per-doc as it renders. A doc with no events is absent.
    """
    result = client.query(
        "SELECT e.doc_id AS doc_id, e.surface AS surface, "
        "toString(toDate(e.seen_at)) AS day, "
        "countIf(e.event_type = 'delivery') AS impressions, "
        "countDistinctIf(e.reader_key, e.event_type = 'delivery') AS reach, "
        "countIf(e.event_type = 'click') AS clicks, "
        "avgIf(JSONExtractFloat(e.payload, 'watched_ms') / "
        "nullIf(JSONExtractFloat(e.payload, 'duration_ms'), 0), e.event_type = 'viewport') AS avg_watch_pct "
        "FROM content_events e "
        "WHERE e.service = %(svc)s "
        "AND e.doc_id IN (SELECT doc_id FROM documents "
        "WHERE author_key = %(author)s AND collection_name = %(svc)s AND deleted = 0 "
        "GROUP BY doc_id) "
        f"AND e.seen_at > now() - INTERVAL {int(window_days)} DAY "
        "GROUP BY e.doc_id, e.surface, day",
        {"svc": service, "author": author_key},
    )
    out: list[dict] = []
    for doc_id, surface, day, impressions, reach, clicks, avg_watch in result.result_rows:
        out.append(
            {
                "doc_id": doc_id,
                "surface": surface,
                "day": day,
                "impressions": int(impressions or 0),
                "reach": int(reach or 0),
                "clicks": int(clicks or 0),
                "avg_watch_pct": float(avg_watch) if avg_watch is not None else None,
            }
        )
    return out


def register_app(app_info: dict) -> dict:
    """Register an app + record a counted visit (D49).

    Two separate writes with separate growth rules:
    - `apps` — the registration record. Appended on first registration or a
      real metadata change only. NOT per ping (that piled on ClickHouse).
    - `app_visits` — the usage log. One row per (app, real user) per 3h;
      anon pings are dropped at ingest. The store's metrics are realtime
      queries over this table — no maintained counters.
    """
    url = _canonical_app_url(app_info["url"])
    username = _verified_username(app_info.get("token"))

    existing = get_app(url)
    if existing:
        # Append a new apps row ONLY if metadata actually changed. A plain
        # repeat ping (url only — the auto-register shape) is a no-op here.
        name = app_info.get("name", "")
        description = app_info.get("description", "")
        icon_url = app_info.get("icon_url", "")
        metadata_changed = (
            (name and name != existing["name"])
            or (description and description != existing["description"])
            or (icon_url and icon_url != existing["icon_url"])
        )
        if metadata_changed:
            client.command(
                "INSERT INTO apps (url, name, description, icon_url, screenshots, visits, approved, review_state, metadata_version, created_at, updated_at, deleted) "
                "SELECT url, "
                "if(%(name)s != '', %(name)s, name), "
                "if(%(description)s != '', %(description)s, description), "
                "if(%(icon_url)s != '', %(icon_url)s, icon_url), "
                "screenshots, visits, approved, review_state, metadata_version + 1, "
                "created_at, now64(6), 0 "
                "FROM (SELECT url, name, description, icon_url, screenshots, visits, approved, review_state, "
                "metadata_version, created_at, updated_at, deleted, "
                "row_number() OVER (PARTITION BY url ORDER BY updated_at DESC, deleted DESC) AS rn "
                "FROM apps) WHERE rn = 1 AND deleted = 0 AND url = %(url)s",
                {"url": url, "name": name, "description": description, "icon_url": icon_url},
            )
    else:
        now = _now()
        client.insert(
            "apps",
            [
                [
                    url,
                    app_info.get("name", ""),
                    app_info.get("description", ""),
                    app_info.get("icon_url", ""),
                    _json(app_info.get("screenshots", [])),
                    0,  # visits — retired as a store metric (D49); app_visits is the source
                    0,
                    "pending",
                    1,
                    now,
                    now,
                    0,
                ]
            ],
            column_names=[
                "url",
                "name",
                "description",
                "icon_url",
                "screenshots",
                "visits",
                "approved",
                "review_state",
                "metadata_version",
                "created_at",
                "updated_at",
                "deleted",
            ],
        )

    # The usage log — real, verified users only, gated to 1 per 3h.
    if username:
        _count_app_visit(url, username)

    return {"url": url, "review_state": existing["review_state"] if existing else "pending"}


def list_apps(approved_only: bool = True) -> list[dict]:
    """List apps, optionally filtered by approval.

    Dedup-then-filter: the visits increment appends a new row per
    registration, so the latest row per url wins (tombstones included in
    the dedup, then deleted = 0).
    """
    where = "AND approved = 1" if approved_only else ""
    result = client.query(
        f"SELECT url, name, description, icon_url, screenshots, visits, review_state, metadata_version "
        f"FROM (SELECT url, name, description, icon_url, screenshots, visits, approved, review_state, "
        f"metadata_version, updated_at, deleted, "
        f"row_number() OVER (PARTITION BY url ORDER BY updated_at DESC, deleted DESC) AS rn "
        f"FROM apps) WHERE rn = 1 AND deleted = 0 {where} ORDER BY url",
    )
    return [
        {
            "url": row[0],
            "name": row[1],
            "description": row[2],
            "icon_url": row[3],
            "screenshots": _parse_json(row[4]),
            "visits": row[5],
            "review_state": row[6],
            "metadata_version": row[7],
        }
        for row in result.result_rows
    ]


def list_apps_admin() -> list[dict]:
    """Admin-facing list of every registered app with full state."""
    result = client.query(
        "SELECT url, name, description, icon_url, screenshots, approved, review_state, "
        "metadata_version, visits, created_at, updated_at "
        "FROM (SELECT url, name, description, icon_url, screenshots, approved, review_state, "
        "metadata_version, visits, created_at, updated_at, deleted, "
        "row_number() OVER (PARTITION BY url ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM apps) WHERE rn = 1 AND deleted = 0 ORDER BY created_at DESC",
    )
    apps = []
    for row in result.result_rows:
        url = row[0]
        # Fetch ratings for this app — dedup-then-filter (a re-rate appends;
        # the latest row per (app, author) wins, not the pre-merge pile).
        ratings_result = client.query(
            "SELECT rating, count() as cnt FROM ("
            "SELECT rating, deleted, "
            "row_number() OVER (PARTITION BY target_app_id, author ORDER BY updated_at DESC, deleted DESC) AS rn "
            "FROM app_ratings WHERE target_app_id = %(url)s"
            ") WHERE rn = 1 AND deleted = 0 "
            "GROUP BY rating WITH ROLLUP ORDER BY rating",
            {"url": url},
        )
        total_count = 0
        weighted_sum = 0
        for r in ratings_result.result_rows:
            if r[0] is not None:
                total_count += r[1]
                weighted_sum += r[0] * r[1]

        apps.append(
            {
                "url": url,
                "approved": bool(row[5]),
                "name": row[1],
                "description": row[2],
                "icon_url": row[3],
                "screenshots": _parse_json(row[4]),
                "registered_at": _iso_utc(row[9]),
                "review_state": row[6],
                "metadata_version": row[7],
                "visits": row[8],
                "last_reviewed_at": _iso_utc(row[10]),
                "rating_average": round(weighted_sum / total_count, 1) if total_count else None,
                "rating_count": total_count,
            }
        )
    return apps


def get_app(url: str) -> dict | None:
    """Get an app by URL (latest row wins, dedup-then-filter). Normalized —
    rows are stored in canonical form (D49 / hardening #4), so lookups must be
    too. Filtering ``deleted = 0`` after dedup ensures tombstoned rows return
    None so cleared apps can re-register cleanly."""
    url = _canonical_app_url(url)
    result = client.query(
        "SELECT url, name, description, icon_url, screenshots, approved, review_state, metadata_version, visits, created_at "
        "FROM (SELECT url, name, description, icon_url, screenshots, approved, review_state, metadata_version, visits, created_at, deleted, "
        "row_number() OVER (PARTITION BY url ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM apps WHERE url = %(url)s) WHERE rn = 1 AND deleted = 0",
        {"url": url},
    )
    if not result.result_rows:
        return None
    row = result.result_rows[0]
    return {
        "url": row[0],
        "name": row[1],
        "description": row[2],
        "icon_url": row[3],
        "screenshots": _parse_json(row[4]),
        "approved": bool(row[5]),
        "review_state": row[6],
        "metadata_version": row[7],
        "visits": row[8],
        "registered_at": _iso_utc(row[9]),
    }


def get_app_detail(url: str) -> dict | None:
    """The product page payload (D52): the app record + the full realtime
    metric breakdown + rating aggregate + rating list + the node macro.

    Pure read — no app_visits row is written (a product-page view is not an
    app visit; usage rows come only from SDK pings with a verified token).
    Returns None for unknown urls and for apps that are not approved — the
    product page is a store surface, and the store lists approved only.
    """
    url = _canonical_app_url(url)
    app = get_app(url)
    if app is None or not app["approved"]:
        return None

    metrics = get_app_metrics([url]).get(
        url,
        {"visits": 0, "users_1d": 0, "users_30d": 0, "users_90d": 0, "users_1y": 0},
    )
    ratings = get_app_ratings(url)
    rating_count = len(ratings)
    rating_average = round(sum(r["rating"] for r in ratings) / rating_count, 1) if rating_count else None
    node = get_node_stats()
    return {
        "url": app["url"],
        "name": app["name"],
        "description": app["description"],
        "icon_url": app["icon_url"],
        "screenshots": app["screenshots"],
        "review_state": app["review_state"],
        "registered_at": app["registered_at"],
        "metrics": metrics,
        "rating": {"average": rating_average, "count": rating_count},
        "ratings": ratings,
        "node": {
            "users": node["users"],
            "app_count": node["app_count"],
            "active_users": node["active_users"],
            "storage": node["storage"],
        },
    }


def approve_app(url: str, approved: bool, review_state: str):
    """Approve or reject an app.

    Dedup-then-filter: only the latest row per url is re-inserted — a raw
    `WHERE url = ...` would re-insert every visit-bump version and
    multiply rows. now64(6) so the new row ranks latest in the dedup.
    The url is normalized (rows are stored in canonical form, D49 /
    hardening #4) — approving `www.app.com/x` hits the `app.com/x` row.
    """
    url = _canonical_app_url(url)
    client.command(
        "INSERT INTO apps (url, name, description, icon_url, screenshots, visits, approved, review_state, metadata_version, created_at, updated_at, deleted) "
        "SELECT url, name, description, icon_url, screenshots, visits, %(approved)s, %(review_state)s, metadata_version, created_at, now64(6), 0 "
        "FROM (SELECT url, name, description, icon_url, screenshots, visits, metadata_version, created_at, updated_at, deleted, "
        "row_number() OVER (PARTITION BY url ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM apps) WHERE rn = 1 AND deleted = 0 AND url = %(url)s",
        {"url": url, "approved": 1 if approved else 0, "review_state": review_state},
    )


def clear_unapproved_apps(url: str | None = None) -> int:
    """Tombstone live unapproved app registrations (dedup-then-filter).

    When ``url`` is supplied, only that canonical app URL is cleared (and only
    if it is currently unapproved). Approved rows are never deleted. Next time
    a cleared app pings ``POST /v3/apps/register``, ``get_app()`` returns None
    and the app re-registers cleanly as pending.
    """
    params: dict[str, str] = {}
    inner_where = ""
    if url:
        params["url"] = _canonical_app_url(url)
        inner_where = " WHERE url = %(url)s"

    # Dedup-then-filter so a previously tombstoned or newly approved app is
    # never double-counted or accidentally deleted.
    result = client.query(
        "SELECT url FROM ("
        "SELECT url, approved, deleted, "
        "row_number() OVER (PARTITION BY url ORDER BY updated_at DESC, deleted DESC) AS rn "
        f"FROM apps{inner_where}"
        ") WHERE rn = 1 AND deleted = 0 AND approved = 0",
        params,
    )
    urls = [row[0] for row in result.result_rows]
    if not urls:
        return 0

    client.command(
        "INSERT INTO apps (url, name, description, icon_url, screenshots, visits, approved, review_state, metadata_version, created_at, updated_at, deleted) "
        "SELECT url, name, description, icon_url, screenshots, visits, approved, review_state, metadata_version, created_at, now64(6), 1 "
        "FROM (SELECT url, name, description, icon_url, screenshots, visits, approved, review_state, "
        "metadata_version, created_at, updated_at, deleted, "
        "row_number() OVER (PARTITION BY url ORDER BY updated_at DESC, deleted DESC) AS rn "
        f"FROM apps{inner_where}) WHERE rn = 1 AND deleted = 0 AND approved = 0",
        params,
    )
    log.info(f"[v3] cleared {len(urls)} unapproved app(s)")
    return len(urls)


def create_app_rating(author: str, target_app_id: str, rating: int, provider: str, comment: str = "") -> dict:
    """Submit a 1-5 star rating for an app, with an optional review comment
    (D52: a review is a rating with words). Named columns — the comment
    column was appended by ALTER on pre-existing volumes. The target is
    canonicalized (hardening #4) so a client can't fork an identity by
    spelling — the detail page queries the canonical url."""
    target_app_id = _canonical_app_url(target_app_id)
    now = _now()
    client.insert(
        "app_ratings",
        [[author, target_app_id, rating, comment, provider, now, now, 0]],
        column_names=[
            "author",
            "target_app_id",
            "rating",
            "comment",
            "provider",
            "created_at",
            "updated_at",
            "deleted",
        ],
    )
    return {"author": author, "target_app_id": target_app_id, "rating": rating, "comment": comment}


def get_app_ratings(target_app_id: str) -> list[dict]:
    """Get all ratings for an app (newest first), including review comments.
    The target is canonicalized (hardening #4) — reads and writes key on
    the same identity. Dedup-then-filter: a re-rate appends a new row, and
    ReplacingMergeTree collapses it only on a background merge — the
    window function makes the latest row per (app, author) win on read."""
    target_app_id = _canonical_app_url(target_app_id)
    result = client.query(
        "SELECT author, rating, comment, provider, created_at FROM ("
        "SELECT author, rating, comment, provider, created_at, deleted, "
        "row_number() OVER (PARTITION BY target_app_id, author ORDER BY updated_at DESC, deleted DESC) AS rn "
        "FROM app_ratings WHERE target_app_id = %(target_app_id)s"
        ") WHERE rn = 1 AND deleted = 0 "
        "ORDER BY created_at DESC",
        {"target_app_id": target_app_id},
    )
    return [
        {
            "author": row[0],
            "rating": row[1],
            "comment": row[2],
            "provider": row[3],
            "created_at": _iso_utc(row[4]),
        }
        for row in result.result_rows
    ]


# ---------------------------------------------------------------------------
# Bug Reports
# ---------------------------------------------------------------------------


def submit_bug_report(
    description: str,
    username: str = "",
    email: str = "",
    page_url: str = "",
    app_version: str = "",
    device_info: str = "",
    browser_info: str = "",
    error_message: str = "",
    stack_trace: str = "",
    screenshots: list[str] | None = None,
) -> dict:
    """Submit a bug report. Public — no auth required. Screenshots are base64-encoded strings."""
    now = _now()
    report_id = uuid.uuid4().hex
    client.insert(
        "bug_reports",
        [
            [
                report_id,
                username,
                email,
                description,
                page_url,
                app_version,
                device_info,
                browser_info,
                error_message,
                stack_trace,
                _json(screenshots or []),
                now,
                now,
                0,
            ]
        ],
    )
    return {
        "report_id": report_id,
        "status": "submitted",
        "created_at": _iso_utc(now),
    }


def list_bug_reports(limit: int = 100, offset: int = 0) -> list[dict]:
    """List bug reports, newest first. Screenshots are NOT returned by default (too large)."""
    result = client.query(
        "SELECT report_id, username, email, description, page_url, app_version, device_info, "
        "browser_info, error_message, stack_trace, created_at "
        "FROM bug_reports WHERE deleted = 0 "
        "ORDER BY created_at DESC "
        "LIMIT %(limit)s OFFSET %(offset)s",
        {"limit": limit, "offset": offset},
    )
    return [
        {
            "report_id": row[0],
            "username": row[1],
            "email": row[2],
            "description": row[3],
            "page_url": row[4],
            "app_version": row[5],
            "device_info": row[6],
            "browser_info": row[7],
            "error_message": row[8],
            "stack_trace": row[9],
            "created_at": _iso_utc(row[10]),
        }
        for row in result.result_rows
    ]


def get_bug_report(report_id: str) -> dict | None:
    """Get a single bug report by ID, including screenshots."""
    result = client.query(
        "SELECT report_id, username, email, description, page_url, app_version, device_info, "
        "browser_info, error_message, stack_trace, screenshots, created_at "
        "FROM bug_reports WHERE report_id = %(report_id)s AND deleted = 0 "
        "ORDER BY updated_at DESC LIMIT 1",
        {"report_id": report_id},
    )
    if not result.result_rows:
        return None
    row = result.result_rows[0]
    return {
        "report_id": row[0],
        "username": row[1],
        "email": row[2],
        "description": row[3],
        "page_url": row[4],
        "app_version": row[5],
        "device_info": row[6],
        "browser_info": row[7],
        "error_message": row[8],
        "stack_trace": row[9],
        "screenshots": _parse_json(row[10]),
        "created_at": _iso_utc(row[11]),
    }


# ---------------------------------------------------------------------------
# marketing_events — first-party usage log (D56)
#
# One row per beacon event from the frontends (pageview / funnel / error).
# This is the persistent home for the marketing-site + social-app telemetry
# the in-memory marketing-api list used to hold (and lose on every restart).
# Ingest is public (the beacon fires before login, CORS is wildcard); the
# read is admin-gated (the operator's own numbers).
# ---------------------------------------------------------------------------


def insert_marketing_event(
    event_type: str,
    app: str = "",
    path: str = "",
    referrer: str = "",
    funnel_event: str = "",
    metadata: dict | None = None,
    error_message: str = "",
    error_source: str = "",
    error_line: int = 0,
    error_column: int = 0,
    user_agent: str = "",
) -> None:
    """Append one beacon event. Best-effort — a telemetry write must never
    fail the caller's request (the endpoint swallows the exception)."""
    client.insert(
        "marketing_events",
        [
            [
                event_type,
                app,
                path,
                referrer,
                funnel_event,
                _json(metadata or {}),
                error_message,
                error_source,
                int(error_line or 0),
                int(error_column or 0),
                user_agent,
                _now(),
            ]
        ],
        column_names=[
            "event_type",
            "app",
            "path",
            "referrer",
            "funnel_event",
            "metadata",
            "error_message",
            "error_source",
            "error_line",
            "error_column",
            "user_agent",
            "created_at",
        ],
    )


def marketing_events_summary(days: int = 30) -> dict:
    """The operator's usage dashboard (admin only). Realtime queries over
    marketing_events — no maintained counters. Everything is content-free:
    paths, funnel steps, referrers, error counts. `days` bounds the window."""
    # Totals in the window.
    totals = client.query(
        "SELECT count() AS pageviews, "
        "countIf(event_type = 'funnel') AS funnel, "
        "countIf(event_type = 'error') AS errors "
        "FROM marketing_events WHERE created_at > now() - INTERVAL %(days)s DAY",
        {"days": days},
    ).result_rows[0]
    # Top paths by pageviews.
    top_paths = client.query(
        "SELECT path, count() AS c FROM marketing_events "
        "WHERE event_type = 'pageview' AND created_at > now() - INTERVAL %(days)s DAY "
        "GROUP BY path ORDER BY c DESC LIMIT 15",
        {"days": days},
    ).result_rows
    # Top referrers (external sources) by pageviews. Internal/empty referrers
    # are dropped — "direct" is the operator's own navigation, not a source.
    top_referrers = client.query(
        "SELECT referrer, count() AS c FROM marketing_events "
        "WHERE event_type = 'pageview' AND referrer != '' "
        "AND created_at > now() - INTERVAL %(days)s DAY "
        "GROUP BY referrer ORDER BY c DESC LIMIT 15",
        {"days": days},
    ).result_rows
    # Funnel step counts (a fixed, known set of steps).
    funnel_rows = client.query(
        "SELECT funnel_event, count() AS c FROM marketing_events "
        "WHERE event_type = 'funnel' AND created_at > now() - INTERVAL %(days)s DAY "
        "GROUP BY funnel_event ORDER BY c DESC",
        {"days": days},
    ).result_rows
    # Top error messages by count (the message is content-free — a JS error
    # string, never user content).
    top_errors = client.query(
        "SELECT error_message, count() AS c FROM marketing_events "
        "WHERE event_type = 'error' AND created_at > now() - INTERVAL %(days)s DAY "
        "GROUP BY error_message ORDER BY c DESC LIMIT 10",
        {"days": days},
    ).result_rows
    # Time-series: pageviews per day (for the line graph).
    timeseries = client.query(
        "SELECT toDate(created_at) AS day, count() AS c FROM marketing_events "
        "WHERE event_type = 'pageview' AND created_at > now() - INTERVAL %(days)s DAY "
        "GROUP BY day ORDER BY day",
        {"days": days},
    ).result_rows
    return {
        "days": days,
        "totals": {
            "pageviews": int(totals[0]),
            "funnel": int(totals[1]),
            "errors": int(totals[2]),
        },
        "top_paths": [{"path": r[0], "count": int(r[1])} for r in top_paths],
        "top_referrers": [{"referrer": r[0], "count": int(r[1])} for r in top_referrers],
        "funnel": [{"event": r[0], "count": int(r[1])} for r in funnel_rows],
        "top_errors": [{"message": r[0], "count": int(r[1])} for r in top_errors],
        "timeseries": [{"day": str(r[0]), "pageviews": int(r[1])} for r in timeseries],
    }


def node_ad_performance(days: int = 30) -> dict | None:
    """Node ad performance (D57) from the D86 engine — the operator's revenue.

    A node ad is a doc tagged `node_ad` (the `get_active_node_ads` idiom,
    deduped to the latest version per doc). Its performance is the same
    `content_events` rows every other doc's metrics come from: **impressions**
    = delivery rows (the node served the ad), **clicks** = click rows (gated on
    a preceding delivery, D86). `None` when the node has no node ads yet — the
    dashboard shows its "no node ads" state instead of zeros. A ClickHouse
    hiccup degrades to `None` (the usage summary still renders)."""
    try:
        # The node's node-ad inventory (latest version per doc, deduped).
        ad_rows = client.query(
            "SELECT doc_id FROM (SELECT doc_id, row_number() OVER "
            "(PARTITION BY doc_id, author_key ORDER BY updated_at DESC) AS rn "
            "FROM documents WHERE has(tags, 'node_ad') AND deleted = 0) WHERE rn = 1"
        ).result_rows
        if not ad_rows:
            return None
        doc_ids = [r[0] for r in ad_rows]
        placeholders = ", ".join(f"%(d{i})s" for i in range(len(doc_ids)))
        params = {f"d{i}": d for i, d in enumerate(doc_ids)}
        totals = client.query(
            f"SELECT countIf(event_type = 'delivery') AS impressions, "
            f"countIf(event_type = 'click') AS clicks "
            f"FROM content_events "
            f"WHERE doc_id IN ({placeholders}) "
            f"AND seen_at > now() - INTERVAL {int(days)} DAY",
            params,
        ).result_rows[0]
        ts_rows = client.query(
            f"SELECT toString(toDate(seen_at)) AS day, "
            f"countIf(event_type = 'delivery') AS impressions, "
            f"countIf(event_type = 'click') AS clicks "
            f"FROM content_events "
            f"WHERE doc_id IN ({placeholders}) "
            f"AND seen_at > now() - INTERVAL {int(days)} DAY "
            f"GROUP BY day ORDER BY day",
            params,
        ).result_rows
        # Per-ad rows (the operator's inventory view — one row per node ad,
        # so the social app's Ads tab can show each ad's performance).
        per_ad_rows = client.query(
            f"SELECT doc_id, "
            f"countIf(event_type = 'delivery') AS impressions, "
            f"countIf(event_type = 'click') AS clicks "
            f"FROM content_events "
            f"WHERE doc_id IN ({placeholders}) "
            f"AND seen_at > now() - INTERVAL {int(days)} DAY "
            f"GROUP BY doc_id",
            params,
        ).result_rows
        impressions = int(totals[0] or 0)
        clicks = int(totals[1] or 0)
        return {
            "impressions": impressions,
            "clicks": clicks,
            "ctr": round(clicks / impressions * 100, 1) if impressions else 0,
            "timeseries": [
                {"day": str(r[0]), "impressions": int(r[1] or 0), "clicks": int(r[2] or 0)} for r in ts_rows
            ],
            "ads": [
                {"doc_id": str(r[0]), "impressions": int(r[1] or 0), "clicks": int(r[2] or 0)} for r in per_ad_rows
            ],
        }
    except Exception as e:
        log.warning("[node_ads] performance read failed (non-fatal): %s", e)
        return None
