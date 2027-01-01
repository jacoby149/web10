"""Tests for v3 ClickHouse service layer and endpoints.

Uses mocked clickhouse-connect client — no real ClickHouse needed.
"""

import json
import re
from datetime import datetime, timedelta
from unittest.mock import MagicMock, patch

import pytest

from app import settings
from app.v3.services import clickhouse as ch

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _mock_result_rows(rows):
    """Build a mock query result with result_rows property (clickhouse_connect 1.6+)."""
    mock = MagicMock()
    mock.result_rows = rows
    return mock


def _patch_client():
    """Patch the clickhouse client for the duration of the test."""
    mock_client = MagicMock()
    return patch.object(ch, "client", mock_client)


# ---------------------------------------------------------------------------
# Schema self-heal
# ---------------------------------------------------------------------------


class TestEnsureAppsSchema:
    def test_creates_app_visits_for_pre_existing_volumes(self):
        # Pre-existing dev/prod volumes predate the app_visits table (D49);
        # without the self-heal, the ingest gate and the /v3/stats macro
        # query a missing table on the first ping.
        with _patch_client() as mock_client:
            ch.ensure_apps_schema()
        commands = [c[0][0] for c in mock_client.command.call_args_list]
        assert any("CREATE TABLE IF NOT EXISTS app_visits" in c for c in commands)
        assert any("ALTER TABLE apps ADD COLUMN IF NOT EXISTS visits" in c for c in commands)
        assert any("CREATE TABLE IF NOT EXISTS node_config" in c for c in commands)
        assert any("CREATE TABLE IF NOT EXISTS content_events" in c for c in commands)


# ---------------------------------------------------------------------------
# Documents
# ---------------------------------------------------------------------------


class TestInsertDocument:
    def test_insert_uses_write_time_for_both_timestamps(self):
        with _patch_client() as mock_client:
            result = ch.insert_document(author_key="alice", service="posts", body={})
        row = mock_client.insert.call_args[0][1][0]
        assert row[6] == row[7]
        assert result["created_at"] == result["updated_at"]

    def test_insert_with_explicit_id(self):
        with _patch_client() as mock_client:
            result = ch.insert_document(
                doc_id="doc-1",
                author_key="alice",
                service="posts",
                body={"text": "hello"},
                tags=["test"],
            )
            assert result["doc_id"] == "doc-1"
            assert result["body"]["text"] == "hello"
            assert result["tags"] == ["test"]
            mock_client.insert.assert_called_once()
            call_args = mock_client.insert.call_args[0]
            assert call_args[0] == "documents"
            row = call_args[1][0]
            assert row[0] == "doc-1"
            assert row[1] == "alice"
            assert row[2] == "posts"

    def test_insert_generates_id(self):
        with _patch_client() as mock_client:
            result = ch.insert_document(
                author_key="alice",
                service="posts",
                body={"text": "hello"},
            )
            assert result["doc_id"] is not None
            assert len(result["doc_id"]) == 36  # uuid7 string
            mock_client.insert.assert_called_once()

    def test_insert_with_ref_value(self):
        """The ref pattern: a reaction/comment points at its target via ref_value."""
        with _patch_client() as mock_client:
            result = ch.insert_document(
                author_key="bob",
                service="reactions",
                body={"type": "like"},
                ref_value="target-post-id",
            )
            assert result["ref_value"] == "target-post-id"
            row = mock_client.insert.call_args[0][1][0]
            # documents row: [doc_id, author, service, body, ref_value, tags, ...]
            assert row[4] == "target-post-id"


class TestGetDocument:
    def test_found(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [
                    (
                        "doc-1",
                        "alice",
                        "posts",
                        '{"text":"hello"}',
                        "",
                        ["test"],
                        datetime(2026, 1, 1),
                        datetime(2026, 1, 1),
                        "none",
                        "",
                        "alice",
                    ),
                ]
            )
            result = ch.get_document("doc-1", "alice")
            assert result["doc_id"] == "doc-1"
            assert result["body"]["text"] == "hello"
            assert result["author_key"] == "alice"
            assert result["posted_by"] == "alice"

    def test_not_found(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            assert ch.get_document("doc-1", "alice") is None


class TestUpdateDocument:
    def test_preserves_created_at(self):
        with _patch_client() as mock_client:
            original_created = datetime(2026, 1, 1, 12, 0, 0)
            mock_client.query.return_value = _mock_result_rows(
                [
                    (
                        "doc-1",
                        "alice",
                        "posts",
                        '{"text":"old"}',
                        "",
                        [],
                        original_created,
                        datetime(2026, 1, 1, 12, 0, 0),
                        "none",
                        "",
                        "alice",
                    ),
                ]
            )
            result = ch.update_document(
                doc_id="doc-1",
                author_key="alice",
                service="posts",
                body={"text": "updated"},
            )
            assert result["created_at"] == "2026-01-01T12:00:00Z"
            assert result["updated_at"] != result["created_at"]
            # Verify the insert uses the original created_at
            insert_call = mock_client.insert.call_args[0]
            row = insert_call[1][0]
            assert row[6] == original_created  # created_at position
            # posted_by is preserved from the existing row (position 11)
            assert row[11] == "alice"

    def test_returns_none_when_not_found(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            result = ch.update_document("doc-1", "alice", "posts", {"text": "x"})
            assert result is None


class TestDeleteDocument:
    def test_group_tombstone_copies_original_posted_by(self):
        group = "node/groups/users/alice/team"
        with _patch_client() as mock_client:
            ch.delete_document("group-doc", group, "notes")
            mock_client.command.assert_called_once()
            sql, params = mock_client.command.call_args.args
            assert "updated_at, deleted, posted_by) SELECT" in sql
            assert "created_at, now64(6), 1, posted_by FROM documents" in sql
            assert params == {"doc_id": "group-doc", "author_key": group, "service": "notes"}

    def test_tombstone(self):
        with _patch_client() as mock_client:
            ch.delete_document("doc-1", "alice", "posts")
            mock_client.command.assert_called_once()
            sql = mock_client.command.call_args[0][0]
            assert "deleted = 0" in sql
            assert "INSERT INTO documents" in sql


class TestReadDocuments:
    def test_read_by_author(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [
                    (
                        "doc-1",
                        "alice",
                        "posts",
                        '{"text":"hello"}',
                        "",
                        [],
                        datetime(2026, 1, 1),
                        datetime(2026, 1, 1),
                        "alice",
                    ),
                ]
            )
            results = ch.read_documents(author_key="alice", service="posts")
            assert len(results) == 1
            assert results[0]["doc_id"] == "doc-1"
            assert results[0]["posted_by"] == "alice"


# ---------------------------------------------------------------------------
# Doc Groups
# ---------------------------------------------------------------------------


class TestAttachDocToGroups:
    def test_attach(self):
        with _patch_client() as mock_client:
            ch.attach_doc_to_groups("doc-1", ["g1", "g2"])
            mock_client.insert.assert_called_once()
            call_args = mock_client.insert.call_args[0]
            assert call_args[0] == "doc_groups"
            assert len(call_args[1]) == 2


class TestDetachDocFromGroups:
    def test_detach(self):
        with _patch_client() as mock_client:
            ch.detach_doc_from_groups("doc-1")
            mock_client.command.assert_called_once()
            sql = mock_client.command.call_args[0][0]
            assert "doc_groups" in sql

    def test_detach_writes_millisecond_monotonic_timestamp(self):
        """A same-second detach must outrank an earlier millisecond attachment
        (just like set_doc_attachment), never truncate to second-precision now()."""
        with _patch_client() as mock_client:
            ch.detach_doc_from_groups("doc-1")
            sql = mock_client.command.call_args[0][0]
            assert "now()" not in sql
            assert "now64(3)" in sql
            assert "INTERVAL 1 MILLISECOND" in sql


class TestGetDocGroups:
    def test_get_groups(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([("g1",), ("g2",)])
            groups = ch.get_doc_groups("doc-1")
            assert groups == ["g1", "g2"]


# ---------------------------------------------------------------------------
# Group Contracts
# ---------------------------------------------------------------------------


class TestCreateGroup:
    def test_create(self):
        with _patch_client() as mock_client:
            result = ch.create_group("web10.app/groups/alice/test", [{"name": "member"}], "open")
            assert result["group_id"] == "web10.app/groups/alice/test"
            assert result["join_policy"] == "open"
            mock_client.insert.assert_called_once()

    # D53 (amended): NOT discoverable by default — listing is an opt-in for
    # every join policy.
    def test_default_not_discoverable_open(self):
        with _patch_client():
            assert ch.create_group("g", [{"name": "member"}], "open")["discoverable"] is False

    def test_default_not_discoverable_request(self):
        with _patch_client():
            assert ch.create_group("g", [{"name": "member"}], "request")["discoverable"] is False

    def test_default_not_discoverable_invite_only(self):
        with _patch_client():
            assert ch.create_group("g", [{"name": "member"}], "invite_only")["discoverable"] is False

    def test_explicit_override(self):
        # any join policy can be forced discoverable; the default is private.
        with _patch_client():
            assert ch.create_group("g", [{"name": "member"}], "open", discoverable=True)["discoverable"] is True
        with _patch_client():
            assert ch.create_group("g", [{"name": "member"}], "open", discoverable=False)["discoverable"] is False

    def test_insert_uses_named_columns(self):
        # The discoverable column appends at the end on pre-existing volumes
        # (boot ALTER), so the insert must name its columns (3.13.2 pattern).
        with _patch_client() as mock_client:
            ch.create_group("g", [{"name": "member"}], "open")
            args, kwargs = mock_client.insert.call_args
            assert "column_names" in kwargs
            assert "discoverable" in kwargs["column_names"]

    def test_create_with_tags(self):
        # D78: the group's generic label set is stored + returned.
        with _patch_client() as mock_client:
            result = ch.create_group("g", [{"name": "member"}], "open", tags=["web10-social-group"])
            assert result["tags"] == ["web10-social-group"]
            args, kwargs = mock_client.insert.call_args
            assert "tags" in kwargs["column_names"]

    def test_create_default_tags_empty(self):
        with _patch_client():
            assert ch.create_group("g", [{"name": "member"}], "open")["tags"] == []


class TestUpdateGroup:
    def test_update_with_tags(self):
        # D78: update_group replaces the tag set.
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [
                    (
                        "g1",
                        '{"roles":[]}',
                        "open",
                        0,
                        ["web10-social-group"],
                        "public",
                        datetime(2026, 1, 1),
                        datetime(2026, 1, 1),
                    ),
                ]
            )
            result = ch.update_group("g1", tags=["web10-social-chat"])
            assert result["tags"] == ["web10-social-chat"]

    def test_update_tags_none_preserves(self):
        # D78: tags=None leaves the existing set unchanged.
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [
                    (
                        "g1",
                        '{"roles":[]}',
                        "open",
                        0,
                        ["web10-social-group"],
                        "public",
                        datetime(2026, 1, 1),
                        datetime(2026, 1, 1),
                    ),
                ]
            )
            result = ch.update_group("g1")
            assert result["tags"] == ["web10-social-group"]


class TestGroupTagsMigration:
    def test_infer_followers(self):
        assert ch._infer_group_tag("api.localhost/groups/users/alice/followers") == ["web10-social-followers"]

    def test_infer_dm(self):
        assert ch._infer_group_tag("web10.app/groups/alice/dm-bob") == ["web10-social-dm"]

    def test_infer_discover_board_untagged(self):
        assert ch._infer_group_tag("web10.app/groups/web10/discover") == []

    def test_infer_app_storage_untagged(self):
        # media-alice under users/alice — another app's private group.
        assert ch._infer_group_tag("api.localhost/groups/users/alice/media-alice") == []

    def test_infer_community(self):
        assert ch._infer_group_tag("web10.app/groups/alice/jazz-collectors") == ["web10-social-group"]

    def test_backfill_seeds_untagged_only(self):
        # D78: the backfill seeds untagged live groups from the id shape and
        # skips groups already tagged at creation.
        with _patch_client() as mock_client:
            mock_client.query.side_effect = [
                _mock_result_rows([]),  # sentinel check — not done
                _mock_result_rows(
                    [
                        # untagged followers group → seeded
                        ("api.localhost/groups/users/alice/followers", "[]", "open", 0, datetime(2026, 1, 1), []),
                        # already tagged → left alone
                        ("web10.app/groups/alice/jazz", "[]", "open", 0, datetime(2026, 1, 1), ["web10-social-group"]),
                        # discover board → no social tag
                        ("web10.app/groups/web10/discover", "[]", "open", 0, datetime(2026, 1, 1), []),
                    ]
                ),
            ]
            ch._migrate_group_tags_backfill()
            inserts = [c for c in mock_client.insert.call_args_list if c[0][0] == "group_contracts"]
            assert len(inserts) == 1
            row = inserts[0][0][1][0]
            assert row[0] == "api.localhost/groups/users/alice/followers"
            assert row[7] == ["web10-social-followers"]

    def test_backfill_skips_when_sentinel_set(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([(1,)])  # sentinel present
            ch._migrate_group_tags_backfill()
            mock_client.insert.assert_not_called()


class TestGetGroup:
    def test_found(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [
                    (
                        "g1",
                        '{"roles":[]}',
                        "open",
                        1,
                        ["web10-social-group"],
                        "public",
                        datetime(2026, 1, 1),
                        datetime(2026, 1, 1),
                    ),
                ]
            )
            result = ch.get_group("g1")
            assert result["group_id"] == "g1"
            assert result["join_policy"] == "open"
            assert result["discoverable"] is True
            assert result["tags"] == ["web10-social-group"]
            assert result["membership_visibility"] == "public"

    def test_not_found(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            assert ch.get_group("g1") is None


# ---------------------------------------------------------------------------
# Group Members
# ---------------------------------------------------------------------------


class TestAddGroupMember:
    def test_add(self):
        with _patch_client() as mock_client:
            result = ch.add_group_member("g1", "alice", "member")
            assert result["group_id"] == "g1"
            assert result["member_key"] == "alice"
            mock_client.insert.assert_called_once()


class TestRemoveGroupMember:
    def test_remove(self):
        with _patch_client() as mock_client:
            ch.remove_group_member("g1", "alice")
            mock_client.command.assert_called_once()


class TestGetGroupMembers:
    def test_get_members(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [
                    ("alice", "admin", datetime(2026, 1, 1)),
                    ("bob", "member", datetime(2026, 1, 2)),
                ]
            )
            members = ch.get_group_members("g1")
            assert len(members) == 2
            assert members[0]["member_key"] == "alice"
            assert members[0]["role"] == "admin"


class TestIsGroupMember:
    def test_member(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([("alice", "member", datetime(2026, 1, 1))])
            assert ch.is_group_member("g1", "alice") is True

    def test_not_member(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            assert ch.is_group_member("g1", "alice") is False


class TestEnsureCreatorOwner:
    """The "dead group" fix: the creator of a group is the owner by definition."""

    OWNER_ROLES = [{"name": "owner", "permissions": {"group": ["manageRoles", "deleteGroup"]}}]
    MEMBER_ROLES = [{"name": "member", "permissions": {"posts": ["readAll"]}}]

    def test_no_owner_role_is_noop(self):
        # A contract with no `owner` role (e.g. a DM group) is left alone.
        with _patch_client() as mock_client:
            ch.ensure_creator_owner("g1", "alice", self.MEMBER_ROLES)
            mock_client.insert.assert_not_called()
            mock_client.query.assert_not_called()

    def test_already_owner_is_noop(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([("alice", "owner", datetime(2026, 1, 1))])
            ch.ensure_creator_owner("g1", "alice", self.OWNER_ROLES)
            mock_client.insert.assert_not_called()

    def test_non_owner_role_is_repointed(self):
        # The creator's row drifted to a non-owner role (the "dead group" bug)
        # → a current owner row is inserted (latest-row dedup makes it win).
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([("alice", "admin", datetime(2026, 1, 1))])
            ch.ensure_creator_owner("g1", "alice", self.OWNER_ROLES)
            mock_client.insert.assert_called_once()
            row = mock_client.insert.call_args[0][1][0]
            assert row[1] == "alice"  # member_key
            assert row[2] == "owner"  # role

    def test_missing_creator_row_is_added(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            ch.ensure_creator_owner("g1", "alice", self.OWNER_ROLES)
            mock_client.insert.assert_called_once()
            row = mock_client.insert.call_args[0][1][0]
            assert row[1] == "alice"
            assert row[2] == "owner"


class TestHealFollowersGroupOwner:
    """The dead-group ratchet breaker: a user-created group's creator row is
    re-pointed to owner (the /list self-heal)."""

    OWNER_ROLES = [{"name": "owner", "permissions": {"*": ["readAll", "create"]}}]
    GROUP_ROW = (
        "web10.app/groups/users/alice/followers",
        json.dumps(
            [
                {"name": "owner", "permissions": {"*": ["readAll", "create"]}},
            ]
        ),
        "open",
        False,
        [],
        "hidden",
        datetime(2026, 1, 1),
        datetime(2026, 1, 1),
    )

    def test_missing_creator_row_is_healed_to_owner(self):
        # The ratchet: the creator's row is gone (or drifted to a non-owner
        # role the client's join can't upgrade) → a current owner row lands.
        with _patch_client() as mock_client:
            mock_client.query.side_effect = [
                _mock_result_rows([self.GROUP_ROW]),  # get_group → exists
                _mock_result_rows([]),  # get_group_member → no creator row
            ]
            ch.heal_followers_group_owner("web10.app/groups/users/alice/followers", "alice")
        mock_client.insert.assert_called_once()
        row = mock_client.insert.call_args[0][1][0]
        assert row[0] == "web10.app/groups/users/alice/followers"  # group_id
        assert row[1] == "alice"  # member_key
        assert row[2] == "owner"  # role

    def test_already_owner_is_noop(self):
        with _patch_client() as mock_client:
            mock_client.query.side_effect = [
                _mock_result_rows([self.GROUP_ROW]),  # get_group → exists
                _mock_result_rows([("alice", "owner", datetime(2026, 1, 1))]),  # already owner
            ]
            ch.heal_followers_group_owner("web10.app/groups/users/alice/followers", "alice")
            mock_client.insert.assert_not_called()

    def test_non_owner_role_is_repointed(self):
        # The drifted case: the client joined as `member` (the ratchet) — the
        # owner row must win over it via latest-row dedup.
        with _patch_client() as mock_client:
            mock_client.query.side_effect = [
                _mock_result_rows([self.GROUP_ROW]),  # get_group → exists
                _mock_result_rows([("alice", "member", datetime(2026, 1, 1))]),  # drifted
            ]
            ch.heal_followers_group_owner("web10.app/groups/users/alice/followers", "alice")
        mock_client.insert.assert_called_once()
        row = mock_client.insert.call_args[0][1][0]
        assert row[2] == "owner"

    def test_missing_group_is_noop(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])  # get_group → missing
            ch.heal_followers_group_owner("web10.app/groups/users/alice/followers", "alice")
            mock_client.insert.assert_not_called()

    def test_no_owner_role_is_noop(self):
        # A contract with no owner role (e.g. a DM group) is left alone.
        group_row = (
            "g1",
            json.dumps([{"name": "member", "permissions": {"posts": ["readAll"]}}]),
            "invite_only",
            False,
            [],
            "hidden",
            datetime(2026, 1, 1),
            datetime(2026, 1, 1),
        )
        with _patch_client() as mock_client:
            mock_client.query.side_effect = [
                _mock_result_rows([group_row]),  # get_group → exists
                _mock_result_rows([]),  # get_group_member → no row
            ]
            ch.heal_followers_group_owner("g1", "alice")
            mock_client.insert.assert_not_called()


class TestGetUserGroups:
    def test_user_groups(self):
        with _patch_client() as mock_client:
            mock_client.query.side_effect = [
                _mock_result_rows(
                    [
                        ("g1", "open", ["web10-social-group"], "admin"),
                    ]
                ),
                _mock_result_rows(
                    [
                        ("g1", 5),
                    ]
                ),
            ]
            groups = ch.get_user_groups("alice")
            assert len(groups) == 1
            assert groups[0]["group_id"] == "g1"
            assert groups[0]["my_role"] == "admin"
            assert groups[0]["tags"] == ["web10-social-group"]
            assert groups[0]["member_count"] == 5

    def test_user_groups_tag_filter_builds_has_clause(self):
        # D78: the server-side tag filter — has(gc.tags, %(tagN)s) ANDed, one
        # placeholder per tag.
        with _patch_client() as mock_client:
            mock_client.query.side_effect = [
                _mock_result_rows([]),
            ]
            ch.get_user_groups("alice", ["web10-social-group", "web10-social-chat"])
            sql, params = mock_client.query.call_args[0]
            assert "has(gc.tags, %(tag0)s) AND has(gc.tags, %(tag1)s)" in sql
            assert params["tag0"] == "web10-social-group"
            assert params["tag1"] == "web10-social-chat"

    def test_user_groups_no_tag_omits_filter(self):
        with _patch_client() as mock_client:
            mock_client.query.side_effect = [
                _mock_result_rows([]),
            ]
            ch.get_user_groups("alice")
            sql, _ = mock_client.query.call_args[0]
            assert "has(gc.tags" not in sql


# ---------------------------------------------------------------------------
# D80 — membership visibility (group policy)
# ---------------------------------------------------------------------------


class TestMembershipVisibilityCreate:
    def test_default_hidden(self):
        # D80: the conservative default — a group's membership is NOT publicly
        # enumerable unless the owner opts in.
        with _patch_client():
            assert ch.create_group("g", [{"name": "member"}], "open")["membership_visibility"] == "hidden"

    def test_explicit_public(self):
        with _patch_client():
            assert (
                ch.create_group("g", [{"name": "member"}], "open", membership_visibility="public")[
                    "membership_visibility"
                ]
                == "public"
            )

    def test_insert_uses_named_column(self):
        with _patch_client() as mock_client:
            ch.create_group("g", [{"name": "member"}], "open", membership_visibility="public")
            args, kwargs = mock_client.insert.call_args
            assert "membership_visibility" in kwargs["column_names"]


class TestMembershipVisibilityInfer:
    def test_followers_public(self):
        assert (
            ch._infer_membership_visibility("api.localhost/groups/users/alice/followers", ["web10-social-followers"])
            == "public"
        )

    def test_community_public(self):
        assert ch._infer_membership_visibility("web10.app/groups/alice/jazz", ["web10-social-group"]) == "public"

    def test_dm_hidden(self):
        assert ch._infer_membership_visibility("web10.app/groups/alice/dm-bob", ["web10-social-dm"]) == "hidden"

    def test_untagged_hidden(self):
        assert ch._infer_membership_visibility("web10.app/groups/web10/discover", []) == "hidden"


class TestMembershipVisibilityBackfill:
    def test_backfill_flips_public_groups_only(self):
        # D80: the backfill flips followers + community groups to 'public' and
        # leaves dm / everything else at the 'hidden' default (no row appended).
        with _patch_client() as mock_client:
            mock_client.query.side_effect = [
                _mock_result_rows([]),  # sentinel check — not done
                _mock_result_rows(
                    [
                        # followers group → flipped to public
                        (
                            "api.localhost/groups/users/alice/followers",
                            "[]",
                            "open",
                            0,
                            datetime(2026, 1, 1),
                            ["web10-social-followers"],
                        ),
                        # community group → flipped to public
                        ("web10.app/groups/alice/jazz", "[]", "open", 0, datetime(2026, 1, 1), ["web10-social-group"]),
                        # dm group → stays hidden (no insert)
                        ("web10.app/groups/alice/dm-bob", "[]", "open", 0, datetime(2026, 1, 1), ["web10-social-dm"]),
                    ]
                ),
            ]
            ch._migrate_membership_visibility_backfill()
            inserts = [c for c in mock_client.insert.call_args_list if c[0][0] == "group_contracts"]
            assert len(inserts) == 2
            flipped = {row[0]: row[8] for row in (c[0][1][0] for c in inserts)}
            assert flipped["api.localhost/groups/users/alice/followers"] == "public"
            assert flipped["web10.app/groups/alice/jazz"] == "public"
            assert "web10.app/groups/alice/dm-bob" not in flipped

    def test_backfill_skips_when_sentinel_set(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([(1,)])  # sentinel present
            ch._migrate_membership_visibility_backfill()
            mock_client.insert.assert_not_called()


class TestGetUserPublicGroups:
    def test_returns_public_memberships_with_metadata(self):
        # D80: the public "what groups is X in?" read — the membership rows in
        # public-visibility groups, each carrying the group's metadata.
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [
                    # group_id, role, joined_at, join_policy, discoverable, tags
                    (
                        "api.localhost/groups/users/bob/followers",
                        "member",
                        datetime(2026, 1, 2),
                        "open",
                        0,
                        ["web10-social-followers"],
                    ),
                    ("web10.app/groups/alice/jazz", "member", datetime(2026, 1, 3), "open", 1, ["web10-social-group"]),
                ]
            )
            groups = ch.get_user_public_groups("alice")
            assert len(groups) == 2
            assert groups[0]["group_id"] == "api.localhost/groups/users/bob/followers"
            assert groups[0]["role"] == "member"
            assert groups[0]["join_policy"] == "open"
            assert groups[0]["discoverable"] is False
            assert groups[0]["tags"] == ["web10-social-followers"]

    def test_filters_on_public_visibility(self):
        # The SQL must gate on membership_visibility = 'public' — hidden (dm)
        # groups never surface.
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            ch.get_user_public_groups("alice")
            sql, _ = mock_client.query.call_args[0]
            assert "membership_visibility = 'public'" in sql

    def test_tag_filter_builds_has_clause(self):
        # The optional single-tag filter (the following-list = the followers tag).
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            ch.get_user_public_groups("alice", tag="web10-social-followers")
            sql, params = mock_client.query.call_args[0]
            assert "has(gc.tags, %(tag)s)" in sql
            assert params["tag"] == "web10-social-followers"

    def test_no_tag_omits_filter(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            ch.get_user_public_groups("alice")
            sql, _ = mock_client.query.call_args[0]
            assert "has(gc.tags" not in sql


# ---------------------------------------------------------------------------
# Group Join Requests
# ---------------------------------------------------------------------------


class TestCreateJoinRequest:
    def test_create(self):
        with _patch_client() as mock_client:
            result = ch.create_join_request("g1", "alice")
            assert result["status"] == "pending"
            mock_client.insert.assert_called_once()


class TestResolveJoinRequest:
    def test_resolve(self):
        with _patch_client() as mock_client:
            ch.resolve_join_request("g1", "alice", "approved")
            mock_client.command.assert_called_once()


class TestGetPendingRequests:
    def test_pending(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [
                    ("alice", "pending", "", datetime(2026, 1, 1)),
                ]
            )
            requests = ch.get_pending_requests("g1")
            assert len(requests) == 1
            assert requests[0]["requester_key"] == "alice"


# ---------------------------------------------------------------------------
# Group Hidden Docs
# ---------------------------------------------------------------------------


class TestHideDocFromGroup:
    def test_hide(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value.result_rows = []
            ch.hide_doc_from_group("g1", "doc-1", "moderator")
            mock_client.insert.assert_called_once()
            call_args = mock_client.insert.call_args[0]
            assert call_args[0] == "group_hidden_docs"


class TestUnhideDocFromGroup:
    def test_unhide(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value.result_rows = []
            ch.unhide_doc_from_group("g1", "doc-1")
            mock_client.command.assert_called_once()


# ---------------------------------------------------------------------------
# App Contracts
# ---------------------------------------------------------------------------


class TestAppContracts:
    def test_add(self):
        with _patch_client():
            result = ch.add_app_contract("alice", "myapp.com", {"posts": ["readAll", "create"]})
            assert result["allowed_origin"] == "myapp.com"
            assert "posts" in result["permissions"]

    def test_get(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [
                    ("myapp.com", "", '{"posts": ["readAll"], "playlists": ["readAll", "create"]}'),
                ]
            )
            contracts = ch.get_app_contracts("alice")
            assert len(contracts) == 1
            assert contracts[0]["allowed_origin"] == "myapp.com"
            assert contracts[0]["client_id"] == ""
            assert "posts" in contracts[0]["permissions"]

    def test_get_includes_delegated_contract(self):
        # A delegated (OAuth) contract has allowed_origin = '' + a client_id;
        # the list must surface it (dedup by client_id, not allowed_origin).
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [
                    ("myapp.com", "", '{"posts": ["readAll"]}'),
                    ("", "muse-connector", '{"posts": ["create"]}'),
                ]
            )
            contracts = ch.get_app_contracts("alice")
            assert len(contracts) == 2
            delegated = [c for c in contracts if c["client_id"] == "muse-connector"]
            assert delegated and delegated[0]["allowed_origin"] == ""
            assert delegated[0]["permissions"] == {"posts": ["create"]}

    def test_is_origin_allowed_true(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([(1,)])
            assert ch.is_origin_allowed("alice", "myapp.com") is True

    def test_is_origin_allowed_false(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([(0,)])
            assert ch.is_origin_allowed("alice", "evil.com") is False

    def test_has_permission_true(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([('{"posts": ["readAll", "create"]}',)])
            assert ch.has_permission("alice", "myapp.com", "posts", "readAll") is True

    def test_has_permission_false(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([('{"posts": ["readAll"]}',)])
            assert ch.has_permission("alice", "myapp.com", "posts", "create") is False

    def test_revoke(self):
        with _patch_client() as mock_client:
            ch.revoke_app_contract("alice", "myapp.com")
            mock_client.command.assert_called_once()

    def test_revoke_all(self):
        with _patch_client() as mock_client:
            ch.revoke_all_app_contracts("alice")
            mock_client.command.assert_called_once()

    # --- OAuth delegation (D92, O3/O4) ---

    def test_has_permission_by_client_id(self):
        # A delegated token is gated on its client_id contract (no origin).
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([('{"posts": ["readAll", "create"]}',)])
            assert ch.has_permission("alice", "", "posts", "create", client_id="muse-connector") is True
        # The query must key on client_id, not allowed_origin.
        sql = mock_client.query.call_args[0][0]
        assert "client_id = %(client_id)s" in sql

    def test_has_permission_by_client_id_denied(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([('{"posts": ["readAll"]}',)])
            assert ch.has_permission("alice", "", "posts", "create", client_id="muse-connector") is False

    def test_has_permission_by_origin_unchanged(self):
        # No client_id → the browser-origin path (today's behavior).
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([('{"posts": ["readAll"]}',)])
            assert ch.has_permission("alice", "myapp.com", "posts", "readAll") is True
        sql = mock_client.query.call_args[0][0]
        assert "allowed_origin = %(allowed_origin)s" in sql
        assert "client_id = %(client_id)s" not in sql

    def test_grant_delegated_contract(self):
        # The table merges on (user_key, allowed_origin): a blank origin would
        # let a second app erase the first.
        with _patch_client() as mock_client:
            result = ch.grant_delegated_contract("alice", "muse-connector", {"posts": ["create"]})
        row = mock_client.insert.call_args[0][1][0]
        assert row[0] == "alice"
        assert row[1] == "client:muse-connector"
        assert row[6] == "muse-connector"  # client_id appended last
        assert result["client_id"] == "muse-connector"

    def test_revoke_by_client_id(self):
        with _patch_client() as mock_client:
            ch.revoke_app_contract("alice", "", client_id="muse-connector")
        sql = mock_client.command.call_args[0][0]
        assert "client_id = %(client_id)s" in sql
        assert mock_client.command.call_args[0][1] == {"user_key": "alice", "client_id": "muse-connector"}


# ---------------------------------------------------------------------------
# Blacklists
# ---------------------------------------------------------------------------


class TestBlockUser:
    def test_block(self):
        with _patch_client() as mock_client:
            ch.block_user("alice", "bob")
            mock_client.insert.assert_called_once()
            call_args = mock_client.insert.call_args[0]
            assert call_args[0] == "user_blacklist"
            assert len(call_args[1][0]) == 5  # user_key, blocked_key, created_at, updated_at, deleted

    def test_unblock(self):
        with _patch_client() as mock_client:
            ch.unblock_user("alice", "bob")
            mock_client.command.assert_called_once()
            sql = mock_client.command.call_args[0][0]
            assert "INSERT INTO user_blacklist" in sql
            assert "deleted = 0" in sql

    def test_is_blocked_true(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([(1,)])
            assert ch.is_user_blocked("alice", "bob") is True

    def test_is_blocked_false(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([(0,)])
            assert ch.is_user_blocked("alice", "bob") is False


class TestBlockUserInGroup:
    def test_block(self):
        with _patch_client() as mock_client:
            ch.block_user_in_group("alice", "g1", "bob")
            mock_client.insert.assert_called_once()
            call_args = mock_client.insert.call_args[0]
            assert call_args[0] == "group_blacklist"
            assert len(call_args[1][0]) == 6  # user_key, group_id, blocked_key, created_at, updated_at, deleted

    def test_unblock_tombstone(self):
        with _patch_client() as mock_client:
            ch.unblock_user_in_group("alice", "g1", "bob")
            mock_client.command.assert_called_once()
            sql = mock_client.command.call_args[0][0]
            assert "INSERT INTO group_blacklist" in sql
            assert "deleted = 0" in sql


# ---------------------------------------------------------------------------
# User Group Sharing
# ---------------------------------------------------------------------------


class TestUserGroupSharing:
    def test_set_sharing(self):
        with _patch_client() as mock_client:
            ch.set_user_group_sharing("alice", "g1", False)
            mock_client.insert.assert_called_once()

    def test_sharing_enabled_default_true(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            assert ch.is_sharing_enabled("alice", "g1") is True

    def test_sharing_enabled_explicit_false(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([(0,)])
            assert ch.is_sharing_enabled("alice", "g1") is False

    def test_sharing_enabled_explicit_true(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([(1,)])
            assert ch.is_sharing_enabled("alice", "g1") is True


# ---------------------------------------------------------------------------
# Discover Query
# ---------------------------------------------------------------------------


class TestReadDocumentsInGroups:
    def test_empty_groups(self):
        assert ch.read_documents_in_groups([], "alice", "posts") == []

    def test_discover_query(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [
                    ("doc-1", "bob", '{"text":"hello"}', ["test"], datetime(2026, 1, 1), "", "none", "", "bob"),
                ]
            )
            results = ch.read_documents_in_groups(
                group_ids=["g1"],
                member_key="alice",
                service="posts",
            )
            assert len(results) == 1
            assert results[0]["doc_id"] == "doc-1"
            assert results[0]["author_key"] == "bob"
            # Verify blacklist filter is author-controlled (author blocks reader)
            mock_client.query.assert_called_once()
            sql = mock_client.query.call_args[0][0]
            assert "user_key = p.author_key" in sql
            assert "blocked_key = %(member_key)s" in sql
            # user-wide blacklist: dedup-then-filter anti-join (latest row
            # wins, tombstones included, then deleted = 0) — a raw
            # `deleted = 0` join would keep matching the stale pre-unblock
            # row until a background merge
            ub_part = sql[sql.index("LEFT ANTI JOIN (SELECT user_key, blocked_key") : sql.index(") ub ")]
            assert "FROM user_blacklist" in ub_part
            assert "rn = 1 AND deleted = 0" in ub_part
            # per-group blacklist: the author's content in the group is
            # hidden from the blocked member (one-directional)
            gb_part = sql[sql.index("LEFT ANTI JOIN (SELECT user_key, group_id, blocked_key") : sql.index(") gb ")]
            assert "FROM group_blacklist" in gb_part
            assert "rn = 1 AND deleted = 0" in gb_part
            assert "gb.group_id = pg.group_id" in sql
            assert "gb.blocked_key = %(member_key)s" in sql
            # sharing toggle: the author's content is hidden from members
            # when sharing is off, but the author's own reads are exempt
            ugs_part = sql[
                sql.index("LEFT ANTI JOIN (SELECT user_key, group_id, sharing_enabled") : sql.index(") ugs ")
            ]
            assert "FROM user_group_sharing" in ugs_part
            assert "rn = 1 AND deleted = 0" in ugs_part
            assert "ugs.sharing_enabled = 0" in sql
            assert "p.author_key != %(member_key)s" in sql
            # Verify hidden docs exclusion — dedup-then-filter anti-join
            # (latest row per (group_id, doc_id) wins, tombstones included,
            # then deleted = 0). A raw `deleted = 0` join would keep matching
            # the stale hide row after a restore (tombstone) until a merge.
            hd_part = sql[sql.index("LEFT ANTI JOIN (SELECT group_id, doc_id FROM") : sql.index(") hd ")]
            assert "FROM group_hidden_docs" in hd_part
            assert "rn = 1 AND deleted = 0" in hd_part
            assert "hd.doc_id = p.doc_id" in sql
            assert "hd.group_id = pg.group_id" in sql


# ---------------------------------------------------------------------------
# Read by doc_id
# ---------------------------------------------------------------------------


class TestReadDocumentById:
    def test_found(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [
                    ("doc-1", "bob", '{"text":"hello"}', ["tag1"], datetime(2026, 1, 1), "", "none", "", "bob"),
                ]
            )
            doc = ch.read_document_by_id("doc-1", "alice", "posts")
            assert doc["doc_id"] == "doc-1"
            assert doc["author_key"] == "bob"
            assert doc["body"]["text"] == "hello"

    def test_single_read_preserves_group_uploader_audit(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [
                    (
                        "group-doc",
                        "node/groups/users/alice/team",
                        '{"text":"hello"}',
                        [],
                        datetime(2026, 1, 1),
                        "",
                        "none",
                        "",
                        "bob",
                    ),
                ]
            )
            doc = ch.read_document_by_id("group-doc", "alice", "posts", authenticated=True)
            assert doc["posted_by"] == "bob"
            assert "p.posted_by" in mock_client.query.call_args.args[0]

    def test_not_found(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            assert ch.read_document_by_id("doc-1", "alice", "posts") is None

    def test_anon_read_includes_the_anyone_class(self):
        """The read-by-id must include the `anyone` principal-class row (D58) —
        otherwise anon (reader = "anon") can't read a public (discover) post by
        id: the discover group's public member is the `anyone` class (the legacy
        `anon` row was renamed), so a literal `member_key = "anon"` join 404s.
        That is the watch page's post read."""
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            ch.read_document_by_id("doc-1", "anon", "posts")
            params = mock_client.query.call_args[0][1]
            allowed_keys = [params[f"key{i}"] for i in range(len(params) - 3)]
            # The reader's own key + the `anyone` class.
            assert "anon" in allowed_keys
            assert "anyone" in allowed_keys
            # Anon is not a real user — the `authenticated` class must NOT be
            # included (it would let anon read signed-in-only groups).
            assert "authenticated" not in allowed_keys

    def test_authenticated_read_includes_the_authenticated_class(self):
        """A real user's read-by-id includes BOTH the `anyone` and
        `authenticated` principal-class rows (D58) — a real user reads public
        groups via `anyone` AND signed-in-only groups via `authenticated`."""
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            ch.read_document_by_id("doc-1", "alice", "posts", authenticated=True)
            params = mock_client.query.call_args[0][1]
            allowed_keys = [params[f"key{i}"] for i in range(len(params) - 3)]
            assert "alice" in allowed_keys
            assert "anyone" in allowed_keys
            assert "authenticated" in allowed_keys


# ---------------------------------------------------------------------------
# Groups: manages
# ---------------------------------------------------------------------------


class TestGetGroupsManages:
    def test_has_manage(self):
        with _patch_client() as mock_client:
            mock_client.query.side_effect = [
                _mock_result_rows(
                    [
                        (
                            "g1",
                            "open",
                            '[{"name": "admin", "services": ["*"], "permissions": ["readAll", "manageRoles"]}]',
                            1,
                            "admin",
                        )
                    ]
                ),
                _mock_result_rows(
                    [
                        ("g1", 5),
                    ]
                ),
            ]
            groups = ch.get_groups_manages("alice")
            assert len(groups) == 1
            assert groups[0]["group_id"] == "g1"
            assert groups[0]["member_count"] == 5
            assert groups[0]["discoverable"] is True

    def test_no_manage(self):
        with _patch_client() as mock_client:
            mock_client.query.side_effect = [
                _mock_result_rows(
                    [("g1", "open", '[{"name": "admin", "services": ["*"], "permissions": ["readAll"]}]', 1, "admin")]
                ),
                _mock_result_rows([]),
            ]
            groups = ch.get_groups_manages("alice")
            assert len(groups) == 0

    def test_empty(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            groups = ch.get_groups_manages("alice")
            assert len(groups) == 0

    def test_legacy_dict_format(self):
        """Backward compat: old dict-style roles still work."""
        with _patch_client() as mock_client:
            mock_client.query.side_effect = [
                _mock_result_rows([("g1", "open", '{"admin": {"permissions": ["manageRoles"]}}', 1, "admin")]),
                _mock_result_rows(
                    [("g1", 3)],
                ),
            ]
            groups = ch.get_groups_manages("alice")
            assert len(groups) == 1
            assert groups[0]["group_id"] == "g1"
            assert groups[0]["member_count"] == 3


# ---------------------------------------------------------------------------
# Provider service contracts
# ---------------------------------------------------------------------------


class TestProviderServiceContracts:
    def test_add(self):
        with _patch_client():
            result = ch.add_provider_service_contract("provider1", "myapp.com")
            assert result["provider_key"] == "provider1"
            assert result["allowed_origin"] == "myapp.com"

    def test_get(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([("myapp.com",)])
            contracts = ch.get_provider_service_contracts("provider1")
            assert len(contracts) == 1
            assert contracts[0]["allowed_origin"] == "myapp.com"

    def test_is_allowed_true(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([(1,)])
            assert ch.is_provider_origin_allowed("provider1", "myapp.com") is True

    def test_is_allowed_false(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([(0,)])
            assert ch.is_provider_origin_allowed("provider1", "evil.com") is False

    def test_revoke(self):
        with _patch_client() as mock_client:
            ch.revoke_provider_service_contract("provider1", "myapp.com")
            mock_client.command.assert_called_once()


# ---------------------------------------------------------------------------
# Media resolution
# ---------------------------------------------------------------------------


class TestResolveMediaUrls:
    def test_no_media_refs(self):
        body = {"text": "hello"}
        assert ch.resolve_media_urls(body, "alice") == body

    def test_resolve_media(self):
        body = {"text": "hello", "media_refs": ["img-1"]}
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [
                    (
                        "img-1",
                        '{"url":"http://example.com/img.png","mime_type":"image/png","filename":"img.png","size_bytes":1024}',
                        "media_metadata",
                    ),
                ]
            )
            result = ch.resolve_media_urls(body, "alice")
            assert len(result["media_refs"]) == 1
            assert result["media_refs"][0]["read_url"] == "http://example.com/img.png"

    def test_resolve_multiple_refs(self):
        body = {"text": "hello", "media_refs": ["img-1", "img-2"]}
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [
                    (
                        "img-1",
                        '{"url":"http://a.png","mime_type":"image/png","filename":"a.png","size_bytes":100}',
                        "media_metadata",
                    ),
                    (
                        "img-2",
                        '{"url":"http://b.jpg","mime_type":"image/jpeg","filename":"b.jpg","size_bytes":200}',
                        "public_media",
                    ),
                ]
            )
            result = ch.resolve_media_urls(body, "alice")
            assert len(result["media_refs"]) == 2
            assert result["media_refs"][0]["read_url"] == "http://a.png"
            assert result["media_refs"][1]["read_url"] == "http://b.jpg"

    def test_resolve_media_presigns_fresh_url_from_object_key(self):
        """A media doc carrying an object_key gets a FRESH presigned read_url
        on every read (document-typing: the document never stores a live
        URL) — the stored url, if any, is stale and must not be served."""
        body = {"text": "hello", "media_refs": ["img-1"]}
        with _patch_client() as mock_client, patch.object(ch, "get_s3_signing_client") as mock_signing:
            mock_client.query.return_value = _mock_result_rows(
                [
                    (
                        "img-1",
                        '{"url":"http://stale.example/img.png","object_key":"alice/img.png","mime_type":"image/png","filename":"img.png","size_bytes":100}',
                        "media_metadata",
                    ),
                ]
            )
            signing = MagicMock()
            signing.generate_presigned_url.return_value = "http://minio/alice/img.png?sig=fresh"
            mock_signing.return_value = signing
            result = ch.resolve_media_urls(body, "alice")
            ref = result["media_refs"][0]
            assert ref["read_url"] == "http://minio/alice/img.png?sig=fresh"
            assert ref["object_key"] == "alice/img.png"
            # The resolved ref carries the doc_id (the app keys its media
            # map on it) and the REAL object key (not the doc_id).
            assert ref["doc_id"] == "img-1"
            signing.generate_presigned_url.assert_called_once()

    def test_resolve_media_no_object_key_falls_back_to_stored_url(self):
        """Legacy media docs (no object_key) fall back to the stored url."""
        body = {"text": "hello", "media_refs": ["img-1"]}
        with _patch_client() as mock_client, patch.object(ch, "get_s3_signing_client") as mock_signing:
            mock_client.query.return_value = _mock_result_rows(
                [
                    (
                        "img-1",
                        '{"url":"http://legacy.example/img.png","mime_type":"image/png"}',
                        "media_metadata",
                    ),
                ]
            )
            result = ch.resolve_media_urls(body, "alice")
            assert result["media_refs"][0]["read_url"] == "http://legacy.example/img.png"
            assert result["media_refs"][0]["object_key"] is None
            mock_signing.assert_not_called()

    def test_resolve_media_carries_dimensions_and_thumbnail(self):
        """The read path carries width/height/duration + a presigned
        thumbnail_url (from thumbnail_object_key) so the client renders at the
        media's natural aspect ratio instead of a 1:1 crop. Legacy media (no
        object_key, no dims) still falls back to the stored url with None dims
        (the client measures on load as a fallback)."""
        body = {"text": "hello", "media_refs": ["vid-1", "legacy-1"]}
        with _patch_client() as mock_client, patch.object(ch, "get_s3_signing_client") as mock_signing:
            mock_client.query.return_value = _mock_result_rows(
                [
                    (
                        "vid-1",
                        '{"object_key":"alice/vid.mp4","thumbnail_object_key":"alice/vid-poster.jpg","mime_type":"video/mp4","width":1920,"height":1080,"duration_seconds":42.5}',
                        "media_metadata",
                    ),
                    (
                        "legacy-1",
                        '{"url":"http://legacy.example/img.png","mime_type":"image/png"}',
                        "media_metadata",
                    ),
                ]
            )
            signing = MagicMock()
            signing.generate_presigned_url.side_effect = lambda method, Params=None, ExpiresIn=None: (
                f"http://minio/{Params['Key']}?sig=fresh"
            )
            mock_signing.return_value = signing
            result = ch.resolve_media_urls(body, "alice")
            refs = result["media_refs"]
            # New media: dimensions + duration + presigned thumbnail carried.
            assert refs[0]["width"] == 1920
            assert refs[0]["height"] == 1080
            assert refs[0]["duration_seconds"] == 42.5
            assert refs[0]["read_url"] == "http://minio/alice/vid.mp4?sig=fresh"
            assert refs[0]["thumbnail_url"] == "http://minio/alice/vid-poster.jpg?sig=fresh"
            # Legacy media: stored-url fallback, dims are None.
            assert refs[1]["read_url"] == "http://legacy.example/img.png"
            assert refs[1]["width"] is None
            assert refs[1]["height"] is None
            assert refs[1]["duration_seconds"] is None
            assert refs[1]["thumbnail_url"] is None
            # Only the media + its thumbnail object keys got presigned (2 calls);
            # the legacy media has no object_key.
            assert signing.generate_presigned_url.call_count == 2

    def test_resolve_media_carries_transcoding_settings_without_manifest_url(self):
        """The read path carries the media doc's transcoding_settings into the
        resolved ref (the feed's hls.js player picks on status/variants) — but
        NEVER the read-minted manifest_url: a sig minted for one reader must
        not ride the read to another (the endpoint's mint pass mints a fresh
        per-reader sig)."""
        body = {"text": "hello", "media_refs": ["vid-1", "img-1"]}
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [
                    (
                        "vid-1",
                        '{"object_key":"alice/vid.mp4","mime_type":"video/mp4","transcoding_settings":{"enabled":true,"status":"done","variants":[{"height":360,"width":640}],"manifest_url":"/v3/media/hls/manifest?doc_id=stale&sig=stale"}}',
                        "media_metadata",
                    ),
                    (
                        "img-1",
                        '{"object_key":"alice/img.png","mime_type":"image/png"}',
                        "media_metadata",
                    ),
                ]
            )
            result = ch.resolve_media_urls(body, "alice")
            refs = {r["doc_id"]: r for r in result["media_refs"]}
            # Transcoded video: settings carried, the stale manifest_url stripped.
            ts = refs["vid-1"]["transcoding_settings"]
            assert ts["enabled"] is True
            assert ts["status"] == "done"
            assert ts["variants"] == [{"height": 360, "width": 640}]
            assert "manifest_url" not in ts
            # Plain image: no settings.
            assert refs["img-1"]["transcoding_settings"] is None

    def test_resolve_media_dedups_to_latest_version(self):
        """`documents` is a ReplacingMergeTree: a transcoded media doc has
        several live rows (created → processing → done) until a background
        merge. The resolution query must dedup to the latest version —
        otherwise the read serves an arbitrary row (a stale `processing`
        row drops the transcoding_settings + the minted manifest_url, and
        the feed falls back to the raw MP4)."""
        body = {"text": "hello", "media_refs": ["vid-1"]}
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [
                    (
                        "vid-1",
                        '{"object_key":"alice/vid.mp4","mime_type":"video/mp4","transcoding_settings":{"enabled":true,"status":"done","variants":[{"height":360,"width":640}]}}',
                        "media_metadata",
                    ),
                ]
            )
            ch.resolve_media_urls(body, "alice")
        sql = mock_client.query.call_args[0][0]
        assert "row_number() OVER (PARTITION BY doc_id, author_key ORDER BY updated_at DESC)" in sql
        assert "WHERE rn = 1" in sql


class TestResolvePinnedAdsServiceAgnostic:
    def test_no_collection_filter_on_the_ad_target(self):
        """D75 — the node does NOT vet the pinned ad's collection. The ad is
        whatever doc `ad_target` references (I3-checked by the ad's group
        membership); "an ad is a post" is a web10-social shape, not a protocol
        rule. A non-social app can pin an ad that is any doc it references."""
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            ch.resolve_pinned_ads([{"ad_mode": "pinned", "ad_target": "ad-1"}], "bob")
            sql = mock_client.query.call_args[0][0]
            # The collection filter is gone — the ad target is not vetted.
            assert "collection_name = 'posts'" not in sql
            # The I3 boundary is still there: the ad is served only if the
            # reader is a member of the ad's group.
            assert "FROM group_members WHERE member_key = %(reader)s" in sql
            assert "PARTITION BY group_id, member_key ORDER BY updated_at DESC, deleted DESC" in sql
            assert "gm.rn = 1" in sql
            assert "ad.deleted = 0" in sql
            # The dedup (latest version of the ad doc) is still there.
            assert "row_number() OVER" in sql


class TestCanReadCarrierPost:
    @pytest.fixture(autouse=True)
    def scalar_gate_fixture(self, monkeypatch):
        # These carrier-shape tests stub can_read_group, not metadata tables.
        monkeypatch.setattr(settings, "READABLE_RESOLUTION_MODE", "per-group")

    def test_true_when_reader_can_read_a_carrier_post_group(self):
        """D68 — the cross-user feed path: a post (by the media's author)
        carries the media doc and the reader can read one of the post's
        groups. Readability is the D58 effective-role gate (`can_read_group`)
        — the SAME predicate the read path uses, so a public board's reader
        (not a member; reads through the group's `anyone` grant) passes."""
        with _patch_client() as mock_client:
            mock_client.query.side_effect = [
                _mock_result_rows([("post-1", "alice", "posts", "api.web10.app/groups/web10/discover")]),
                _mock_result_rows([("post-1",)]),
            ]
            with patch.object(ch, "can_read_group", return_value=True) as crg:
                assert ch.can_read_carrier_post("media-1", "alice", "bob") is True
        sql = mock_client.query.call_args_list[0].args[0]
        params = mock_client.query.call_args_list[0].args[1]
        # D75 — service-agnostic: the node does NOT vet the carrier's
        # collection (any doc that carries the media in a readable group
        # grants the stream). "A carrier is a post" is a web10-social shape,
        # not a protocol rule.
        assert "collection_name = 'posts'" not in sql
        # The server-set uploader, not the carrier's group identity, owns media.
        assert "coalesce(nullIf(p.posted_by, ''), p.author_key) = %(author)s" in sql
        assert "has(JSONExtractArrayRaw(p.body, 'media_refs'), %(media)s)" in sql
        # The house dedup pattern (latest version of the carrier doc).
        assert "row_number() OVER" in sql
        # The reader is NOT a SQL parameter anymore — readability is decided
        # by the effective-role gate in Python (the D58 model), not a
        # group_members JOIN (the pre-D58 model that 403'd anon).
        assert params == {"media": '"media-1"', "author": "alice"}
        assert "group_members" not in sql
        crg.assert_called_once_with("api.web10.app/groups/web10/discover", "bob", "posts", False)
        boundary = mock_client.query.call_args_list[1].args[0]
        assert "group_hidden_docs" in boundary and "user_group_sharing" in boundary

    def test_false_when_no_carrier_post(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            with patch.object(ch, "can_read_group") as crg:
                assert ch.can_read_carrier_post("media-1", "alice", "bob") is False
            crg.assert_not_called()

    def test_false_when_reader_cannot_read_the_carrier_group(self):
        """I3 at the stream layer: the carrier exists, but the reader's
        effective role grants no read on its group → no stream."""
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [("post-1", "alice", "posts", "api.web10.app/groups/web10/private")]
            )
            with patch.object(ch, "can_read_group", return_value=False):
                assert ch.can_read_carrier_post("media-1", "alice", "bob") is False

    def test_anon_reads_through_the_effective_role_gate(self):
        """The marketing /trending bug — `anon` (no token) reads the public
        board through the group's `anyone` grant, not a membership row (the
        D58 backfill renamed the board's `anon` row to `anyone`). The carrier
        check must hand `anon` to the same gate the read path uses, with
        authenticated=False (the sig's mint-time flag)."""
        with _patch_client() as mock_client:
            mock_client.query.side_effect = [
                _mock_result_rows([("post-1", "alice", "posts", "api.web10.app/groups/web10/discover")]),
                _mock_result_rows([("post-1",)]),
            ]
            with patch.object(ch, "can_read_group", return_value=True) as crg:
                assert ch.can_read_carrier_post("media-1", "alice", "anon", False) is True
        crg.assert_called_once_with("api.web10.app/groups/web10/discover", "anon", "posts", False)


class TestResolveMinioTypes:
    def test_no_minio_types_unchanged(self):
        body = {"text": "hello", "age": {"type": "number", "value": 5}}
        with patch.object(ch, "get_s3_signing_client") as mock_signing:
            result = ch.resolve_minio_types(body, "alice")
            assert result == body
            mock_signing.assert_not_called()

    def test_resolves_minio_type(self):
        body = {"image": {"type": "minio", "value": "alice/cat.png"}}
        with patch.object(ch, "get_s3_signing_client") as mock_signing:
            mock_client = MagicMock()
            mock_client.generate_presigned_url.return_value = "http://minio/alice/cat.png?sig=abc"
            mock_signing.return_value = mock_client
            result = ch.resolve_minio_types(body, "alice")
            # type + value are kept, a fresh presigned url is added
            assert result["image"]["type"] == "minio"
            assert result["image"]["value"] == "alice/cat.png"
            assert result["image"]["url"] == "http://minio/alice/cat.png?sig=abc"
            # the input body is not mutated
            assert "url" not in body["image"]
            mock_client.generate_presigned_url.assert_called_once()

    def test_resolves_nested_and_array_minio_types(self):
        body = {
            "cat": {"type": "text", "value": "henry"},
            "cat-vids": [
                {"type": "minio", "value": "alice/henry.mp4"},
                {"type": "minio", "value": "alice/henry2.mp4"},
            ],
            "nested": {"deep": {"pic": {"type": "minio", "value": "alice/pic.jpg"}}},
        }
        with patch.object(ch, "get_s3_signing_client") as mock_signing:
            mock_client = MagicMock()
            mock_client.generate_presigned_url.side_effect = lambda *a, **k: f"http://minio/{k['Params']['Key']}?sig=x"
            mock_signing.return_value = mock_client
            result = ch.resolve_minio_types(body, "alice")
            assert result["cat-vids"][0]["url"] == "http://minio/alice/henry.mp4?sig=x"
            assert result["cat-vids"][1]["url"] == "http://minio/alice/henry2.mp4?sig=x"
            assert result["nested"]["deep"]["pic"]["url"] == "http://minio/alice/pic.jpg?sig=x"
            # non-minio types are left alone
            assert result["cat"] == {"type": "text", "value": "henry"}

    def test_resolve_media_urls_in_docs_resolves_minio(self):
        docs = [
            {"doc_id": "d1", "author_key": "alice", "body": {"image": {"type": "minio", "value": "alice/a.png"}}},
            {"doc_id": "d2", "author_key": "alice", "body": {"text": "no media"}},
        ]
        with patch.object(ch, "get_s3_signing_client") as mock_signing:
            mock_client = MagicMock()
            mock_client.generate_presigned_url.return_value = "http://minio/alice/a.png?sig=abc"
            mock_signing.return_value = mock_client
            result = ch.resolve_media_urls_in_docs(docs)
            assert result[0]["body"]["image"]["url"] == "http://minio/alice/a.png?sig=abc"
            # a doc with no minio types is passed through untouched
            assert result[1]["body"] == {"text": "no media"}
            # the input docs are not mutated
            assert "url" not in docs[0]["body"]["image"]


# ---------------------------------------------------------------------------
# Node stats
# ---------------------------------------------------------------------------


class TestNodeStats:
    def test_stats(self):
        with _patch_client() as mock_client:
            mock_client.query.side_effect = [
                _mock_result_rows([(42,)]),  # users
                _mock_result_rows([(100,)]),  # documents
                _mock_result_rows([(5,)]),  # groups
                _mock_result_rows([(3,)]),  # app_count
                _mock_result_rows([(1024,)]),  # storage (system.parts)
                _mock_result_rows([(256, 7, 40, 90, 120)]),  # visits, active users 1d/30d/90d/1y
            ]
            with patch("app.v3.services.clickhouse.total_s3_size", return_value=512):
                stats = ch.get_node_stats()
            assert stats["users"] == 42
            assert stats["documents"] == 100
            assert stats["groups"] == 5
            assert stats["app_count"] == 3
            assert stats["app_visits"] == 256
            assert stats["active_users"] == {"users_1d": 7, "users_30d": 40, "users_90d": 90, "users_1y": 120}
            assert stats["storage"] == 1536  # 1024 clickhouse + 512 s3
            assert "apps" not in stats  # per-app list moved to list_store_apps
            app_activity_sql = mock_client.query.call_args.args[0]
            assert "count() AS app_visits" in app_activity_sql
            assert app_activity_sql.endswith("FROM app_visits")
            assert mock_client.query.call_count == 6  # no second activity scan

    def test_stats_no_visits_no_storage(self):
        with _patch_client() as mock_client:
            mock_client.query.side_effect = [
                _mock_result_rows([(10,)]),  # users
                _mock_result_rows([(50,)]),  # documents
                _mock_result_rows([(2,)]),  # groups
                _mock_result_rows([(0,)]),  # app_count
                _mock_result_rows([(None,)]),  # storage — null
                _mock_result_rows([]),  # active_users — no rows
            ]
            with patch("app.v3.services.clickhouse.total_s3_size", return_value=0):
                stats = ch.get_node_stats()
            assert stats["users"] == 10
            assert stats["app_count"] == 0
            assert stats["app_visits"] == 0
            assert stats["active_users"] == {"users_1d": 0, "users_30d": 0, "users_90d": 0, "users_1y": 0}
            assert stats["storage"] == 0

    def test_stats_storage_exception(self):
        with _patch_client() as mock_client:
            mock_client.query.side_effect = [
                _mock_result_rows([(1,)]),  # users
                _mock_result_rows([(1,)]),  # documents
                _mock_result_rows([(1,)]),  # groups
                _mock_result_rows([(0,)]),  # app_count
                Exception("ClickHouse unavailable"),  # storage — error
                _mock_result_rows([(0, 0, 0, 0, 0)]),  # visits and active users
            ]
            with patch("app.v3.services.clickhouse.total_s3_size", return_value=256):
                stats = ch.get_node_stats()
            assert stats["users"] == 1
            assert stats["storage"] == 256  # S3 bytes survive CH failure

    def test_stats_s3_exception(self):
        with _patch_client() as mock_client:
            mock_client.query.side_effect = [
                _mock_result_rows([(1,)]),  # users
                _mock_result_rows([(1,)]),  # documents
                _mock_result_rows([(1,)]),  # groups
                _mock_result_rows([(0,)]),  # app_count
                _mock_result_rows([(2048,)]),  # storage
                _mock_result_rows([(0, 0, 0, 0, 0)]),  # visits and active users
            ]
            with patch("app.v3.services.clickhouse.total_s3_size", side_effect=Exception("S3 down")):
                stats = ch.get_node_stats()
            assert stats["users"] == 1
            assert stats["storage"] == 2048  # CH bytes survive S3 failure


# ---------------------------------------------------------------------------
# Users
# ---------------------------------------------------------------------------


class TestCreateUser:
    def test_create(self):
        with _patch_client() as mock_client:
            # query 1: existing-user count (0 = new); query 2: get_group
            # (empty = group missing, so the contract is created first).
            mock_client.query.side_effect = [
                _mock_result_rows([(0,)]),
                _mock_result_rows([]),
            ]
            result = ch.create_user("alice", "hash123", phone="+1234")
            assert result["username"] == "alice"
            # inserts: users row, then the discover-group auto-enrollment
            # (group contract + membership).
            insert_tables = [c[0][0] for c in mock_client.insert.call_args_list]
            assert "users" in insert_tables
            assert "group_members" in insert_tables
            # the membership row enrolls the new user in the discover group
            member_insert = next(c for c in mock_client.insert.call_args_list if c[0][0] == "group_members")
            row = member_insert[0][1][0]
            assert row[0] == ch.DISCOVER_GROUP_ID
            assert row[1] == "alice"
            assert row[2] == "member"

    def test_create_group_already_exists(self):
        with _patch_client() as mock_client:
            # group contract already present (boot pass ran) — no re-create.
            group_row = (
                ch.DISCOVER_GROUP_ID,
                "[]",
                "open",
                0,
                [],
                "hidden",
                datetime(2026, 1, 1),
                datetime(2026, 1, 1),
            )
            mock_client.query.side_effect = [
                _mock_result_rows([(0,)]),
                _mock_result_rows([group_row]),
            ]
            ch.create_user("alice", "hash123")
            insert_tables = [c[0][0] for c in mock_client.insert.call_args_list]
            assert "group_contracts" not in insert_tables  # not re-created
            assert "group_members" in insert_tables  # still enrolled

    def test_duplicate(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([(1,)])
            assert ch.create_user("alice", "hash123") is None
            mock_client.insert.assert_not_called()


class TestListUsers:
    def test_list(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([("alice",), ("bob",)])
            users = ch.list_users()
            assert users == [{"username": "alice"}, {"username": "bob"}]

    def test_empty(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            assert ch.list_users() == []


class TestGetGroupMemberKeys:
    def test_keys(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([("anon",), ("alice",)])
            assert ch.get_group_member_keys("g") == ["anon", "alice"]

    def test_empty(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            assert ch.get_group_member_keys("g") == []


class TestListDiscoverableGroups:
    """The directory's source query — discoverable groups only (D53)."""

    def test_lists_discoverable(self):
        with _patch_client() as mock_client:
            # The page's order comes from the first read, its contracts from the second.
            mock_client.query.side_effect = [
                _mock_result_rows([("web10.app/groups/alice/jazz",), ("web10.app/groups/bob/chess",)]),
                _mock_result_rows(
                    [
                        ("web10.app/groups/bob/chess", "request", "[]", datetime(2026, 1, 2)),
                        (
                            "web10.app/groups/alice/jazz",
                            "open",
                            '[{"name": "member", "permissions": ["readAll"]}]',
                            datetime(2026, 1, 1),
                        ),
                    ]
                ),
            ]
            result = ch.list_discoverable_groups()
            assert [g["group_id"] for g in result] == [
                "web10.app/groups/alice/jazz",
                "web10.app/groups/bob/chess",
            ]
            assert result[0]["join_policy"] == "open"
            assert result[0]["roles"][0]["name"] == "member"
            # both reads leave out a group that is no longer listed
            picking, details = (call.args[0] for call in mock_client.query.call_args_list)
            assert "argMax(discoverable, (updated_at, deleted)) = 1" in picking
            assert "WHERE deleted = 0 AND discoverable = 1" in details

    def test_empty(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            assert ch.list_discoverable_groups() == []

    def test_sorts_canonical_creation_or_current_membership_before_limit(self):
        for sort, order in [
            ("newest", "gc.made DESC, gc.group_id"),
            ("popular", "coalesce(mc.cnt, 0) DESC, gc.group_id"),
        ]:
            with _patch_client() as mock_client:
                mock_client.query.return_value = _mock_result_rows([])
                ch.list_discoverable_groups(limit=2, offset=3, sort=sort)
                sql, params = mock_client.query.call_args.args
                assert f"ORDER BY {order} LIMIT" in sql
                assert "argMax(deleted, (updated_at, deleted)) = 0" in sql
                assert "argMax(created_at, (updated_at, deleted)) AS made" in sql
                assert params == {"limit": 2, "offset": 3}
                if sort == "popular":
                    assert "GROUP BY group_id, member_key HAVING argMax(deleted, (updated_at, deleted)) = 0" in sql


class TestMigrateDiscoverableDefaultFlip:
    """The one-time, sentinel-gated backfill (D53 amendment).

    Groups created under the earlier discoverable-by-default rule carry
    ``discoverable = 1``; the amendment delists them. Runs exactly once
    (a node_config sentinel marks completion).
    """

    def test_skips_when_sentinel_present(self):
        # Sentinel row exists → the migration is a no-op (no delist, no insert).
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([(1,)])
            ch._migrate_discoverable_default_flip()
            mock_client.command.assert_not_called()
            mock_client.insert.assert_not_called()

    def test_delists_and_sets_sentinel_when_absent(self):
        # No sentinel → the delist command runs and the sentinel is set.
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            ch._migrate_discoverable_default_flip()
            # the delist is an INSERT...SELECT command
            mock_client.command.assert_called_once()
            # the sentinel is written to node_config
            insert_table, insert_rows, insert_kwargs = (
                mock_client.insert.call_args[0][0],
                mock_client.insert.call_args[0][1],
                mock_client.insert.call_args[1],
            )
            assert insert_table == "node_config"
            assert insert_rows[0][0] == ch._DISCOVERABLE_FLIP_SENTINEL
            assert "config_id" in insert_kwargs["column_names"]

    def test_delist_query_filters_discoverable_1(self):
        # The delist only touches live groups currently listed (discoverable = 1).
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            ch._migrate_discoverable_default_flip()
            sql = mock_client.command.call_args[0][0]
            assert "discoverable = 1" in sql
            assert "deleted = 0" in sql
            # it appends a discoverable = 0 row (delist), never deletes
            assert ", 0, created_at, now64(6), 0" in sql


class TestMigrateD58RoleShape:
    """The one-time, sentinel-gated backfill (D58). Re-shapes pre-existing
    group roles from the legacy flat shape to the per-service map. Decoupled
    from the gates (the API normalizes both shapes on read) — cleanup only."""

    def test_transform_role_new_shape_passthrough(self):
        role = {"name": "member", "permissions": {"posts": ["readAll"]}}
        assert ch._transform_role(role) == role

    def test_transform_role_legacy_fans_out(self):
        role = {"name": "member", "services": ["posts", "comments"], "permissions": ["readAll", "create"]}
        assert ch._transform_role(role) == {
            "name": "member",
            "permissions": {"posts": ["readAll", "create"], "comments": ["readAll", "create"]},
        }

    def test_transform_role_legacy_no_services_defaults_wildcard(self):
        role = {"name": "owner", "permissions": ["readAll", "create"]}
        assert ch._transform_role(role) == {
            "name": "owner",
            "permissions": {"*": ["readAll", "create"]},
        }

    def test_skips_when_sentinel_present(self):
        # Sentinel row exists → no-op (no group fetch, no insert).
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([(1,)])
            ch._migrate_d58_role_shape()
            mock_client.insert.assert_not_called()

    def test_reshapes_legacy_groups_and_sets_sentinel(self):
        # No sentinel → legacy-shape groups are re-shaped (insert), sentinel set.
        legacy_roles = '[{"name":"member","services":["posts"],"permissions":["readAll"]}]'
        group_rows = [("g1", legacy_roles, "open", 0, "2026-01-01T00:00:00")]
        with _patch_client() as mock_client:
            # query #1 = sentinel check (absent), query #2 = the group fetch,
            # query #3 = get_group_member(anon) → no anon row (rename no-op).
            mock_client.query.side_effect = [
                _mock_result_rows([]),
                _mock_result_rows(group_rows),
                _mock_result_rows([]),
            ]
            ch._migrate_d58_role_shape()
            inserts = mock_client.insert.call_args_list
            # one group_contracts row (the re-shaped roles) + one node_config sentinel.
            tables = [c[0][0] for c in inserts]
            assert "group_contracts" in tables
            assert "node_config" in tables
            # the re-shaped role is the per-service map.
            gc_insert = next(c for c in inserts if c[0][0] == "group_contracts")
            new_roles_json = gc_insert[0][1][0][1]
            assert '"posts": ["readAll"]' in new_roles_json
            assert "services" not in new_roles_json

    def test_skips_new_shape_groups(self):
        # No sentinel, but the group is already in the new shape → no rewrite
        # (only the sentinel is written).
        new_roles = '[{"name":"member","permissions":{"posts":["readAll"]}}]'
        group_rows = [("g1", new_roles, "open", 0, "2026-01-01T00:00:00")]
        with _patch_client() as mock_client:
            mock_client.query.side_effect = [
                _mock_result_rows([]),  # sentinel absent
                _mock_result_rows(group_rows),  # group fetch
                _mock_result_rows([]),  # get_group_member(anon) → no anon row
            ]
            ch._migrate_d58_role_shape()
            inserts = mock_client.insert.call_args_list
            tables = [c[0][0] for c in inserts]
            # only the sentinel — no group_contracts rewrite.
            assert tables == ["node_config"]

    def test_renames_discover_anon_to_anyone(self):
        # No sentinel, no legacy groups, but the discover board has an `anon`
        # member row → it's renamed to `anyone` (role carried over) and the
        # anon row is tombstoned.
        with _patch_client() as mock_client:
            mock_client.query.side_effect = [
                _mock_result_rows([]),  # sentinel absent
                _mock_result_rows([]),  # group fetch → no groups
                _mock_result_rows([("anon", "member", datetime(2026, 1, 1))]),  # anon exists
                _mock_result_rows([]),  # get_group_member(anyone) → not yet
            ]
            ch._migrate_d58_role_shape()
            # the anyone row is added, carrying the anon row's role.
            member_inserts = [c for c in mock_client.insert.call_args_list if c[0][0] == "group_members"]
            assert len(member_inserts) == 1
            row = member_inserts[0][0][1][0]
            assert row[0] == ch.DISCOVER_GROUP_ID
            assert row[1] == "anyone"
            assert row[2] == "member"
            # the anon row is tombstoned (an INSERT...SELECT with deleted = 1).
            mock_client.command.assert_called_once()
            sql, params = mock_client.command.call_args[0]
            assert "deleted" in sql
            assert params["member_key"] == "anon"
            assert params["group_id"] == ch.DISCOVER_GROUP_ID
            # the sentinel is still written.
            tables = [c[0][0] for c in mock_client.insert.call_args_list]
            assert "node_config" in tables

    def test_rename_noop_when_no_anon_row(self):
        # No sentinel, no legacy groups, no anon row → only the sentinel is
        # written (no member insert, no tombstone command).
        with _patch_client() as mock_client:
            mock_client.query.side_effect = [
                _mock_result_rows([]),  # sentinel absent
                _mock_result_rows([]),  # group fetch → no groups
                _mock_result_rows([]),  # get_group_member(anon) → no anon row
            ]
            ch._migrate_d58_role_shape()
            member_inserts = [c for c in mock_client.insert.call_args_list if c[0][0] == "group_members"]
            assert member_inserts == []
            mock_client.command.assert_not_called()
            tables = [c[0][0] for c in mock_client.insert.call_args_list]
            assert tables == ["node_config"]


class TestEnsureDiscoverGroup:
    """The node-default universal public board (KB: social-contracts.md §1)."""

    def test_creates_group_anyone_and_backfills(self):
        with _patch_client() as mock_client:
            # query sequence: get_group (missing), get_group (heal check,
            # still missing in the mock), member keys (empty),
            # list_users (two pre-existing accounts).
            mock_client.query.side_effect = [
                _mock_result_rows([]),  # get_group → missing (create)
                _mock_result_rows([]),  # get_group → missing (heal no-op)
                _mock_result_rows([]),  # get_group_member_keys → nobody yet
                _mock_result_rows([("alice",), ("bob",)]),  # list_users
            ]
            ch.ensure_discover_group()
            insert_tables = [c[0][0] for c in mock_client.insert.call_args_list]
            # group contract created once
            assert insert_tables.count("group_contracts") == 1
            # the discover group is NOT discoverable (a board, not a directory
            # entry) — discoverable is the 4th value in the named insert.
            contract_insert = next(c for c in mock_client.insert.call_args_list if c[0][0] == "group_contracts")
            assert contract_insert[0][1][0][3] == 0
            # anyone + both users enrolled
            member_rows = [c[0][1][0] for c in mock_client.insert.call_args_list if c[0][0] == "group_members"]
            enrolled = {r[1] for r in member_rows}
            assert enrolled == {"anyone", "alice", "bob"}

    def test_idempotent_when_populated(self):
        with _patch_client() as mock_client:
            group_row = (
                ch.DISCOVER_GROUP_ID,
                "[]",
                "open",
                0,
                datetime(2026, 1, 1),
                datetime(2026, 1, 1),
            )
            # get_group → exists; get_group (heal check) → exists (empty
            # roles → no-op); member keys → anyone + alice already in;
            # list_users → alice (already a member, no re-add).
            mock_client.query.side_effect = [
                _mock_result_rows([group_row]),
                _mock_result_rows([group_row]),
                _mock_result_rows([("anyone",), ("alice",)]),
                _mock_result_rows([("alice",)]),
            ]
            ch.ensure_discover_group()
            # nothing to do — no inserts at all
            mock_client.insert.assert_not_called()

    def test_backfills_only_missing_users(self):
        with _patch_client() as mock_client:
            group_row = (
                ch.DISCOVER_GROUP_ID,
                "[]",
                "open",
                0,
                [],
                "hidden",
                datetime(2026, 1, 1),
                datetime(2026, 1, 1),
            )
            # group exists; get_group (heal check) → exists (empty roles →
            # no-op); anyone + alice already members; bob is new.
            mock_client.query.side_effect = [
                _mock_result_rows([group_row]),
                _mock_result_rows([group_row]),
                _mock_result_rows([("anyone",), ("alice",)]),
                _mock_result_rows([("alice",), ("bob",)]),
            ]
            ch.ensure_discover_group()
            member_rows = [c[0][1][0] for c in mock_client.insert.call_args_list if c[0][0] == "group_members"]
            # only bob is added — anyone + alice are already members
            assert [r[1] for r in member_rows] == ["bob"]


class TestGetHiddenDocs:
    def test_lists_hidden_with_author(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [
                    (
                        "doc-1",
                        "admin1",
                        datetime(2026, 1, 2),
                        "alice",
                        '{"text":"bad post"}',
                        "posts",
                    ),
                ]
            )
            rows = ch.get_hidden_docs("g")
            assert rows[0]["doc_id"] == "doc-1"
            assert rows[0]["author_key"] == "alice"
            assert rows[0]["moderator_key"] == "admin1"
            assert rows[0]["body"]["text"] == "bad post"
            assert rows[0]["service"] == "posts"

    def test_filters_by_service(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            ch.get_hidden_docs("g", service="web10_ink_articles")
            sql, params = mock_client.query.call_args[0]
            assert "AND d.collection_name = %(service)s" in sql
            assert params == {"group_id": "g", "service": "web10_ink_articles"}

    def test_empty(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            assert ch.get_hidden_docs("g") == []


class TestGetUser:
    def test_found(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [("alice", "hash123", "+1234", 1, "a@b.com", 0, datetime(2026, 1, 1))]
            )
            user = ch.get_user("alice")
            assert user["username"] == "alice"
            assert user["phone_verified"] is True

    def test_not_found(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            assert ch.get_user("alice") is None


class TestAuthenticateUser:
    def test_correct(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [("alice", "$2b$12$hash123", "", 0, "", 0, datetime(2026, 1, 1))]
            )
            with patch("app.services.auth.verify_password", return_value=True):
                assert ch.authenticate_user("alice", "secret") is True

    def test_wrong(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [("alice", "$2b$12$hash123", "", 0, "", 0, datetime(2026, 1, 1))]
            )
            with patch("app.services.auth.verify_password", return_value=False):
                assert ch.authenticate_user("alice", "wrong") is False


class TestChangePassword:
    def test_change(self):
        with _patch_client() as mock_client:
            ch.change_password("alice", "new_hash")
            mock_client.command.assert_called_once()


class TestChangePhone:
    def test_change(self):
        with _patch_client() as mock_client:
            ch.change_phone("alice", "+999")
            mock_client.command.assert_called_once()


class TestSetEmail:
    def test_set(self):
        with _patch_client() as mock_client:
            ch.set_email("alice", "a@b.com")
            mock_client.command.assert_called_once()


class TestVerifyPhone:
    def test_verify(self):
        with _patch_client() as mock_client:
            ch.verify_phone("alice")
            mock_client.command.assert_called_once()


class TestUsersMutatorTimestampShape:
    """The users-table mutators must bind ``updated_at`` as a sub-second-precision
    STRING, not a datetime object.

    clickhouse-connect's ``command()`` parameter binding truncates a bound
    datetime to second precision. The users table is ``ReplacingMergeTree(
    updated_at)`` and reads dedup via ``ORDER BY updated_at DESC LIMIT 1`` — so a
    microsecond-precision ``create_user`` row can outrank a second-truncated
    ``change_password`` row written in the same second, the read returns the
    stale row (old hash), and the new password 401s (the recovery password-change
    flake, 3.58.1's fix was ineffective because it bound a datetime). Binding the
    ISO string keeps sub-second ordering. The live guard is e2e recovery.spec.ts;
    this pins the write shape the unit layer can see.
    """

    _TS_RE = re.compile(r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{6}$")

    def _updated_at(self, mock_client):
        args, _kwargs = mock_client.command.call_args
        return args[1]["updated_at"]

    def test_change_password_binds_subsecond_string(self):
        with _patch_client() as mock_client:
            ch.change_password("alice", "new_hash")
            ts = self._updated_at(mock_client)
        assert isinstance(ts, str), "updated_at must be bound as a string, not a datetime"
        assert self._TS_RE.match(ts), f"expected 'YYYY-MM-DD HH:MM:SS.ffffff', got {ts!r}"

    def test_change_phone_binds_subsecond_string(self):
        with _patch_client() as mock_client:
            ch.change_phone("alice", "+999")
            ts = self._updated_at(mock_client)
        assert isinstance(ts, str)
        assert self._TS_RE.match(ts), f"expected 'YYYY-MM-DD HH:MM:SS.ffffff', got {ts!r}"

    def test_set_email_binds_subsecond_string(self):
        with _patch_client() as mock_client:
            ch.set_email("alice", "a@b.com")
            ts = self._updated_at(mock_client)
        assert isinstance(ts, str)
        assert self._TS_RE.match(ts), f"expected 'YYYY-MM-DD HH:MM:SS.ffffff', got {ts!r}"

    def test_verify_phone_binds_subsecond_string(self):
        with _patch_client() as mock_client:
            ch.verify_phone("alice")
            ts = self._updated_at(mock_client)
        assert isinstance(ts, str)
        assert self._TS_RE.match(ts), f"expected 'YYYY-MM-DD HH:MM:SS.ffffff', got {ts!r}"

    def test_verify_email_binds_subsecond_string(self):
        with _patch_client() as mock_client:
            ch.verify_email("alice")
            ts = self._updated_at(mock_client)
        assert isinstance(ts, str)
        assert self._TS_RE.match(ts), f"expected 'YYYY-MM-DD HH:MM:SS.ffffff', got {ts!r}"


class TestMedia:
    def test_confirm_upload(self):
        with _patch_client() as mock_client:
            result = ch.confirm_media_upload("alice", {"url": "http://x", "filename": "a.png"})
            # The confirm response is a document envelope (same shape as
            # create/read) — the metadata is the document's body. A flat
            # {doc_id, **metadata} broke clients mapping the response
            # through the V3Document shape (the social app's profile photo
            # upload crashed on doc.body.url).
            assert result["doc_id"]
            assert result["author_key"] == "alice"
            assert result["service"] == "media_metadata"
            assert result["body"]["filename"] == "a.png"
            assert result["body"]["url"] == "http://x"
            assert result["ref_value"] == ""
            assert result["tags"] == []
            assert result["created_at"]
            assert result["updated_at"]
            mock_client.insert.assert_called_once()
            # Positional insert must match the documents column count (12,
            # including the v3 ad_preference columns ad_mode/ad_target +
            # the group-as-author posted_by column) — a short row makes
            # ClickHouse reject the insert.
            row = mock_client.insert.call_args[0][1][0]
            assert len(row) == 12
            assert row[9] == "none"  # ad_mode
            assert row[10] == ""  # ad_target
            assert row[11] == ""  # posted_by (empty for media docs)

    def test_list_media(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [
                    (
                        "doc-1",
                        "alice",
                        "media_metadata",
                        '{"filename":"a.png","object_key":"alice/a.png"}',
                        "",
                        [],
                        datetime(2026, 1, 1),
                        datetime(2026, 1, 1),
                    )
                ]
            )
            result = ch.list_media("alice")
            assert len(result) == 1
            # Document envelope (same shape as create/read) — the metadata
            # is the body, not a separate `metadata` field.
            assert result[0]["doc_id"] == "doc-1"
            assert result[0]["author_key"] == "alice"
            assert result[0]["service"] == "media_metadata"
            assert result[0]["body"]["filename"] == "a.png"
            assert result[0]["body"]["object_key"] == "alice/a.png"
            assert result[0]["created_at"]

    def test_list_media_doc_ids_filter(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            ch.list_media("alice", doc_ids=["m1", "m2"])
            query = mock_client.query.call_args[0][0]
            params = mock_client.query.call_args[0][1]
            # The doc_ids filter narrows the list to specific documents —
            # the exact-ref resolution the app's avatar/banner refs need.
            assert "doc_id IN" in query
            assert params["d0"] == "m1"
            assert params["d1"] == "m2"

    def test_list_media_no_doc_ids_filter(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            ch.list_media("alice")
            query = mock_client.query.call_args[0][0]
            assert "doc_id IN" not in query

    def test_delete_media(self):
        with _patch_client() as mock_client:
            ch.delete_media("alice", "doc-1")
            mock_client.command.assert_called_once()


# ---------------------------------------------------------------------------
# App Store
# ---------------------------------------------------------------------------


class TestRegisterApp:
    def test_register_normalizes_url_anon_no_visit(self):
        """D49 / #4: canonical url; anon (no token) creates the apps row but
        records NO visit (anon dropped at ingest)."""
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            result = ch.register_app({"url": "https://myapp.com", "name": "My App"})
            assert result["url"] == "https://myapp.com/"  # canonical
            tables = [c[0][0] for c in mock_client.insert.call_args_list]
            assert "apps" in tables
            assert "app_visits" not in tables

    def test_register_repeat_no_metadata_no_append(self):
        """D49: a repeat url-only ping does NOT append to apps — apps is a
        stable registration record, not a per-ping log."""
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [("https://myapp.com/", "My App", "", "", "[]", 1, "approved", 1, 47, "2026-01-01 00:00:00")]
            )
            result = ch.register_app({"url": "https://myapp.com/"})
            assert result["review_state"] == "approved"
            mock_client.command.assert_not_called()
            tables = [c[0][0] for c in mock_client.insert.call_args_list]
            assert "apps" not in tables

    def test_register_metadata_change_appends(self):
        """A repeat ping with changed metadata appends a new apps row
        (metadata_version bumped) — the only repeat case that touches apps."""
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [("https://myapp.com/", "Old", "", "", "[]", 1, "approved", 1, 47, "2026-01-01 00:00:00")]
            )
            ch.register_app({"url": "https://myapp.com/", "name": "New"})
            mock_client.command.assert_called_once()
            assert "metadata_version + 1" in mock_client.command.call_args[0][0]


class TestClearUnapprovedApps:
    """Admin cleanup for pending/unapproved app registrations."""

    def test_get_app_dedups_before_filtering_deleted(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            assert ch.get_app("https://social.web10.app/u/alice") is None
            sql = mock_client.query.call_args[0][0]
            assert "row_number() OVER (PARTITION BY url ORDER BY updated_at DESC, deleted DESC)" in sql
            assert "WHERE rn = 1 AND deleted = 0" in sql

    def test_clear_all_unapproved_tombstones_only_pending(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [("https://social.web10.app/u/alice/",), ("https://social.web10.app/u/bob/",)]
            )
            cleared = ch.clear_unapproved_apps()
            assert cleared == 2
            query_sql = mock_client.query.call_args[0][0]
            assert "WHERE rn = 1 AND deleted = 0 AND approved = 0" in query_sql
            assert "AND url =" not in query_sql
            mock_client.command.assert_called_once()
            cmd_sql = mock_client.command.call_args[0][0]
            assert "now64(6), 1" in cmd_sql
            assert "WHERE rn = 1 AND deleted = 0 AND approved = 0" in cmd_sql

    def test_clear_single_unapproved_canonicalizes_url(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([("https://social.web10.app/u/alice/",)])
            cleared = ch.clear_unapproved_apps("https://www.SOCIAL.web10.app/u/alice?tab=posts")
            assert cleared == 1
            params = mock_client.query.call_args[0][1]
            assert params == {"url": "https://social.web10.app/u/alice/"}
            query_sql = mock_client.query.call_args[0][0]
            assert "FROM apps WHERE url = %(url)s" in query_sql
            cmd_sql, cmd_params = mock_client.command.call_args[0]
            assert "FROM apps WHERE url = %(url)s" in cmd_sql
            assert cmd_params == {"url": "https://social.web10.app/u/alice/"}

    def test_clear_when_none_pending_skips_insert(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            assert ch.clear_unapproved_apps() == 0
            mock_client.command.assert_not_called()


class TestCanonicalAppUrlIndexHtml:
    """D47: the canonicalizer folds a trailing /index.html to the directory.
    #683 covers the bare form; this pins the trailing-slash form (.../index.html/)
    that rows registered between hardening #4 and #683 carry — the migration
    relies on it to re-home every stored spelling."""

    def test_bare_index_html(self):
        assert (
            ch._canonical_app_url("https://dev.web10.app/docs/media/index.html") == "https://dev.web10.app/docs/media/"
        )

    def test_index_html_with_trailing_slash(self):
        assert (
            ch._canonical_app_url("https://dev.web10.app/docs/media/index.html/") == "https://dev.web10.app/docs/media/"
        )

    def test_root_index_html(self):
        assert ch._canonical_app_url("https://myapp.com/index.html") == "https://myapp.com/"

    def test_real_file_not_stripped(self):
        """Only a TRAILING index.html is a server detail — a non-index file
        keeps its name."""
        assert ch._canonical_app_url("https://myapp.com/docs/notes.html") == "https://myapp.com/docs/notes.html/"


class TestMigrateFileIndexAppRows:
    """The one-time boot migration: re-home demo apps registered under their
    directory-index file URLs onto their directory URLs (preserving approval),
    and tombstone the file rows. #683 fixed NEW registrations; this cleans the
    rows already stored under file URLs (icon-less duplicate store cards).
    Idempotent + safe under concurrent workers."""

    # Source-query row shape: url, name, description, icon_url, screenshots,
    # visits, approved, review_state, metadata_version, created_at
    FILE_ROW = (
        "https://dev.web10.app/docs/media/index.html",
        "Media (HLS)",
        "desc",
        "",
        "[]",
        0,
        1,  # approved
        "approved",
        3,
        "2026-01-01T00:00:00",
    )

    def test_no_file_index_rows_noop(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            ch._migrate_file_index_app_rows()
        mock_client.insert.assert_not_called()
        mock_client.command.assert_not_called()

    def test_rehomes_file_row_to_directory_and_tombstones(self):
        """A live file-index row with no directory counterpart is re-homed
        (state carried over) and the file row is tombstoned."""
        with _patch_client() as mock_client:
            # call 1 = source query (the file row), call 2 = get_app(directory)
            # → no live directory row yet.
            mock_client.query.side_effect = [
                _mock_result_rows([self.FILE_ROW]),
                _mock_result_rows([]),
            ]
            ch._migrate_file_index_app_rows()
        # Re-home insert under the directory URL, approval carried over.
        mock_client.insert.assert_called_once()
        args = mock_client.insert.call_args[0]
        assert args[0] == "apps"
        values = args[1][0]
        assert values[0] == "https://dev.web10.app/docs/media/"  # url
        assert values[1] == "Media (HLS)"  # name carried over
        assert values[6] == 1  # approved carried over
        assert values[11] == 0  # deleted = 0
        # Tombstone the file row.
        mock_client.command.assert_called_once()
        assert "deleted" in mock_client.command.call_args[0][0]
        assert mock_client.command.call_args[0][1]["url"] == self.FILE_ROW[0]

    def test_directory_row_exists_skips_insert_but_tombstones(self):
        """If a live directory row already exists (a post-#683 visit
        registered it), keep that row — just drop the stale file row."""
        with _patch_client() as mock_client:
            mock_client.query.side_effect = [
                _mock_result_rows([self.FILE_ROW]),
                _mock_result_rows(
                    [
                        (
                            "https://dev.web10.app/docs/media/",
                            "Media (HLS)",
                            "",
                            "",
                            "[]",
                            1,
                            "approved",
                            1,
                            47,
                            "2026-01-01T00:00:00",
                        )
                    ]
                ),
            ]
            ch._migrate_file_index_app_rows()
        mock_client.insert.assert_not_called()  # no duplicate directory row
        mock_client.command.assert_called_once()  # file row still tombstoned

    def test_source_query_only_considers_live_rows(self):
        """Idempotency hinge: the source query filters rn=1 AND deleted=0, so
        once the file rows are tombstoned the migration finds nothing on the
        next boot."""
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            ch._migrate_file_index_app_rows()
        source_sql = mock_client.query.call_args[0][0]
        assert "rn = 1 AND deleted = 0" in source_sql
        assert "LIKE '%/index.html'" in source_sql


class TestCountAppVisit:
    """The D49 ingest gate: one counted visit per (app, user) per 3h."""

    def test_first_visit_inserts(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])  # no prior row
            ch._count_app_visit("https://a.com/", "alice")
            mock_client.insert.assert_called_once()
            assert mock_client.insert.call_args[0][0] == "app_visits"

    def test_within_window_gated(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([(datetime.utcnow() - timedelta(hours=1),)])
            ch._count_app_visit("https://a.com/", "alice")
            mock_client.insert.assert_not_called()  # within 3h — gated out

    def test_outside_window_inserts(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([(datetime.utcnow() - timedelta(hours=4),)])
            ch._count_app_visit("https://a.com/", "alice")
            mock_client.insert.assert_called_once()  # >3h — counted


class TestLogContentDeliveries:
    """The D86 delivery ingest: one delivery row per (doc, reader, surface)
    per 24h window, batched (one dedupe query + one multi-row insert)."""

    def test_first_delivery_inserts_all_docs(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])  # no prior rows
            ch.log_content_deliveries(["p1", "p2", "p3"], "posts", "alice", "feed")
            mock_client.insert.assert_called_once()
            table, rows = mock_client.insert.call_args[0]
            assert table == "content_events"
            assert len(rows) == 3
            # row: [doc_id, service, reader_key, surface, event_type, payload, seen_at]
            assert rows[0][0] == "p1"
            assert rows[0][1] == "posts"
            assert rows[0][2] == "alice"
            assert rows[0][3] == "feed"
            assert rows[0][4] == "delivery"

    def test_within_window_gated(self):
        with _patch_client() as mock_client:
            # p1 was delivered 1h ago (within the 24h window) — gated out.
            mock_client.query.return_value = _mock_result_rows([("p1", datetime.utcnow() - timedelta(hours=1))])
            ch.log_content_deliveries(["p1", "p2"], "posts", "alice", "feed")
            mock_client.insert.assert_called_once()
            table, rows = mock_client.insert.call_args[0]
            # only p2 is outside the window
            assert [r[0] for r in rows] == ["p2"]

    def test_outside_window_inserts(self):
        with _patch_client() as mock_client:
            # p1 was delivered 2 days ago (outside the 24h window) — re-counted.
            mock_client.query.return_value = _mock_result_rows([("p1", datetime.utcnow() - timedelta(days=2))])
            ch.log_content_deliveries(["p1"], "posts", "alice", "feed")
            mock_client.insert.assert_called_once()
            table, rows = mock_client.insert.call_args[0]
            assert [r[0] for r in rows] == ["p1"]

    def test_anon_dropped(self):
        with _patch_client() as mock_client:
            ch.log_content_deliveries(["p1"], "posts", "anon", "feed")
            mock_client.query.assert_not_called()
            mock_client.insert.assert_not_called()

    def test_empty_doc_ids_noop(self):
        with _patch_client() as mock_client:
            ch.log_content_deliveries([], "posts", "alice", "feed")
            mock_client.query.assert_not_called()
            mock_client.insert.assert_not_called()

    def test_failure_never_raises(self):
        with _patch_client() as mock_client:
            mock_client.query.side_effect = Exception("boom")
            # a metrics failure must not raise (the read path calls this)
            ch.log_content_deliveries(["p1"], "posts", "alice", "feed")


class TestRecordContentEvent:
    """The D86 client-signal gate: a viewport/click is accepted only if the
    node served the doc to the reader (preceding delivery) AND no same-type
    row within the 1h window."""

    def _delivery_gate(self, mock_client, served: bool):
        """The first query is the preceding-delivery check (count())."""
        mock_client.query.return_value = _mock_result_rows([(1 if served else 0,)])

    def test_no_preceding_delivery_dropped(self):
        with _patch_client() as mock_client:
            self._delivery_gate(mock_client, served=False)
            recorded = ch.record_content_event("p1", "posts", "alice", "feed", "viewport", '{"watched_ms":1000}')
            assert recorded is False  # gated out (no preceding delivery)
            mock_client.insert.assert_not_called()  # and no row

    def test_with_preceding_delivery_inserts(self):
        with _patch_client() as mock_client:
            # first query: preceding delivery exists (count=1); second query:
            # no prior viewport row (max(seen_at) is None).
            mock_client.query.side_effect = [
                _mock_result_rows([(1,)]),
                _mock_result_rows([(None,)]),
            ]
            ch.record_content_event("p1", "posts", "alice", "feed", "viewport", '{"watched_ms":1000}')
            mock_client.insert.assert_called_once()
            table, rows = mock_client.insert.call_args[0]
            assert table == "content_events"
            row = rows[0]
            assert row[0] == "p1"
            assert row[4] == "viewport"
            assert row[5] == '{"watched_ms":1000}'

    def test_within_signal_window_gated(self):
        with _patch_client() as mock_client:
            # preceding delivery exists; a viewport row already within 1h.
            mock_client.query.side_effect = [
                _mock_result_rows([(1,)]),
                _mock_result_rows([(datetime.utcnow() - timedelta(minutes=5),)]),
            ]
            ch.record_content_event("p1", "posts", "alice", "feed", "viewport", '{"watched_ms":1000}')
            mock_client.insert.assert_not_called()  # within the 1h window — gated out

    def test_anon_rejected(self):
        with _patch_client() as mock_client:
            ch.record_content_event("p1", "posts", "anon", "feed", "click", '{"cta_id":"x"}')
            mock_client.query.assert_not_called()
            mock_client.insert.assert_not_called()


class TestContentEventReach:
    """The D86 reach read: distinct readers per doc (the on-surface 'N views')."""

    def test_reach_per_doc(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([("p1", 5), ("p2", 2)])
            result = ch.content_event_reach(["p1", "p2"], "posts")
            assert result == {"p1": 5, "p2": 2}

    def test_empty_doc_ids(self):
        with _patch_client() as mock_client:
            assert ch.content_event_reach([], "posts") == {}
            mock_client.query.assert_not_called()


class TestContentEventMetrics:
    """The D86 per-doc metrics: impressions, reach, clicks, avg watch %."""

    def test_metrics(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([("p1", 100, 40, 7, 0.62)])
            result = ch.content_event_metrics(["p1"], "posts")
            assert result["p1"] == {
                "impressions": 100,
                "reach": 40,
                "clicks": 7,
                "avg_watch_pct": 0.62,
            }

    def test_null_watch_pct(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([("p1", 10, 3, 0, None)])
            result = ch.content_event_metrics(["p1"], "posts")
            assert result["p1"]["avg_watch_pct"] is None


class TestContentEventSurfaceBreakdown:
    def test_breakdown(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [("p1", "feed", 60), ("p1", "shorts", 30), ("p1", "discover", 10)]
            )
            result = ch.content_event_surface_breakdown(["p1"], "posts")
            assert result == {"p1": {"feed": 60, "shorts": 30, "discover": 10}}


class TestContentEventTimeseries:
    def test_timeseries(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([("p1", "2026-10-01", 10), ("p1", "2026-10-02", 20)])
            result = ch.content_event_timeseries(["p1"], "posts")
            assert result == {"p1": {"2026-10-01": 10, "2026-10-02": 20}}


class TestContentEventViewsForDocs:
    """The D86 on-surface view read — I3-scoped to the reader's readable
    groups (the doc_groups join), global impressions + reach counts."""

    def test_views_per_doc(self):
        with _patch_client() as mock_client:
            # (doc_id, impressions, reach)
            mock_client.query.return_value = _mock_result_rows([("p1", 50, 5), ("p2", 20, 2)])
            result = ch.content_event_views_for_docs(["p1", "p2"], "posts", ["g1"])
            assert result == {
                "p1": {"impressions": 50, "reach": 5},
                "p2": {"impressions": 20, "reach": 2},
            }

    def test_scopes_to_readable_groups(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([("p1", 50, 5)])
            ch.content_event_views_for_docs(["p1"], "posts", ["g1", "g2"])
            sql = mock_client.query.call_args[0][0]
            # the I3 boundary: the doc must currently be in a readable group
            assert "FROM doc_groups WHERE doc_id IN (%(d0)s) AND group_id IN" in sql
            assert "rn = 1 AND deleted = 0" in sql
            assert "deleted = 0" in sql
            params = mock_client.query.call_args[0][1]
            assert params["g0"] == "g1"
            assert params["g1"] == "g2"

    def test_counts_both_metrics(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([("p1", 50, 5)])
            ch.content_event_views_for_docs(["p1"], "posts", ["g1"])
            sql = mock_client.query.call_args[0][0]
            # impressions = count(), reach = countDistinct(reader_key)
            assert "count() AS impressions" in sql
            assert "countDistinct(e.reader_key) AS reach" in sql

    def test_empty_doc_ids(self):
        with _patch_client() as mock_client:
            assert ch.content_event_views_for_docs([], "posts", ["g1"]) == {}
            mock_client.query.assert_not_called()

    def test_empty_groups(self):
        with _patch_client() as mock_client:
            assert ch.content_event_views_for_docs(["p1"], "posts", []) == {}
            mock_client.query.assert_not_called()


class TestContentEventCreatorRows:
    """The D86 creator aggregate — I3-bound to the caller's OWN docs (the
    author_key subquery scopes the events to docs the creator authored)."""

    def test_scopes_to_authors_own_docs(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([("p1", "feed", "2026-10-01", 100, 40, 7, 0.62)])
            result = ch.content_event_creator_rows("alice", "posts", 30)
            assert len(result) == 1
            assert result[0]["doc_id"] == "p1"
            assert result[0]["surface"] == "feed"
            assert result[0]["day"] == "2026-10-01"
            assert result[0]["impressions"] == 100
            assert result[0]["reach"] == 40
            assert result[0]["clicks"] == 7
            assert result[0]["avg_watch_pct"] == 0.62
            # the I3 boundary: the subquery scopes to the author's own docs
            sql = mock_client.query.call_args[0][0]
            assert "author_key = %(author)s" in sql
            assert "collection_name = %(svc)s" in sql
            assert "deleted = 0" in sql
            params = mock_client.query.call_args[0][1]
            assert params["author"] == "alice"
            assert params["svc"] == "posts"

    def test_null_watch_pct(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([("p1", "feed", "2026-10-01", 10, 3, 0, None)])
            result = ch.content_event_creator_rows("alice", "posts", 30)
            assert result[0]["avg_watch_pct"] is None


class TestListApps:
    def test_list(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [("https://a.com", "App A", "", "", "[]", 47, "approved", 1)]
            )
            result = ch.list_apps()
            assert len(result) == 1
            assert result[0]["url"] == "https://a.com"
            assert result[0]["visits"] == 47


class TestCreateAppRating:
    def test_rating(self):
        with _patch_client() as mock_client:
            result = ch.create_app_rating("alice", "https://a.com", 5, "api.web10.app")
            assert result["rating"] == 5
            mock_client.insert.assert_called_once()

    def test_rating_with_comment_uses_named_columns(self):
        """D52: the comment column was appended by ALTER on pre-existing
        volumes — the insert must name its columns, and carry the comment."""
        with _patch_client() as mock_client:
            result = ch.create_app_rating("alice", "https://a.com", 5, "api.web10.app", comment="fast.")
            assert result["comment"] == "fast."
            args, kwargs = mock_client.insert.call_args
            assert kwargs["column_names"] == [
                "author",
                "target_app_id",
                "rating",
                "comment",
                "provider",
                "created_at",
                "updated_at",
                "deleted",
            ]
            row = args[1][0]
            assert row[3] == "fast."  # comment sits after rating


class TestGetAppRatings:
    def test_ratings(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows(
                [("alice", 5, "fast.", "api.web10.app", datetime(2026, 1, 1))]
            )
            result = ch.get_app_ratings("https://a.com")
            assert len(result) == 1
            assert result[0]["rating"] == 5
            assert result[0]["comment"] == "fast."


class TestGetAppDetail:
    """The product page payload (D52) — composition + the approved-only gate."""

    # The canonical form of https://a.com is https://a.com/ (one trailing
    # slash, D49 / hardening #4) — the detail lookup runs on the canonical.
    _APP_ROW = ("https://a.com/", "App A", "desc", "", "[]", 1, "approved", 1, 47, "2026-01-01 00:00:00")
    _NODE = {
        "users": 579,
        "documents": 100,
        "groups": 5,
        "app_count": 12,
        "active_users": {"users_1d": 1, "users_30d": 10, "users_90d": 20, "users_1y": 30},
        "storage": 1234,
    }

    def test_detail_composes(self):
        with _patch_client() as mock_client, patch.object(ch, "get_node_stats", return_value=self._NODE):
            mock_client.query.side_effect = [
                _mock_result_rows([self._APP_ROW]),  # get_app
                _mock_result_rows([("https://a.com/", 47, 4, 128, 301, 512)]),  # metrics
                _mock_result_rows([("alice", 5, "fast.", "api.web10.app", "2026-01-02 00:00:00")]),  # ratings
            ]
            result = ch.get_app_detail("https://a.com")
        assert result["url"] == "https://a.com/"
        assert result["metrics"]["users_30d"] == 128
        assert result["rating"] == {"average": 5.0, "count": 1}
        assert result["ratings"][0]["comment"] == "fast."
        assert result["node"]["users"] == 579

    def test_detail_unknown_app_none(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([])
            assert ch.get_app_detail("https://nowhere.com") is None

    def test_detail_unapproved_none(self):
        row = ("https://a.com/", "App A", "desc", "", "[]", 0, "pending", 1, 47, "2026-01-01 00:00:00")
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([row])
            assert ch.get_app_detail("https://a.com") is None


# ---------------------------------------------------------------------------
# The generic server-side tag filter (has(tags, …)) — the read path
# ---------------------------------------------------------------------------


class TestReadTagFilter:
    """`read_documents_in_groups(tags=…)` filters to docs carrying EVERY given
    tag — the generic platform primitive (the idiom the node-ad read already
    uses). The Shorts feed is the first consumer (["short"]); the render-time
    9:16 gate on the client stays the backstop that drops fakes.

    The mock returns whatever rows we seed — the assertion is on the SQL the
    service builds (the `has(p.tags, …)` clause) + the bound params, not on
    the (mocked) result set.
    """

    _ROW = ("doc-1", "alice", '{"text":"hi"}', ["short"], datetime(2026, 1, 1), "", "none", "", "alice")

    def test_single_tag_adds_has_clause_and_param(self):
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([self._ROW])
            ch.read_documents_in_groups(
                group_ids=["api.localhost/groups/web10/discover"],
                member_key="anon",
                service="posts",
                require_membership=False,
                tags=["short"],
            )
        sql, params = mock_client.query.call_args[0]
        assert "has(p.tags, %(tag0)s)" in sql
        assert params["tag0"] == "short"

    def test_multiple_tags_are_anded(self):
        """A doc must carry EVERY given tag (AND) — the predictable
        'filter by these tags' semantics. Single-tag is the common case."""
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([self._ROW])
            ch.read_documents_in_groups(
                group_ids=["api.localhost/groups/web10/discover"],
                member_key="anon",
                service="posts",
                require_membership=False,
                tags=["short", "vertical"],
            )
        sql, params = mock_client.query.call_args[0]
        assert "has(p.tags, %(tag0)s) AND has(p.tags, %(tag1)s)" in sql
        assert params["tag0"] == "short"
        assert params["tag1"] == "vertical"

    def test_no_tags_is_the_unfiltered_read(self):
        """Absent/None tags → no `has(p.tags` clause (the board read is
        unchanged — the ad-agnostic pin in test_ads.py holds)."""
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([self._ROW])
            ch.read_documents_in_groups(
                group_ids=["api.localhost/groups/web10/discover"],
                member_key="anon",
                service="posts",
                require_membership=False,
            )
        sql, _ = mock_client.query.call_args[0]
        assert "has(p.tags" not in sql

    def test_ranked_path_also_filters_by_tag(self):
        """The power-mean (sort) path shares the board base — the tag filter
        applies there too, so a tuned Shorts read still pulls only shorts."""
        sort = {"recency": 1.0, "likes": 0.5, "comments": 0.5, "half_life_ms": 86400000, "character": 0.0}
        with _patch_client() as mock_client:
            mock_client.query.return_value = _mock_result_rows([self._ROW])
            ch.read_documents_in_groups(
                group_ids=["api.localhost/groups/web10/discover"],
                member_key="anon",
                service="posts",
                sort=sort,
                require_membership=False,
                tags=["short"],
            )
        sql, params = mock_client.query.call_args[0]
        assert "has(p.tags, %(tag0)s)" in sql
        assert params["tag0"] == "short"
