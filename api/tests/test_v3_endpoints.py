"""Tests for v3 endpoints — all POST, action in URL."""

from datetime import datetime
from unittest.mock import MagicMock, patch

import jwt
import pytest
from fastapi.testclient import TestClient

import app.settings as settings
from app.main import app as fastapi_app
from app.v3.services.clickhouse import _power_mean_score, read_documents_in_groups


def _make_token(username="testuser", **extra):
    payload = {
        "username": username,
        "site": "auth.localhost",
        "target": settings.PROVIDER,
        "provider": settings.PROVIDER,
        "expires": (datetime.utcnow() + __import__("datetime").timedelta(minutes=60)).isoformat(),
        **extra,
    }
    return jwt.encode(payload, settings.PRIVATE_KEY, algorithm=settings.ALGORITHM)


@pytest.fixture
def client():
    with patch("app.v3.services.clickhouse.client"):
        yield TestClient(fastapi_app)


@pytest.fixture
def token():
    return _make_token()


# ---------------------------------------------------------------------------
# CRUD
# ---------------------------------------------------------------------------


class TestCreate:
    def test_create_with_groups(self, client, token):
        with (
            patch("app.v3.services.clickhouse._gen_doc_id", return_value="doc-1"),
            # D58 write gate: the author can write to g1 (the gate logic is
            # unit-tested in test_v3_access.py; here we isolate the endpoint).
            patch("app.v3.services.clickhouse.can_write_group", return_value=True),
        ):
            resp = client.post(
                "/v3/create",
                json={
                    "token": token,
                    "service": "posts",
                    "body": {"text": "hello"},
                    "groups": ["g1"],
                },
            )
        assert resp.status_code == 200
        data = resp.json()
        assert data["doc_id"] == "doc-1"
        assert data["groups"] == ["g1"]

    def test_create_no_groups(self, client, token):
        with patch("app.v3.services.clickhouse._gen_doc_id", return_value="doc-2"):
            resp = client.post(
                "/v3/create",
                json={
                    "token": token,
                    "service": "posts",
                    "body": {"text": "private"},
                },
            )
        assert resp.status_code == 200
        assert "groups" not in resp.json()

    def test_no_body(self, client, token):
        resp = client.post("/v3/create", json={"token": token, "service": "posts"})
        assert resp.status_code == 422

    # --- Origin→client_id re-keying (D92, O3) ---

    def test_delegated_token_no_origin_is_gated(self, client):
        # A delegated token (client_id) with NO Origin header must still be
        # gated on its client_id contract — the no-Origin skip does NOT apply.
        delegated = _make_token(client_id="muse-connector")
        with (
            patch("app.v3.services.clickhouse.get_app_permissions", return_value={"other": ["readAll"]}),
            patch("app.v3.services.clickhouse.has_permission", return_value=True) as mock_perm,
            patch("app.v3.services.clickhouse._gen_doc_id", return_value="doc-d1"),
        ):
            resp = client.post(
                "/v3/create",
                json={"token": delegated, "service": "posts", "body": {"text": "hi"}},
            )
        assert resp.status_code == 200
        # Gated by client_id, not origin (origin is empty).
        assert mock_perm.call_args[0][1] == ""  # allowed_origin
        assert mock_perm.call_args[1].get("client_id") == "muse-connector"

    def test_delegated_token_without_this_service_403(self, client):
        delegated = _make_token(client_id="muse-connector")
        with (
            patch("app.v3.services.clickhouse.get_app_permissions", return_value={"other": ["readAll"]}),
            patch("app.v3.services.clickhouse.has_permission", return_value=False),
            patch("app.v3.services.clickhouse._gen_doc_id", return_value="doc-d2"),
        ):
            resp = client.post(
                "/v3/create",
                json={"token": delegated, "service": "posts", "body": {"text": "hi"}},
            )
        assert resp.status_code == 403

    def test_browser_token_no_origin_still_skipped(self, client, token):
        # A normal token (no client_id) with no Origin → the contract check is
        # skipped (today's behavior). has_permission must NOT be called.
        with (
            patch("app.v3.services.clickhouse.has_permission") as mock_perm,
            patch("app.v3.services.clickhouse._gen_doc_id", return_value="doc-b1"),
        ):
            resp = client.post(
                "/v3/create",
                json={"token": token, "service": "posts", "body": {"text": "hi"}},
            )
        assert resp.status_code == 200
        mock_perm.assert_not_called()

    def test_browser_token_with_origin_gated_by_origin(self, client, token):
        # A normal token WITH an Origin → gated by origin (today's path).
        with (
            patch("app.v3.services.clickhouse.has_permission", return_value=True) as mock_perm,
            patch("app.v3.services.clickhouse._gen_doc_id", return_value="doc-b2"),
        ):
            resp = client.post(
                "/v3/create",
                json={"token": token, "service": "posts", "body": {"text": "hi"}},
                headers={"origin": "https://myapp.example.com"},
            )
        assert resp.status_code == 200
        assert mock_perm.call_args[0][1] == "https://myapp.example.com"
        assert mock_perm.call_args[1].get("client_id") is None

    def test_create_with_ref_value(self, client, token):
        """A reaction/comment references its target post via ref_value."""
        captured = {}

        def fake_insert(
            author_key,
            service,
            body,
            ref_value="",
            tags=None,
            doc_id=None,
            ad_mode="none",
            ad_target="",
            created_at=None,
            posted_by="",
        ):
            captured["ref_value"] = ref_value
            captured["posted_by"] = posted_by
            return {"doc_id": "doc-3", "ref_value": ref_value}

        with patch("app.v3.services.clickhouse.insert_document", side_effect=fake_insert):
            resp = client.post(
                "/v3/create",
                json={
                    "token": token,
                    "service": "reactions",
                    "body": {"type": "like"},
                    "ref_value": "target-post",
                },
            )
        assert resp.status_code == 200
        assert captured["ref_value"] == "target-post"
        # posted_by is always the JWT username (the test token's user)
        assert captured["posted_by"] == "testuser"


class TestRead:
    def test_personal_read(self, client, token):
        mock_groups = [("g1", "open", [], "member")]
        mock_counts = [("g1", 3)]
        mock_docs = [("doc-1", "bob", '{"text":"mine"}', [], datetime(2026, 1, 1), "", "none", "", "bob")]
        with (
            patch("app.v3.services.clickhouse.client") as mock_ch,
            # D58 read gate: every candidate group is readable (gate logic is
            # unit-tested in test_v3_access.py; here we isolate the endpoint).
            patch("app.v3.services.clickhouse.readable_groups", side_effect=lambda p, s, a, c: c),
        ):
            mock_ch.query.side_effect = [
                MagicMock(result_rows=mock_groups),
                MagicMock(result_rows=mock_counts),
                MagicMock(result_rows=mock_docs),
            ]
            resp = client.post(
                "/v3/read",
                json={
                    "token": token,
                    "service": "posts",
                    "groups": ["me"],
                    "limit": 10,
                },
            )
        assert resp.status_code == 200
        assert len(resp.json()) == 1

    def test_group_read(self, client, token):
        mock_rows = [
            ("doc-1", "bob", '{"text":"shared"}', [], datetime(2026, 1, 1), "", "none", "", "bob"),
        ]
        with (
            patch("app.v3.services.clickhouse.client") as mock_ch,
            patch("app.v3.services.clickhouse.readable_groups", side_effect=lambda p, s, a, c: c),
        ):
            mock_ch.query.return_value = MagicMock(result_rows=mock_rows)
            resp = client.post(
                "/v3/read",
                json={
                    "token": token,
                    "service": "posts",
                    "groups": ["g1"],
                },
            )
        assert resp.status_code == 200
        assert len(resp.json()) == 1

    def test_ref_filter_read(self, client, token):
        # The ref filter (the flexible read, phase 1): routed through the
        # safe-query engine. The compiled query carries the ref filter + the
        # boundary CTE (group filter + block/sharing/hidden anti-joins).
        mock_rows = [
            ("cm-1", "bob", '{"text":"a comment"}', "post-1", [], datetime(2026, 1, 1), datetime(2026, 1, 1)),
        ]
        with (
            patch("app.v3.services.clickhouse.client") as mock_ch,
            patch("app.v3.services.clickhouse.readable_groups", side_effect=lambda p, s, a, c: c),
        ):
            mock_ch.query.return_value = MagicMock(result_rows=mock_rows)
            resp = client.post(
                "/v3/read",
                json={
                    "token": token,
                    "service": "comments",
                    "groups": ["g1"],
                    "ref": "post-1",
                },
            )
            compiled = next(
                (c[0][0] for c in mock_ch.query.call_args_list if "ref_value = 'post-1'" in c[0][0]),
                None,
            )
        assert resp.status_code == 200
        assert len(resp.json()) == 1
        # The ref-filter query was compiled and executed.
        assert compiled is not None, "no ref-filter query reached client.query"
        # The boundary CTE (group filter) + the anti-joins (full read path).
        assert "comments AS (" in compiled
        assert "user_blacklist" in compiled
        assert "group_hidden_docs" in compiled

    def test_ref_count_read(self, client, token):
        # The engagement-count shape: {ref_value: count} for these posts.
        # GROUP BY ref_value through the safe-query engine — exact for the
        # reader's readable groups, no cap (the feed/trending server-side count).
        mock_rows = [("post-1", 3), ("post-2", 7)]
        with (
            patch("app.v3.services.clickhouse.client") as mock_ch,
            patch("app.v3.services.clickhouse.readable_groups", side_effect=lambda p, s, a, c: c),
        ):
            mock_ch.query.return_value = MagicMock(result_rows=mock_rows)
            resp = client.post(
                "/v3/read",
                json={
                    "token": token,
                    "service": "comments",
                    "groups": ["g1"],
                    "ref": ["post-1", "post-2"],
                    "count": True,
                },
            )
            compiled = next(
                (c[0][0] for c in mock_ch.query.call_args_list if "GROUP BY ref_value" in c[0][0]),
                None,
            )
        assert resp.status_code == 200
        assert resp.json() == {"post-1": 3, "post-2": 7}
        # The count query was compiled through the engine (boundary CTE + anti-joins).
        assert compiled is not None, "no count query reached client.query"
        assert "comments AS (" in compiled
        assert "user_blacklist" in compiled
        assert "group_hidden_docs" in compiled

    def test_ref_read_cursor_paging_asc(self, client, token):
        # The comment thread (comments.md): a ref read pages by a keyset
        # cursor on (created_at, doc_id), ordered by created_at. The cursor is
        # "created_at|doc_id" of the previous page's last row.
        mock_rows = [
            ("cm-2", "bob", '{"text":"b"}', "post-1", [], datetime(2026, 1, 2), datetime(2026, 1, 2)),
        ]
        with (
            patch("app.v3.services.clickhouse.client") as mock_ch,
            patch("app.v3.services.clickhouse.readable_groups", side_effect=lambda p, s, a, c: c),
        ):
            mock_ch.query.return_value = MagicMock(result_rows=mock_rows)
            resp = client.post(
                "/v3/read",
                json={
                    "token": token,
                    "service": "comments",
                    "groups": ["g1"],
                    "ref": "post-1",
                    "limit": 20,
                    "cursor": "2026-01-01T00:00:00.000|cm-1",
                    "order": "asc",
                },
            )
            compiled = next(
                (c[0][0] for c in mock_ch.query.call_args_list if "ref_value = 'post-1'" in c[0][0]),
                None,
            )
        assert resp.status_code == 200
        assert compiled is not None, "no ref-filter query reached client.query"
        # Ordered by created_at (tie-broken by doc_id), ascending.
        assert "ORDER BY created_at ASC, doc_id ASC" in compiled
        # The keyset cursor: rows after (2026-01-01, cm-1).
        assert "created_at > '2026-01-01T00:00:00.000'" in compiled
        assert "doc_id > 'cm-1'" in compiled

    def test_ref_read_cursor_paging_desc(self, client, token):
        # order=desc pages newest-first (the reverse keyset).
        mock_rows = []
        with (
            patch("app.v3.services.clickhouse.client") as mock_ch,
            patch("app.v3.services.clickhouse.readable_groups", side_effect=lambda p, s, a, c: c),
        ):
            mock_ch.query.return_value = MagicMock(result_rows=mock_rows)
            resp = client.post(
                "/v3/read",
                json={
                    "token": token,
                    "service": "comments",
                    "groups": ["g1"],
                    "ref": "post-1",
                    "limit": 20,
                    "cursor": "2026-01-01T00:00:00.000|cm-1",
                    "order": "desc",
                },
            )
            compiled = next(
                (c[0][0] for c in mock_ch.query.call_args_list if "ref_value = 'post-1'" in c[0][0]),
                None,
            )
        assert resp.status_code == 200
        assert compiled is not None
        assert "ORDER BY created_at DESC, doc_id DESC" in compiled
        assert "created_at < '2026-01-01T00:00:00.000'" in compiled
        assert "doc_id < 'cm-1'" in compiled

    def test_ref_read_no_cursor_first_page(self, client, token):
        # No cursor = first page: ordered, but no keyset WHERE clause.
        mock_rows = []
        with (
            patch("app.v3.services.clickhouse.client") as mock_ch,
            patch("app.v3.services.clickhouse.readable_groups", side_effect=lambda p, s, a, c: c),
        ):
            mock_ch.query.return_value = MagicMock(result_rows=mock_rows)
            resp = client.post(
                "/v3/read",
                json={
                    "token": token,
                    "service": "comments",
                    "groups": ["g1"],
                    "ref": "post-1",
                    "limit": 20,
                },
            )
            compiled = next(
                (c[0][0] for c in mock_ch.query.call_args_list if "ref_value = 'post-1'" in c[0][0]),
                None,
            )
        assert resp.status_code == 200
        assert compiled is not None
        assert "ORDER BY created_at ASC, doc_id ASC" in compiled
        # No keyset clause on the first page.
        assert "created_at >" not in compiled
        assert "created_at <" not in compiled

    def test_no_token(self, client):
        resp = client.post("/v3/read", json={"token": None, "groups": ["me"]})
        assert resp.status_code == 422

    def test_me_shorthand(self, client, token):
        mock_groups = [("g1", "open", [], "member")]
        mock_counts = [("g1", 3)]
        mock_docs = [("doc-1", "bob", '{"text":"hello"}', [], datetime(2026, 1, 1), "", "none", "", "bob")]
        with (
            patch("app.v3.services.clickhouse.client") as mock_ch,
            patch("app.v3.services.clickhouse.readable_groups", side_effect=lambda p, s, a, c: c),
        ):
            mock_ch.query.side_effect = [
                MagicMock(result_rows=mock_groups),
                MagicMock(result_rows=mock_counts),
                MagicMock(result_rows=mock_docs),
            ]
            resp = client.post(
                "/v3/read",
                json={
                    "token": token,
                    "service": "posts",
                    "groups": ["me"],
                },
            )
        assert resp.status_code == 200
        assert len(resp.json()) == 1


class TestUpdate:
    def test_update_preserves_created_at(self, client, token):
        original_created = datetime(2026, 1, 1)
        mock_rows = [
            (
                "doc-1",
                "testuser",
                "posts",
                '{"text":"old"}',
                "",
                [],
                original_created,
                original_created,
                "none",
                "",
                "testuser",
            ),
        ]
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.return_value = MagicMock(result_rows=mock_rows)
            resp = client.post(
                "/v3/update",
                json={
                    "token": token,
                    "doc_id": "doc-1",
                    "body": {"text": "updated"},
                },
            )
        assert resp.status_code == 200
        data = resp.json()
        assert data["created_at"] == "2026-01-01T00:00:00Z"
        assert data["updated_at"] != data["created_at"]

    def test_update_not_found(self, client, token):
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.return_value = MagicMock(result_rows=[])
            resp = client.post(
                "/v3/update",
                json={
                    "token": token,
                    "doc_id": "doc-1",
                    "body": {"text": "x"},
                },
            )
        assert resp.status_code == 404

    def test_update_preserves_ref_value(self, client, token):
        """An update must not clear the doc's ref_value (a pinned reply stays a
        reply). The update re-inserts the row, so ref_value is threaded through
        from the existing doc."""
        original_created = datetime(2026, 1, 1)
        mock_rows = [
            # ref_value (index 4) is "target-9"
            (
                "doc-1",
                "testuser",
                "posts",
                '{"text":"old"}',
                "target-9",
                [],
                original_created,
                original_created,
                "none",
                "",
                "testuser",
            ),
        ]
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.return_value = MagicMock(result_rows=mock_rows)
            resp = client.post(
                "/v3/update",
                json={
                    "token": token,
                    "doc_id": "doc-1",
                    "body": {"text": "updated"},
                },
            )
        assert resp.status_code == 200
        # find the documents re-insert and check it carries the original ref_value (index 4)
        doc_inserts = [c for c in mock_ch.insert.call_args_list if c.args and c.args[0] == "documents"]
        assert doc_inserts, "expected a documents insert"
        inserted_row = doc_inserts[0].args[1][0]
        assert inserted_row[4] == "target-9"

    def test_update_group_post_by_poster(self, client, token):
        """Group-as-author: a moderator who posted as the group can edit their
        own post. The doc's author_key is the group_id; posted_by is the
        username. The update path finds it via the posted_by fallback, checks
        the caller's role in the group (Gate 1), and writes with the group's
        author_key (preserving the identity)."""
        group_id = "web10.app/groups/users/testuser/mygroup"
        original_created = datetime(2026, 1, 1)
        # Query sequence (dispatched by SQL content):
        # - get_document (by username or group_id): "FROM documents WHERE doc_id"
        # - posted_by fallback: "WHERE doc_id = %(doc_id)s AND posted_by"
        # - get_group: "FROM group_contracts WHERE group_id"
        # - get_group_member: "FROM group_members WHERE group_id"
        doc_row = (
            "doc-1",
            group_id,
            "posts",
            '{"text":"old"}',
            "",
            [],
            original_created,
            original_created,
            "none",
            "",
            "testuser",
        )
        group_row = (
            group_id,
            '[{"name": "owner", "permissions": {"*": ["readAll", "create", "updateOwn", "deleteOwn"]}}]',
            "open",
            0,
            [],
            "hidden",
            original_created,
            original_created,
        )

        def dispatch(sql, params=None):
            if "AND posted_by = %(poster)s" in sql:
                return MagicMock(result_rows=[(group_id,)])
            if "FROM documents WHERE doc_id" in sql:
                # First call (by username): miss. Second call (by group_id): hit.
                if not hasattr(dispatch, "_doc_calls"):
                    dispatch._doc_calls = 0
                dispatch._doc_calls += 1
                if dispatch._doc_calls == 1:
                    return MagicMock(result_rows=[])
                return MagicMock(result_rows=[doc_row])
            if "FROM group_contracts WHERE group_id" in sql:
                return MagicMock(result_rows=[group_row])
            if "FROM group_members WHERE group_id" in sql:
                return MagicMock(result_rows=[("testuser", "owner", "2026-01-01T00:00:00Z")])
            if "FROM doc_groups WHERE doc_id" in sql:
                return MagicMock(result_rows=[(group_id,)])
            raise AssertionError(f"unexpected query: {sql[:80]}")

        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.side_effect = dispatch
            resp = client.post(
                "/v3/update",
                json={
                    "token": token,
                    "doc_id": "doc-1",
                    "body": {"text": "updated"},
                },
            )
        assert resp.status_code == 200
        data = resp.json()
        # The write used the group's author_key (not the username)
        assert data["author_key"] == group_id

    def test_update_group_post_by_non_member_403(self, client, token):
        """Group-as-author: a user who did NOT post the group post (and has no
        role in the group) gets a 403 — the posted_by fallback finds the doc
        but the Gate 1 check fails."""
        group_id = "web10.app/groups/users/otheruser/theirgroup"
        original_created = datetime(2026, 1, 1)
        doc_row = (
            "doc-1",
            group_id,
            "posts",
            '{"text":"old"}',
            "",
            [],
            original_created,
            original_created,
            "none",
            "",
            "someoneelse",
        )
        group_row = (
            group_id,
            '[{"name": "owner", "permissions": {"*": ["readAll", "create"]}}]',
            "open",
            0,
            [],
            "hidden",
            original_created,
            original_created,
        )

        def dispatch(sql, params=None):
            if "AND posted_by = %(poster)s" in sql:
                return MagicMock(result_rows=[(group_id,)])
            if "FROM documents WHERE doc_id" in sql:
                if not hasattr(dispatch, "_doc_calls"):
                    dispatch._doc_calls = 0
                dispatch._doc_calls += 1
                if dispatch._doc_calls == 1:
                    return MagicMock(result_rows=[])
                return MagicMock(result_rows=[doc_row])
            if "FROM group_contracts WHERE group_id" in sql:
                return MagicMock(result_rows=[group_row])
            if "FROM group_members WHERE group_id" in sql:
                return MagicMock(result_rows=[])  # no role for testuser
            if "FROM doc_groups WHERE doc_id" in sql:
                return MagicMock(result_rows=[(group_id,)])
            raise AssertionError(f"unexpected query: {sql[:80]}")

        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.side_effect = dispatch
            resp = client.post(
                "/v3/update",
                json={
                    "token": token,
                    "doc_id": "doc-1",
                    "body": {"text": "hacked"},
                },
            )
        assert resp.status_code == 403


class TestDelete:
    def test_delete(self, client, token):
        mock_rows = [
            (
                "doc-1",
                "testuser",
                "posts",
                '{"text":"x"}',
                "",
                [],
                "hidden",
                datetime(2026, 1, 1),
                datetime(2026, 1, 1),
                "none",
                "",
            ),
        ]
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.return_value = MagicMock(result_rows=mock_rows)
            resp = client.post("/v3/delete", json={"token": token, "doc_id": "doc-1"})
        assert resp.status_code == 200
        assert resp.json()["status"] == "deleted"


# ---------------------------------------------------------------------------
# Groups
# ---------------------------------------------------------------------------


class TestCreateGroup:
    def test_create(self, client, token):
        with (
            patch("app.v3.services.clickhouse.get_group", return_value=None),
            patch("app.v3.services.clickhouse.get_group_member", return_value=None),
        ):
            resp = client.post(
                "/v3/groups/create",
                json={
                    "token": token,
                    "name": "Test Group",
                    "join_policy": "open",
                    "roles": [{"name": "member", "services": ["posts"], "permissions": ["readAll"]}],
                    "members": [{"member_key": "testuser", "role": "member"}],
                },
            )
        assert resp.status_code == 200
        assert "group_id" in resp.json()

    def test_create_is_idempotent(self, client, token):
        """Re-creating an existing group must not re-insert its contract/members."""
        created = {
            "group_id": "g1",
            "roles": [],
            "join_policy": "open",
            "created_at": "2026-01-01",
            "updated_at": "2026-01-01",
        }
        with (
            patch("app.v3.services.clickhouse.get_group", return_value=created),
            patch(
                "app.v3.services.clickhouse.get_group_member",
                return_value={"member_key": "testuser", "role": "member", "joined_at": "2026-01-01"},
            ),
            patch("app.v3.services.clickhouse.create_group") as mock_create,
            patch("app.v3.services.clickhouse.add_group_member") as mock_add,
        ):
            resp = client.post(
                "/v3/groups/create",
                json={
                    "token": token,
                    "name": "Test Group",
                    "join_policy": "open",
                    "roles": [{"name": "member", "services": ["posts"], "permissions": ["readAll"]}],
                    "members": [{"member_key": "testuser", "role": "member"}],
                },
            )
        assert resp.status_code == 200
        assert resp.json()["group_id"].endswith("test-group")
        mock_create.assert_not_called()
        mock_add.assert_not_called()

    def test_missing_fields(self, client, token):
        resp = client.post("/v3/groups/create", json={"token": token, "name": "Test"})
        assert resp.status_code == 422

    def test_create_passes_discoverable(self, client, token):
        with (
            patch("app.v3.services.clickhouse.get_group", return_value=None),
            patch("app.v3.services.clickhouse.get_group_member", return_value=None),
            patch("app.v3.services.clickhouse.create_group") as mock_create,
            patch("app.v3.services.clickhouse.add_group_member"),
        ):
            resp = client.post(
                "/v3/groups/create",
                json={
                    "token": token,
                    "name": "Test Group",
                    "join_policy": "invite_only",
                    "roles": [{"name": "member", "services": ["posts"], "permissions": ["readAll"]}],
                    "members": [{"member_key": "testuser", "role": "member"}],
                    "discoverable": True,
                },
            )
        assert resp.status_code == 200
        # the explicit discoverable is passed through (4th positional arg).
        assert mock_create.call_args[0][3] is True


class TestUpdateGroup:
    def test_set_discoverable(self, client, token):
        existing = {
            "group_id": "g1",
            "roles": [],
            "join_policy": "open",
            "discoverable": True,
            "created_at": "2026-01-01",
            "updated_at": "2026-01-01",
        }
        with (
            patch("app.v3.services.clickhouse.has_mgmt_permission", return_value=True),
            patch("app.v3.services.clickhouse.get_group", return_value=existing),
            patch("app.v3.services.clickhouse.update_group") as mock_update,
        ):
            resp = client.post(
                "/v3/groups/update",
                json={"token": token, "group_id": "g1", "discoverable": False},
            )
        assert resp.status_code == 200
        assert mock_update.call_args[1]["discoverable"] is False

    def test_discoverable_none_leaves_unchanged(self, client, token):
        existing = {
            "group_id": "g1",
            "roles": [],
            "join_policy": "open",
            "discoverable": True,
            "created_at": "2026-01-01",
            "updated_at": "2026-01-01",
        }
        with (
            patch("app.v3.services.clickhouse.has_mgmt_permission", return_value=True),
            patch("app.v3.services.clickhouse.get_group", return_value=existing),
            patch("app.v3.services.clickhouse.update_group") as mock_update,
        ):
            resp = client.post(
                "/v3/groups/update",
                json={"token": token, "group_id": "g1", "join_policy": "request"},
            )
        assert resp.status_code == 200
        # discoverable omitted → the existing value is preserved.
        assert mock_update.call_args[1]["discoverable"] is True

    def test_set_membership_visibility(self, client, token):
        existing = {
            "group_id": "g1",
            "roles": [],
            "join_policy": "open",
            "discoverable": False,
            "membership_visibility": "hidden",
            "created_at": "2026-01-01",
            "updated_at": "2026-01-01",
        }
        with (
            patch("app.v3.services.clickhouse.has_mgmt_permission", return_value=True),
            patch("app.v3.services.clickhouse.get_group", return_value=existing),
            patch("app.v3.services.clickhouse.update_group") as mock_update,
        ):
            resp = client.post(
                "/v3/groups/update",
                json={"token": token, "group_id": "g1", "membership_visibility": "public"},
            )
        assert resp.status_code == 200
        assert mock_update.call_args[1]["membership_visibility"] == "public"

    def test_membership_visibility_none_leaves_unchanged(self, client, token):
        existing = {
            "group_id": "g1",
            "roles": [],
            "join_policy": "open",
            "discoverable": False,
            "membership_visibility": "public",
            "created_at": "2026-01-01",
            "updated_at": "2026-01-01",
        }
        with (
            patch("app.v3.services.clickhouse.has_mgmt_permission", return_value=True),
            patch("app.v3.services.clickhouse.get_group", return_value=existing),
            patch("app.v3.services.clickhouse.update_group") as mock_update,
        ):
            resp = client.post(
                "/v3/groups/update",
                json={"token": token, "group_id": "g1", "join_policy": "request"},
            )
        assert resp.status_code == 200
        # omitted → the existing value is preserved (the D80 policy is sticky).
        assert mock_update.call_args[1]["membership_visibility"] == "public"

    @pytest.mark.parametrize(
        "payload",
        [
            {"roles": [{"name": "member", "permissions": {"group": ["manageRoles", "deleteGroup"]}}]},
            {"join_policy": "open"},
            {"discoverable": True},
            {"membership_visibility": "public"},
            {"tags": ["hijacked"]},
        ],
    )
    def test_plain_member_cannot_update_group_contract(self, client, token, payload):
        """Repro gate: a member without group manageRoles cannot overwrite roles,
        join policy, discoverability, tags, or membership visibility."""
        existing = {
            "group_id": "g1",
            "roles": [
                {"name": "owner", "permissions": {"group": ["manageRoles", "deleteGroup"]}},
                {"name": "member", "permissions": {"posts": ["readAll", "create"]}},
            ],
            "join_policy": "open",
            "discoverable": False,
            "membership_visibility": "hidden",
            "created_at": "2026-01-01",
            "updated_at": "2026-01-01",
        }
        with (
            patch(
                "app.v3.services.clickhouse.get_group_member",
                return_value={"member_key": "testuser", "role": "member"},
            ),
            patch("app.v3.services.clickhouse.get_group", return_value=existing),
            patch("app.v3.services.clickhouse.update_group") as mock_update,
        ):
            resp = client.post("/v3/groups/update", json={"token": token, "group_id": "g1", **payload})
        assert resp.status_code == 401
        mock_update.assert_not_called()

    def test_manager_with_manage_roles_can_update_group(self, client, token):
        existing = {
            "group_id": "g1",
            "roles": [
                {"name": "owner", "permissions": {"group": ["manageRoles", "deleteGroup"]}},
                {"name": "member", "permissions": {"posts": ["readAll"]}},
            ],
            "join_policy": "open",
            "discoverable": False,
            "membership_visibility": "hidden",
            "created_at": "2026-01-01",
            "updated_at": "2026-01-01",
        }
        with (
            patch(
                "app.v3.services.clickhouse.get_group_member",
                side_effect=lambda gid, mk: {"member_key": "testuser", "role": "owner"} if mk == "testuser" else None,
            ),
            patch("app.v3.services.clickhouse.get_group", return_value=existing),
            patch("app.v3.services.clickhouse.update_group", return_value=existing) as mock_update,
        ):
            resp = client.post(
                "/v3/groups/update",
                json={"token": token, "group_id": "g1", "discoverable": True},
            )
        assert resp.status_code == 200
        mock_update.assert_called_once()


class TestListGroups:
    def test_get(self, client, token):
        mock_rows = [("g1", "open", "admin", 5)]
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.return_value = MagicMock(result_rows=mock_rows)
            resp = client.post("/v3/groups/list", json={"token": token})
        assert resp.status_code == 200
        assert len(resp.json()) == 1

    def test_heals_own_followers_group_owner_row(self, client, token):
        # The dead-group ratchet: the caller's followers group is in their
        # /list (so the row exists) but their member row drifted to a
        # non-owner role — the /list read re-points it to owner (the
        # self-heal), so the client's ensureFollowers heal stops re-joining
        # as `member`.
        group_id = "web10.app/groups/users/testuser/followers"
        with (
            patch("app.v3.services.clickhouse.get_user_groups") as mock_groups,
            patch("app.v3.services.clickhouse.heal_followers_group_owner") as mock_heal,
        ):
            mock_groups.return_value = [
                {"group_id": group_id, "join_policy": "open", "tags": [], "my_role": "member", "member_count": 1},
            ]
            resp = client.post("/v3/groups/list", json={"token": token})
        assert resp.status_code == 200
        assert len(resp.json()) == 1
        # Phase A has not migrated local membership writers/readers. Listing
        # must heal the existing owner, not create a second principal row.
        mock_heal.assert_called_once_with(group_id, "testuser")

    def test_does_not_heal_other_users_groups(self, client, token):
        # Only the creator's own groups are healed — a followed user's
        # followers group is read, never touched.
        with (
            patch("app.v3.services.clickhouse.get_user_groups") as mock_groups,
            patch("app.v3.services.clickhouse.heal_followers_group_owner") as mock_heal,
        ):
            mock_groups.return_value = [
                {
                    "group_id": "web10.app/groups/users/someoneelse/followers",
                    "join_policy": "open",
                    "tags": [],
                    "my_role": "member",
                    "member_count": 3,
                },
            ]
            resp = client.post("/v3/groups/list", json={"token": token})
        assert resp.status_code == 200
        mock_heal.assert_not_called()


class TestGroupDirectory:
    """The public, minimal directory of discoverable groups (D53)."""

    def test_lists_discoverable_groups(self, client):
        with (
            patch(
                "app.v3.services.clickhouse.list_discoverable_groups",
                return_value=[
                    {
                        "group_id": "web10.app/groups/alice/jazz",
                        "join_policy": "open",
                        "roles": [{"name": "member", "permissions": ["readAll", "create"]}],
                    },
                ],
            ),
            patch(
                "app.v3.services.clickhouse._get_group_member_counts", return_value={"web10.app/groups/alice/jazz": 42}
            ),
        ):
            resp = client.get("/v3/groups/directory")
        assert resp.status_code == 200
        data = resp.json()
        assert len(data["groups"]) == 1
        g = data["groups"][0]
        assert g["group_id"] == "web10.app/groups/alice/jazz"
        assert g["name"] == "jazz"  # the slug (the face is app data, D60)
        assert g["owner"] == "alice"
        assert g["slug"] == "jazz"
        assert g["join_policy"] == "open"
        assert g["member_count"] == 42
        assert "readAll" in g["permission_summary"]
        # no face fields — the directory is generic (D60)
        assert "tags" not in g
        assert "description" not in g

    def test_name_is_the_slug(self, client):
        with (
            patch(
                "app.v3.services.clickhouse.list_discoverable_groups",
                return_value=[{"group_id": "web10.app/groups/bob/chess", "join_policy": "request", "roles": []}],
            ),
            patch("app.v3.services.clickhouse._get_group_member_counts", return_value={}),
        ):
            resp = client.get("/v3/groups/directory")
        assert resp.status_code == 200
        g = resp.json()["groups"][0]
        assert g["name"] == "chess"  # the slug
        assert g["owner"] == "bob"

    def test_created_group_shape_parses_owner_and_slug(self, client):
        """Created groups are {provider}/groups/users/{creator}/{slug} — the
        owner is the creator (after the 'users' segment), not 'users'."""
        with (
            patch(
                "app.v3.services.clickhouse.list_discoverable_groups",
                return_value=[
                    {"group_id": "api.localhost/groups/users/alice123/jazz-club", "join_policy": "open", "roles": []}
                ],
            ),
            patch("app.v3.services.clickhouse._get_group_member_counts", return_value={}),
        ):
            resp = client.get("/v3/groups/directory")
        assert resp.status_code == 200
        g = resp.json()["groups"][0]
        assert g["owner"] == "alice123"
        assert g["slug"] == "jazz-club"
        assert g["name"] == "jazz-club"  # the slug

    def test_empty(self, client):
        with (
            patch("app.v3.services.clickhouse.list_discoverable_groups", return_value=[]),
            patch("app.v3.services.clickhouse._get_group_member_counts", return_value={}),
        ):
            resp = client.get("/v3/groups/directory")
        assert resp.status_code == 200
        assert resp.json()["groups"] == []

    def test_sort_is_forwarded_and_page_bounds_are_validated(self, client):
        with patch("app.v3.services.clickhouse.list_discoverable_groups", return_value=[]) as read:
            response = client.get("/v3/groups/directory?sort=newest&limit=2&offset=3")
            assert response.status_code == 200
            assert response.json()["sort"] == "newest"
            read.assert_called_once_with(limit=2, offset=3, sort="newest", q="")
            for query in ["sort=updated_at", "limit=0", "limit=101", "offset=-1", "sort=popular%20DESC"]:
                assert client.get(f"/v3/groups/directory?{query}").status_code == 400


class TestGroupByUser:
    """D80: the public "what groups is user X in?" read (anon)."""

    def test_lists_public_memberships_with_metadata(self, client):
        with patch(
            "app.v3.services.clickhouse.get_user_public_groups",
            return_value=[
                {
                    "group_id": "api.localhost/groups/users/bob/followers",
                    "role": "member",
                    "joined_at": "2026-01-02T00:00:00Z",
                    "join_policy": "open",
                    "discoverable": False,
                    "tags": ["web10-social-followers"],
                },
            ],
        ) as m:
            resp = client.get("/v3/groups/by-user", params={"user": "alice"})
        assert resp.status_code == 200
        m.assert_called_once_with("alice", tag=None, limit=50, offset=0)
        data = resp.json()
        assert len(data["groups"]) == 1
        g = data["groups"][0]
        assert g["group_id"] == "api.localhost/groups/users/bob/followers"
        assert g["role"] == "member"
        assert g["joined_at"] == "2026-01-02T00:00:00Z"
        assert g["join_policy"] == "open"
        assert g["discoverable"] is False
        assert g["tags"] == ["web10-social-followers"]
        # the owner + slug are derived from the group_id
        assert g["owner"] == "bob"
        assert g["slug"] == "followers"

    def test_tag_filter_passthrough(self, client):
        with patch("app.v3.services.clickhouse.get_user_public_groups", return_value=[]) as m:
            resp = client.get("/v3/groups/by-user", params={"user": "alice", "tag": "web10-social-followers"})
        assert resp.status_code == 200
        m.assert_called_once_with("alice", tag="web10-social-followers", limit=50, offset=0)

    def test_count_covers_every_page(self, client):
        with (
            patch("app.v3.services.clickhouse.get_user_public_groups", return_value=[]),
            patch("app.v3.services.clickhouse.count_user_public_groups", return_value={"member": 240}) as m,
        ):
            resp = client.get("/v3/groups/by-user", params={"user": "api.localhost/alice", "tag": "t", "count": "true"})
        assert resp.json()["roles"] == {"member": 240}
        m.assert_called_once_with("alice", "t")

    def test_provider_username_form_normalizes_to_bare(self, client):
        """The documented ``provider/username`` form resolves to the same rows
        as the bare username — the node stores ``member_key`` as the bare
        username (the JWT claim), so the endpoint must normalize before the
        exact-match read. Without this, the full form matches nothing (the
        Following tab renders empty for a logged-in user)."""
        with patch("app.v3.services.clickhouse.get_user_public_groups", return_value=[]) as m:
            resp = client.get("/v3/groups/by-user", params={"user": "api.localhost/alice"})
        assert resp.status_code == 200
        m.assert_called_once_with("alice", tag=None, limit=50, offset=0)

    def test_pagination_passthrough(self, client):
        with patch("app.v3.services.clickhouse.get_user_public_groups", return_value=[]) as m:
            resp = client.get("/v3/groups/by-user", params={"user": "alice", "limit": 10, "offset": 20})
        assert resp.status_code == 200
        m.assert_called_once_with("alice", tag=None, limit=10, offset=20)

    def test_group_id_member_key_passes_through(self, client):
        """A group_id is a legitimate member key (a group can be a member of
        another group — e.g. a group collection's owner is the group). The node
        stores it verbatim, so the by-user read must match it verbatim, not
        strip it to its last segment (which would match nothing). This is the
        by-group read a group's public collections are enumerated by."""
        group_id = "api.localhost/groups/users/bob/synthwave-sessions"
        with patch("app.v3.services.clickhouse.get_user_public_groups", return_value=[]) as m:
            resp = client.get("/v3/groups/by-user", params={"user": group_id})
        assert resp.status_code == 200
        # the full group_id is passed through (not stripped to "synthwave-sessions").
        m.assert_called_once_with(group_id, tag=None, limit=50, offset=0)


class TestGroupDetail:
    """The flexible, principal-based group detail (D53, unlisted-model)."""

    _GROUP = {
        "group_id": "web10.app/groups/alice/jazz",
        "roles": [{"name": "member", "permissions": ["readAll"]}],
        "join_policy": "open",
        "discoverable": False,  # non-discoverable on purpose — the unlisted case
        "created_at": "2026-01-01",
        "updated_at": "2026-01-01",
    }
    _ID = "web10.app/groups/alice/jazz"

    def _apply(self, is_member, posts=None):
        return (
            patch("app.v3.services.clickhouse.get_group", return_value=self._GROUP),
            patch("app.v3.services.clickhouse._get_group_member_counts", return_value={self._ID: 7}),
            patch("app.v3.services.clickhouse.is_group_member", return_value=is_member),
            patch("app.v3.services.clickhouse.read_documents_in_groups", return_value=posts or []),
        )

    def test_nonexistent_group_404s(self, client):
        with patch("app.v3.services.clickhouse.get_group", return_value=None):
            resp = client.get("/v3/groups/detail", params={"group_id": "web10.app/groups/nobody/nope"})
        assert resp.status_code == 404

    def test_non_discoverable_group_is_reachable(self, client):
        """Unlisted-model: a discoverable=False group does NOT 404."""
        p1, p2, p3, p4 = self._apply(is_member=False)
        with p1, p2, p3, p4:
            resp = client.get("/v3/groups/detail", params={"group_id": self._ID})
        assert resp.status_code == 200
        data = resp.json()
        assert data["discoverable"] is False
        assert data["name"] == "jazz"  # the slug (the face is app data, D60)
        assert data["member_count"] == 7
        assert data["posts_state"] == "join_to_view"
        assert data["posts"] == []

    def test_member_sees_posts(self, client, token):
        posts = [{"doc_id": "p1", "author_key": "web10.app/users/alice", "body": {"text": "hi"}}]
        p1, p2, p3, p4 = self._apply(is_member=True, posts=posts)
        with p1, p2, p3, p4:
            resp = client.get("/v3/groups/detail", params={"group_id": self._ID, "token": token})
        assert resp.status_code == 200
        data = resp.json()
        assert data["is_member"] is True
        assert data["posts_state"] == "ok"
        assert data["posts"] == posts

    def test_anon_reads_as_anon(self, client):
        """No token → principal is anon; a non-member anon gets "join to view"."""
        p1, p2, p3, p4 = self._apply(is_member=False)
        with p1, p2, p3, p4:
            resp = client.get("/v3/groups/detail", params={"group_id": self._ID})
        assert resp.status_code == 200
        assert resp.json()["posts_state"] == "join_to_view"


class TestJoinGroup:
    def test_open_join(self, client, token):
        mock_rows = [("g1", '{"roles":[]}', "open", 1, [], "hidden", datetime(2026, 1, 1), datetime(2026, 1, 1))]
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.return_value = MagicMock(result_rows=mock_rows)
            resp = client.post("/v3/groups/join", json={"token": token, "group_id": "g1"})
        assert resp.status_code == 200
        assert resp.json()["role"] == "member"

    def test_request_join(self, client, token):
        mock_rows = [("g1", '{"roles":[]}', "request", 1, [], "hidden", datetime(2026, 1, 1), datetime(2026, 1, 1))]
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.return_value = MagicMock(result_rows=mock_rows)
            resp = client.post("/v3/groups/join", json={"token": token, "group_id": "g1"})
        assert resp.status_code == 200
        assert resp.json()["status"] == "pending"

    def test_invite_only_join(self, client, token):
        mock_rows = [("g1", '{"roles":[]}', "invite_only", 0, [], "hidden", datetime(2026, 1, 1), datetime(2026, 1, 1))]
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.return_value = MagicMock(result_rows=mock_rows)
            resp = client.post("/v3/groups/join", json={"token": token, "group_id": "g1"})
        assert resp.status_code == 401


class TestAcceptInvite:
    def test_accept(self, client, token):
        with (
            patch("app.v3.services.clickhouse.has_pending_or_invited_request", return_value=True),
            patch(
                "app.v3.services.clickhouse.get_pending_requests",
                return_value=[
                    {"requester_key": "testuser", "status": "invited", "role": "editor", "requested_at": "2026-01-01"}
                ],
            ),
        ):
            resp = client.post("/v3/groups/accept-invite", json={"token": token, "group_id": "g1"})
        assert resp.status_code == 200
        assert resp.json()["role"] == "editor"

    def test_accept_no_role_uses_member(self, client, token):
        with (
            patch("app.v3.services.clickhouse.has_pending_or_invited_request", return_value=True),
            patch(
                "app.v3.services.clickhouse.get_pending_requests",
                return_value=[
                    {"requester_key": "testuser", "status": "invited", "role": "", "requested_at": "2026-01-01"}
                ],
            ),
        ):
            resp = client.post("/v3/groups/accept-invite", json={"token": token, "group_id": "g1"})
        assert resp.status_code == 200
        assert resp.json()["role"] == "member"

    def test_no_invite(self, client, token):
        with patch("app.v3.services.clickhouse.has_pending_or_invited_request", return_value=False):
            resp = client.post("/v3/groups/accept-invite", json={"token": token, "group_id": "g1"})
        assert resp.status_code == 401


class TestDeclineInvite:
    def test_decline(self, client, token):
        with patch("app.v3.services.clickhouse.has_pending_or_invited_request", return_value=True):
            resp = client.post("/v3/groups/decline-invite", json={"token": token, "group_id": "g1"})
        assert resp.status_code == 200
        assert resp.json()["status"] == "declined"

    def test_no_invite(self, client, token):
        with patch("app.v3.services.clickhouse.has_pending_or_invited_request", return_value=False):
            resp = client.post("/v3/groups/decline-invite", json={"token": token, "group_id": "g1"})
        assert resp.status_code == 401


class TestLeaveGroup:
    def test_leave(self, client, token):
        resp = client.post("/v3/groups/leave", json={"token": token, "group_id": "g1"})
        assert resp.status_code == 200
        assert resp.json()["status"] == "left"


class TestHealGroupOwner:
    """The "dead group" heal: re-point the group's ownership to its creator."""

    GROUP = {
        "group_id": "api.localhost/groups/users/testuser/mine",
        "roles": [{"name": "owner", "permissions": {"group": ["manageRoles", "deleteGroup"]}}],
        "join_policy": "open",
        "discoverable": False,
        "tags": ["web10-social-group"],
        "membership_visibility": "hidden",
        "created_at": "2026-01-01",
        "updated_at": "2026-01-01",
    }

    def test_creator_can_heal(self, client, token):
        with (
            patch("app.v3.services.clickhouse.get_group", return_value=self.GROUP),
            patch("app.v3.services.clickhouse.ensure_creator_owner") as mock_heal,
        ):
            resp = client.post(
                "/v3/groups/heal-owner",
                json={"token": token, "group_id": self.GROUP["group_id"]},
            )
        assert resp.status_code == 200
        assert resp.json()["status"] == "healed"
        # The creator (testuser, from the group_id) is re-pointed to owner.
        mock_heal.assert_called_once_with(self.GROUP["group_id"], "testuser", self.GROUP["roles"])

    def test_non_creator_cannot_heal(self, client, token):
        other = {**self.GROUP, "group_id": "api.localhost/groups/users/alice/mine"}
        with (
            patch("app.v3.services.clickhouse.get_group", return_value=other),
            patch("app.v3.services.clickhouse.ensure_creator_owner") as mock_heal,
        ):
            resp = client.post(
                "/v3/groups/heal-owner",
                json={"token": token, "group_id": other["group_id"]},
            )
        # The creator (alice) != the caller (testuser) → denied.
        assert resp.status_code == 401
        mock_heal.assert_not_called()

    def test_group_not_found(self, client, token):
        with patch("app.v3.services.clickhouse.get_group", return_value=None):
            resp = client.post(
                "/v3/groups/heal-owner",
                json={"token": token, "group_id": self.GROUP["group_id"]},
            )
        assert resp.status_code == 404


class TestJoinRequests:
    """Join request approval/denial endpoints (owner/moderator only)."""

    def test_list_join_requests(self, client, token):
        mock_group = [
            (
                "g1",
                '[{"name":"admin","permissions":["assignRoles"]}]',
                "open",
                1,
                [],
                "hidden",
                datetime(2026, 1, 1),
                datetime(2026, 1, 1),
            )
        ]
        mock_requests = [("bob", "pending", "", datetime(2026, 1, 1))]
        with (
            patch("app.v3.services.clickhouse.client") as mock_ch,
            # D58 management gate: the admin holds assignRoles (gate logic is
            # unit-tested in test_v3_access.py; here we isolate the endpoint).
            patch("app.v3.services.clickhouse.has_mgmt_permission", return_value=True),
        ):
            mock_ch.query.side_effect = [
                MagicMock(result_rows=mock_group),
                MagicMock(result_rows=mock_requests),
            ]
            resp = client.post("/v3/groups/requests/join/list", json={"token": token, "group_id": "g1"})
        assert resp.status_code == 200
        assert resp.json()[0]["requester_key"] == "bob"

    def test_list_join_requests_no_permission(self, client, token):
        mock_group = [
            (
                "g1",
                '[{"name":"member","permissions":["readAll"]}]',
                "open",
                1,
                [],
                "hidden",
                datetime(2026, 1, 1),
                datetime(2026, 1, 1),
            )
        ]
        with (
            patch("app.v3.services.clickhouse.client") as mock_ch,
            # D58: the member role has no management op under the 'group' key.
            patch("app.v3.services.clickhouse.has_mgmt_permission", return_value=False),
        ):
            mock_ch.query.side_effect = [
                MagicMock(result_rows=mock_group),
            ]
            resp = client.post("/v3/groups/requests/join/list", json={"token": token, "group_id": "g1"})
        assert resp.status_code == 401

    def test_approve_join_request(self, client, token):
        mock_group = [
            (
                "g1",
                '[{"name":"admin","permissions":["assignRoles"]}]',
                "open",
                1,
                [],
                "hidden",
                datetime(2026, 1, 1),
                datetime(2026, 1, 1),
            )
        ]
        with (
            patch("app.v3.services.clickhouse.client") as mock_ch,
            patch("app.v3.services.clickhouse.has_mgmt_permission", return_value=True),
            patch("app.v3.services.clickhouse.has_pending_or_invited_request", return_value=True),
            patch(
                "app.v3.services.clickhouse.get_pending_requests",
                return_value=[
                    {"requester_key": "bob", "status": "invited", "role": "editor", "requested_at": "2026-01-01"}
                ],
            ),
        ):
            mock_ch.query.side_effect = [
                MagicMock(result_rows=mock_group),
            ]
            resp = client.post(
                "/v3/groups/requests/join/approve",
                json={"token": token, "group_id": "g1", "requester_key": "bob"},
            )
        assert resp.status_code == 200
        assert resp.json()["status"] == "approved"
        assert resp.json()["role"] == "editor"

    def test_approve_no_request(self, client, token):
        mock_group = [
            (
                "g1",
                '[{"name":"admin","permissions":["assignRoles"]}]',
                "open",
                1,
                [],
                "hidden",
                datetime(2026, 1, 1),
                datetime(2026, 1, 1),
            )
        ]
        with (
            patch("app.v3.services.clickhouse.client") as mock_ch,
            patch("app.v3.services.clickhouse.has_mgmt_permission", return_value=True),
            patch("app.v3.services.clickhouse.has_pending_or_invited_request", return_value=False),
        ):
            mock_ch.query.side_effect = [
                MagicMock(result_rows=mock_group),
            ]
            resp = client.post(
                "/v3/groups/requests/join/approve",
                json={"token": token, "group_id": "g1", "requester_key": "bob"},
            )
        assert resp.status_code == 401

    def test_deny_join_request(self, client, token):
        mock_group = [
            (
                "g1",
                '[{"name":"admin","permissions":["assignRoles"]}]',
                "open",
                1,
                [],
                "hidden",
                datetime(2026, 1, 1),
                datetime(2026, 1, 1),
            )
        ]
        with (
            patch("app.v3.services.clickhouse.client") as mock_ch,
            patch("app.v3.services.clickhouse.has_mgmt_permission", return_value=True),
            patch("app.v3.services.clickhouse.has_pending_or_invited_request", return_value=True),
        ):
            mock_ch.query.side_effect = [
                MagicMock(result_rows=mock_group),
            ]
            resp = client.post(
                "/v3/groups/requests/join/deny",
                json={"token": token, "group_id": "g1", "requester_key": "bob"},
            )
        assert resp.status_code == 200
        assert resp.json()["status"] == "denied"

    def test_deny_no_request(self, client, token):
        mock_group = [
            (
                "g1",
                '[{"name":"admin","permissions":["assignRoles"]}]',
                "open",
                1,
                [],
                "hidden",
                datetime(2026, 1, 1),
                datetime(2026, 1, 1),
            )
        ]
        with (
            patch("app.v3.services.clickhouse.client") as mock_ch,
            patch("app.v3.services.clickhouse.has_mgmt_permission", return_value=True),
            patch("app.v3.services.clickhouse.has_pending_or_invited_request", return_value=False),
        ):
            mock_ch.query.side_effect = [
                MagicMock(result_rows=mock_group),
            ]
            resp = client.post(
                "/v3/groups/requests/join/deny",
                json={"token": token, "group_id": "g1", "requester_key": "bob"},
            )
        assert resp.status_code == 401


class TestInviteMember:
    def test_invite(self, client, token):
        mock_group = [
            (
                "g1",
                '[{"name":"admin","permissions":["assignRoles"]}]',
                "open",
                1,
                [],
                "hidden",
                datetime(2026, 1, 1),
                datetime(2026, 1, 1),
            )
        ]
        with (
            patch("app.v3.services.clickhouse.client") as mock_ch,
            patch("app.v3.services.clickhouse.has_mgmt_permission", return_value=True),
        ):
            mock_ch.query.side_effect = [
                MagicMock(result_rows=mock_group),
            ]
            resp = client.post(
                "/v3/groups/invite",
                json={
                    "token": token,
                    "group_id": "g1",
                    "member_key": "bob",
                    "role": "member",
                },
            )
        assert resp.status_code == 200
        data = resp.json()
        assert data["invited_key"] == "bob"
        assert data["status"] == "invited"

    def test_invite_no_permission(self, client, token):
        mock_group = [
            (
                "g1",
                '[{"name":"member","permissions":[]}]',
                "open",
                1,
                [],
                "hidden",
                datetime(2026, 1, 1),
                datetime(2026, 1, 1),
            )
        ]
        with (
            patch("app.v3.services.clickhouse.client") as mock_ch,
            # D58: the member role has no management op under the 'group' key.
            patch("app.v3.services.clickhouse.has_mgmt_permission", return_value=False),
        ):
            mock_ch.query.side_effect = [
                MagicMock(result_rows=mock_group),
            ]
            resp = client.post(
                "/v3/groups/invite",
                json={
                    "token": token,
                    "group_id": "g1",
                    "member_key": "bob",
                    "role": "member",
                },
            )
        assert resp.status_code == 401


# ---------------------------------------------------------------------------
# App Contracts
# ---------------------------------------------------------------------------


class TestAppContracts:
    def test_add(self, client, token):
        resp = client.post(
            "/v3/app-contracts/add",
            json={
                "token": token,
                "allowed_origin": "myapp.com",
                "permissions": {"posts": ["readAll", "create"], "playlists": ["readAll"]},
            },
            headers={"Origin": "https://auth.localhost"},
        )
        assert resp.status_code == 200
        assert resp.json()["allowed_origin"] == "myapp.com"
        assert "posts" in resp.json()["permissions"]

    def test_add_missing_permissions(self, client, token):
        resp = client.post(
            "/v3/app-contracts/add",
            json={
                "token": token,
                "allowed_origin": "myapp.com",
            },
            headers={"Origin": "https://auth.localhost"},
        )
        assert resp.status_code == 422

    def test_add_rejected_non_authenticator(self, client, token):
        resp = client.post(
            "/v3/app-contracts/add",
            json={
                "token": token,
                "allowed_origin": "myapp.com",
                "permissions": {"posts": ["readAll"]},
            },
            headers={"Origin": "https://malicious.example.com"},
        )
        assert resp.status_code == 403

    def test_list(self, client, token):
        mock_rows = [("myapp.com", "", '{"posts": ["readAll"]}')]
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.return_value = MagicMock(result_rows=mock_rows)
            resp = client.post("/v3/app-contracts/list", json={"token": token})
        assert resp.status_code == 200
        assert len(resp.json()) == 1
        assert resp.json()[0]["allowed_origin"] == "myapp.com"
        assert resp.json()[0]["client_id"] == ""

    def test_revoke_by_origin(self, client, token):
        resp = client.post(
            "/v3/app-contracts/revoke",
            json={"token": token, "allowed_origin": "myapp.com"},
            headers={"Origin": "https://auth.localhost"},
        )
        assert resp.status_code == 200
        assert resp.json()["status"] == "revoked"

    def test_revoke_all(self, client, token):
        resp = client.post(
            "/v3/app-contracts/revoke",
            json={"token": token},
            headers={"Origin": "https://auth.localhost"},
        )
        assert resp.status_code == 200
        assert resp.json()["status"] == "revoked"


# ---------------------------------------------------------------------------
# Blocking
# ---------------------------------------------------------------------------


class TestBlocking:
    def test_block(self, client, token):
        resp = client.post("/v3/block", json={"token": token, "blocked_key": "bob"})
        assert resp.status_code == 200
        assert resp.json()["blocked_key"] == "bob"

    def test_unblock(self, client, token):
        resp = client.post("/v3/unblock", json={"token": token, "blocked_key": "bob"})
        assert resp.status_code == 200


# ---------------------------------------------------------------------------
# Sharing
# ---------------------------------------------------------------------------


class TestSharing:
    def test_disable_sharing(self, client, token):
        resp = client.post(
            "/v3/groups/sharing/set",
            json={
                "token": token,
                "group_id": "g1",
                "enabled": False,
            },
        )
        assert resp.status_code == 200
        assert resp.json()["sharing_enabled"] is False

    def test_enable_sharing(self, client, token):
        resp = client.post(
            "/v3/groups/sharing/set",
            json={
                "token": token,
                "group_id": "g1",
                "enabled": True,
            },
        )
        assert resp.status_code == 200
        assert resp.json()["sharing_enabled"] is True


# ---------------------------------------------------------------------------
# Read by doc_id
# ---------------------------------------------------------------------------


class TestReadById:
    def test_read_by_id(self, client, token):
        mock_rows = [
            ("doc-1", "bob", '{"text":"hello"}', [], datetime(2026, 1, 1), "", "none", "", "bob"),
        ]
        with (
            patch("app.v3.services.clickhouse.client") as mock_ch,
            patch("app.v3.services.clickhouse.get_doc_groups", return_value=["g1"]),
            patch("app.v3.services.clickhouse.readable_groups", return_value=["g1"]),
        ):
            mock_ch.query.return_value = MagicMock(result_rows=mock_rows)
            resp = client.post(
                "/v3/read",
                json={
                    "token": token,
                    "doc_id": "doc-1",
                    "service": "posts",
                },
            )
        assert resp.status_code == 200
        assert resp.json()["doc_id"] == "doc-1"

    def test_read_by_id_not_found(self, client, token):
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.return_value = MagicMock(result_rows=[])
            resp = client.post(
                "/v3/read",
                json={
                    "token": token,
                    "doc_id": "doc-1",
                    "service": "posts",
                },
            )
        assert resp.status_code == 404


# ---------------------------------------------------------------------------
# Groups: manages
# ---------------------------------------------------------------------------


class TestGroupsManages:
    def test_manages(self, client, token):
        mock_rows = [
            (
                "g1",
                "open",
                '[{"name": "admin", "services": ["*"], "permissions": ["readAll", "manageRoles"]}]',
                1,
                "admin",
            )
        ]
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.side_effect = [
                MagicMock(result_rows=mock_rows),
                MagicMock(result_rows=[("g1", 5)]),
            ]
            resp = client.post("/v3/groups/manages", json={"token": token})
        assert resp.status_code == 200
        assert len(resp.json()) == 1
        assert resp.json()[0]["discoverable"] is True


# ---------------------------------------------------------------------------
# Groups: members list (getMembers)
# ---------------------------------------------------------------------------


class TestGroupMembersList:
    def test_list_members(self, client, token):
        # D80: the endpoint now calls get_group first (the visibility gate). A
        # hidden (default) group keeps the existing member-only gate:
        # get_group → get_group_member (membership check) → get_group_members.
        mock_group = [("g1", '{"roles":[]}', "open", 0, [], "hidden", datetime(2026, 1, 1), datetime(2026, 1, 1))]
        mock_member = [("testuser", "admin", datetime(2026, 1, 1))]
        mock_members = [("alice", "member", datetime(2026, 1, 1)), ("bob", "member", datetime(2026, 1, 2))]
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.side_effect = [
                MagicMock(result_rows=mock_group),
                MagicMock(result_rows=mock_member),
                MagicMock(result_rows=mock_members),
            ]
            resp = client.post("/v3/groups/members/list", json={"token": token, "group_id": "g1"})
        assert resp.status_code == 200
        assert len(resp.json()) == 2

    def test_list_members_public_anon(self, client):
        # D80: a public-visibility group's member list is anon-readable — no
        # token, no membership check. The endpoint calls get_group (public) and
        # skips straight to get_group_members.
        mock_group = [("g1", '{"roles":[]}', "open", 0, [], "public", datetime(2026, 1, 1), datetime(2026, 1, 1))]
        mock_members = [("alice", "member", datetime(2026, 1, 1)), ("bob", "member", datetime(2026, 1, 2))]
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.side_effect = [
                MagicMock(result_rows=mock_group),
                MagicMock(result_rows=mock_members),
            ]
            resp = client.post("/v3/groups/members/list", json={"group_id": "g1"})
        assert resp.status_code == 200
        assert len(resp.json()) == 2

    def test_list_members_hidden_requires_member(self, client):
        # D80: a hidden group with no token → the membership gate fails (CRUD).
        mock_group = [("g1", '{"roles":[]}', "open", 0, [], "hidden", datetime(2026, 1, 1), datetime(2026, 1, 1))]
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.side_effect = [
                MagicMock(result_rows=mock_group),
            ]
            resp = client.post("/v3/groups/members/list", json={"group_id": "g1"})
        assert resp.status_code == 401


class TestCountGroupMembers:
    """Counts follow the member list's visibility: nothing a reader could not already list."""

    def ask(self, client, body, roles=(), visibility=(), sizes=None, found=()):
        with (
            patch("app.v3.services.clickhouse.client") as db,
            patch("app.v3.services.indexes.group_sizes", return_value=sizes or {}) as counted,
        ):
            answers = [roles] if body.get("token") else []
            db.query.side_effect = [MagicMock(result_rows=list(rows)) for rows in (*answers, visibility, found)]
            return client.post("/v3/groups/members/count", json=body), counted

    def test_hidden_group_is_left_out_like_a_missing_one(self, client):
        resp, counted = self.ask(
            client,
            {"group_ids": ["open", "secret", "none"]},
            (),
            [("open", "public"), ("secret", "hidden")],
            {"open": (4, {"member": 3})},
        )
        assert resp.json() == {"groups": {"open": {"joined": {"member": 3}, "my_role": None, "matching": 0}}}
        counted.assert_called_once_with(["open"])  # the hidden one is never counted

    def test_member_sees_a_hidden_group(self, client, token):
        resp, _ = self.ask(
            client,
            {"token": token, "group_ids": ["secret"], "members": ["bob"]},
            [("secret", "member")],
            [("secret", "hidden")],
            {"secret": (2, {"member": 2})},
            [("secret", "bob")],
        )
        assert resp.json()["groups"]["secret"] == {"joined": {"member": 2}, "my_role": "member", "matching": 1}

    def test_bad_token_is_refused_not_read_as_anon(self, client):
        assert self.ask(client, {"token": "junk", "group_ids": ["open"]})[0].status_code == 401

    def test_limits(self, client):
        for body in ({"group_ids": []}, {"group_ids": ["g"] * 101}, {"group_ids": ["g"], "members": ["m"] * 5001}):
            assert self.ask(client, body)[0].status_code == 422


# ---------------------------------------------------------------------------
# Block in group
# ---------------------------------------------------------------------------


class TestBlockInGroup:
    def test_block_in_group(self, client, token):
        resp = client.post(
            "/v3/groups/block",
            json={
                "token": token,
                "group_id": "g1",
                "blocked_key": "bob",
            },
        )
        assert resp.status_code == 200
        assert resp.json()["blocked_key"] == "bob"
        assert resp.json()["group_id"] == "g1"

    def test_unblock_in_group(self, client, token):
        resp = client.post(
            "/v3/groups/unblock",
            json={
                "token": token,
                "group_id": "g1",
                "blocked_key": "bob",
            },
        )
        assert resp.status_code == 200


# ---------------------------------------------------------------------------
# Node stats
# ---------------------------------------------------------------------------


class TestNodeStats:
    def test_stats(self, client):
        """Public D49 shape: counts, storage, app visits and active users. No per-app
        array — that moved to /v3/apps/list (paginated)."""
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.side_effect = [
                MagicMock(result_rows=[(42,)]),  # users
                MagicMock(result_rows=[(100,)]),  # documents
                MagicMock(result_rows=[(5,)]),  # groups
                MagicMock(result_rows=[(3,)]),  # app_count
                MagicMock(result_rows=[(1024,)]),  # storage
                MagicMock(result_rows=[(256, 7, 40, 90, 120)]),  # visits, active users 1d/30d/90d/1y
            ]
            with patch("app.v3.services.clickhouse.total_s3_size", return_value=512):
                resp = client.post("/v3/stats", json={})
        assert resp.status_code == 200
        data = resp.json()
        assert data["users"] == 42
        assert data["documents"] == 100
        assert data["groups"] == 5
        assert data["app_count"] == 3
        assert data["app_visits"] == 256
        assert data["active_users"] == {"users_1d": 7, "users_30d": 40, "users_90d": 90, "users_1y": 120}
        assert data["storage"] == 1536  # 1024 clickhouse + 512 s3
        assert "apps" not in data  # per-app list moved to /v3/apps/list

    def test_stats_macro_active_users_all_zero_when_no_visits(self, client, token):
        """No app_visits rows → the macro active-user set is all zeros (not an error)."""
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.side_effect = [
                MagicMock(result_rows=[(1,)]),  # users
                MagicMock(result_rows=[(1,)]),  # documents
                MagicMock(result_rows=[(1,)]),  # groups
                MagicMock(result_rows=[(0,)]),  # app_count
                MagicMock(result_rows=[(0,)]),  # storage
                MagicMock(result_rows=[]),  # active_users — no rows
            ]
            with patch("app.v3.services.clickhouse.total_s3_size", return_value=0):
                resp = client.post("/v3/stats", json={"token": token})
        assert resp.status_code == 200
        assert resp.json()["app_visits"] == 0
        assert resp.json()["active_users"] == {"users_1d": 0, "users_30d": 0, "users_90d": 0, "users_1y": 0}

    def test_stats_survives_object_store_outage(self, client, token):
        """Anti-test for the v3 brick: /v3/stats must not hang or 500 when
        the object store is unreachable. storage = ClickHouse bytes + MinIO
        scan; the scan failing degrades to ClickHouse-only, response still lands."""
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.side_effect = [
                MagicMock(result_rows=[(42,)]),  # users
                MagicMock(result_rows=[(100,)]),  # documents
                MagicMock(result_rows=[(5,)]),  # groups
                MagicMock(result_rows=[(3,)]),  # app_count
                MagicMock(result_rows=[(1024,)]),  # storage
                MagicMock(result_rows=[(0, 0, 0, 0, 0)]),  # visits and active users
            ]
            with patch("app.v3.services.clickhouse.total_s3_size", side_effect=ConnectionError("minio down")):
                resp = client.post("/v3/stats", json={"token": token})
        assert resp.status_code == 200
        assert resp.json()["storage"] == 1024  # ClickHouse bytes only


# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------


class TestSignup:
    def test_signup(self, client):
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            # create_user makes two queries: the existing-user count, then
            # get_group (the discover-group auto-enroll guard). Return a valid
            # group row for the second so the contract is treated as present.
            group_row = (
                "web10.app/groups/web10/discover",
                "[]",
                "open",
                1,
                [],
                "hidden",
                datetime(2026, 1, 1),
                datetime(2026, 1, 1),
            )
            mock_ch.query.side_effect = [
                MagicMock(result_rows=[(0,)]),
                MagicMock(result_rows=[group_row]),
            ]
            with patch("app.v3.endpoints.auth.get_password_hash", return_value="hash123"):
                with patch("app.v3.endpoints.auth.effective_config", return_value={"require_contact": False}):
                    resp = client.post(
                        "/v3/signup",
                        json={
                            "username": "alice",
                            "password": "secret",
                            "phone": "+1234567890",
                        },
                    )
        assert resp.status_code == 200
        assert resp.json()["username"] == "alice"

    def test_signup_lowercases_username(self, client):
        """Uppercase input is lowercased before validation + storage (case-insensitive)."""
        with patch("app.v3.services.clickhouse.create_user") as cu:
            cu.return_value = {"username": "alice", "phone": "", "email": ""}
            with patch("app.v3.endpoints.auth.effective_config", return_value={"require_contact": False}):
                resp = client.post("/v3/signup", json={"username": "Alice", "password": "secret"})
        assert resp.status_code == 200
        assert cu.call_args.kwargs["username"] == "alice"

    def test_signup_no_password(self, client):
        resp = client.post(
            "/v3/signup",
            json={"username": "alice"},
        )
        assert resp.status_code == 422


class TestLogin:
    def test_login(self, client):
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.return_value = MagicMock(
                result_rows=[("alice", "hash123", "", 0, "", 0, datetime(2026, 1, 1))]
            )
            with patch("app.v3.endpoints.auth.get_password_hash", return_value="hash123"):
                with patch("app.v3.services.clickhouse.authenticate_user", return_value=True):
                    resp = client.post(
                        "/v3/login",
                        json={"username": "alice", "password": "test123"},
                    )
        assert resp.status_code == 200
        assert "token" in resp.json()

    def test_login_lowercases_username(self, client):
        """Uppercase input is lowercased before authentication (case-insensitive)."""
        with patch("app.v3.services.clickhouse.authenticate_user", return_value=True) as au:
            resp = client.post("/v3/login", json={"username": "Alice", "password": "test123"})
        assert resp.status_code == 200
        assert "token" in resp.json()
        au.assert_called_once_with("alice", "test123")


class TestChangePass:
    def test_change_pass(self, client, token):
        with patch("app.v3.services.clickhouse.authenticate_user", return_value=True):
            with patch("app.v3.endpoints.auth.get_password_hash", return_value="new_hash"):
                resp = client.post(
                    "/v3/change-pass",
                    json={"token": token, "password": "old", "new_pass": "new"},
                )
        assert resp.status_code == 200


class TestChangePhone:
    def test_change_phone(self, client, token):
        resp = client.post(
            "/v3/change-phone",
            json={"token": token, "phone": "+1987654321"},
        )
        assert resp.status_code == 200
        assert resp.json()["phone"] == "+1987654321"


class TestSetEmail:
    def test_set_email(self, client, token):
        resp = client.post(
            "/v3/set-email",
            json={"token": token, "email": "a@b.com"},
        )
        assert resp.status_code == 200


class TestVerifyPhone:
    def test_verify_phone_rejects_wrong_code(self, client, token):
        """A wrong verification code must NOT mark the user's phone verified."""
        import app.exceptions as exceptions

        with (
            patch("app.v3.endpoints.account.ch.get_phone_number", return_value="+15551234567"),
            patch("app.services.contact_delivery.check_code", side_effect=exceptions.WRONG_CODE) as check,
            patch("app.v3.endpoints.account.ch.verify_phone") as vp,
        ):
            resp = client.post("/v3/verify-phone", json={"token": token, "code": "000000"})
        assert resp.status_code == 401
        check.assert_called_once_with("+15551234567", "000000")
        vp.assert_not_called()

    def test_verify_phone_requires_phone_number(self, client, token):
        with (
            patch("app.v3.endpoints.account.ch.get_phone_number", return_value=None),
            patch("app.v3.endpoints.account.ch.verify_phone") as vp,
        ):
            resp = client.post("/v3/verify-phone", json={"token": token, "code": "123456"})
        assert resp.status_code == 401
        assert resp.json()["detail"] == "phone number missing"
        vp.assert_not_called()

    def test_verify_phone(self, client, token):
        with (
            patch("app.v3.endpoints.account.ch.get_phone_number", return_value="+15551234567"),
            patch("app.services.contact_delivery.check_code", return_value="sid-ok") as check,
            patch("app.v3.endpoints.account.ch.verify_phone") as vp,
        ):
            resp = client.post("/v3/verify-phone", json={"token": token, "code": "123456"})
        assert resp.status_code == 200
        assert resp.json() == {"phone_verified": True}
        check.assert_called_once_with("+15551234567", "123456")
        vp.assert_called_once()


class TestVerifyEmail:
    def test_verify_email_rejects_wrong_code(self, client, token):
        """A wrong verification code must NOT mark the user's email verified."""
        import app.exceptions as exceptions

        with (
            patch("app.v3.endpoints.account.ch.get_user_profile", return_value={"email": "a@b.com"}),
            patch("app.services.contact_delivery.check_code", side_effect=exceptions.WRONG_CODE) as check,
            patch("app.v3.endpoints.account.ch.verify_email") as ve,
        ):
            resp = client.post("/v3/verify-email", json={"token": token, "code": "000000"})
        assert resp.status_code == 401
        check.assert_called_once_with("a@b.com", "000000")
        ve.assert_not_called()

    def test_verify_email_requires_email(self, client, token):
        with (
            patch("app.v3.endpoints.account.ch.get_user_profile", return_value={"email": None}),
            patch("app.v3.endpoints.account.ch.verify_email") as ve,
        ):
            resp = client.post("/v3/verify-email", json={"token": token, "code": "123456"})
        assert resp.status_code == 401
        ve.assert_not_called()

    def test_verify_email(self, client, token):
        with (
            patch("app.v3.endpoints.account.ch.get_user_profile", return_value={"email": "a@b.com"}),
            patch("app.services.contact_delivery.check_code", return_value="a@b.com") as check,
            patch("app.v3.endpoints.account.ch.verify_email") as ve,
        ):
            resp = client.post("/v3/verify-email", json={"token": token, "code": "123456"})
        assert resp.status_code == 200
        assert resp.json() == {"email_verified": True}
        check.assert_called_once_with("a@b.com", "123456")
        ve.assert_called_once()


class TestProfile:
    def test_profile(self, client, token):
        resp = client.post("/v3/profile", json={"token": token})
        assert resp.status_code == 200


class TestSendCode:
    def test_send_code_no_phone(self, client, token):
        """User with no phone should get PHONE_NUMBER_MISSING (401)."""
        with patch("app.v3.services.clickhouse.get_phone_number", return_value=None):
            resp = client.post("/v3/send_code", json={"token": token})
        assert resp.status_code == 401
        assert resp.json()["detail"] == "phone number missing"

    def test_send_code_with_phone(self, client, token):
        """User with a phone should succeed (Twilio mocked)."""
        with patch("app.v3.endpoints.ch.get_phone_number", return_value="+15551234567"):
            with patch("app.services.twilio.send_verification", return_value={"sent": True}):
                resp = client.post("/v3/send_code", json={"token": token})
        assert resp.status_code == 200


class TestSetRecoveryPhone:
    def test_set_recovery_phone_success(self, client, token):
        resp = client.post(
            "/v3/set_recovery_phone",
            json={"token": token, "phone": "+15559876543"},
        )
        assert resp.status_code == 200
        assert resp.json()["phone_number"] == "+15559876543"

    def test_set_recovery_phone_bad_number(self, client, token):
        resp = client.post(
            "/v3/set_recovery_phone",
            json={"token": token, "phone": "abc"},
        )
        assert resp.status_code == 401  # BAD_NUM is 401

    def test_set_recovery_phone_no_token(self, client):
        resp = client.post(
            "/v3/set_recovery_phone",
            json={"token": None, "phone": "+15559876543"},
        )
        assert resp.status_code == 422


# ---------------------------------------------------------------------------
# Media
# ---------------------------------------------------------------------------


class TestMediaConfirm:
    def test_confirm(self, client, token):
        resp = client.post(
            "/v3/media/confirm",
            json={
                "token": token,
                "body": {"filename": "a.png", "object_key": "testuser/a.png", "mime_type": "image/png"},
            },
        )
        assert resp.status_code == 200
        # Document envelope — the metadata is the body (clients map the
        # response through the V3Document shape).
        data = resp.json()
        assert data["doc_id"]
        assert data["service"] == "media_metadata"
        assert data["body"]["filename"] == "a.png"
        assert data["body"]["object_key"] == "testuser/a.png"
        assert data["created_at"]

    def test_confirm_rejects_foreign_object_key(self, client, token):
        resp = client.post(
            "/v3/media/confirm",
            json={
                "token": token,
                "body": {"filename": "a.png", "object_key": "victim/a.png", "mime_type": "image/png"},
            },
        )
        assert resp.status_code == 403


class TestMediaList:
    def test_list(self, client, token):
        resp = client.post("/v3/media/list", json={"token": token})
        assert resp.status_code == 200

    def test_list_doc_ids(self, client, token):
        resp = client.post(
            "/v3/media/list",
            json={"token": token, "doc_ids": ["m1", "m2"]},
        )
        assert resp.status_code == 200


class TestMediaDelete:
    def test_delete(self, client, token):
        resp = client.post(
            "/v3/media/delete",
            json={"token": token, "doc_id": "doc-1"},
        )
        assert resp.status_code == 200


# ---------------------------------------------------------------------------
# App Store
# ---------------------------------------------------------------------------


class TestPwaListing:
    """GET /pwa_listing — the store's manifest proxy (D47: a path is an app)."""

    @pytest.fixture(autouse=True)
    def public_app(self):
        with (
            patch("app.endpoints.system.ch.get_app", return_value={"approved": True}),
            patch("app.endpoints.system.socket.getaddrinfo", return_value=[(2, 1, 6, "", ("8.8.8.8", 443))]),
            patch("app.endpoints.system.urllib3.HTTPSConnectionPool") as pool,
        ):
            self.pool = pool.return_value
            yield

    def _ok_manifest(self, payload: dict | None = None):
        import json as _json

        fake = MagicMock()
        fake.status = 200
        fake.read.return_value = _json.dumps(payload or {"name": "Notes"}).encode()
        return fake

    def test_manifest_url_with_trailing_slash(self, client):
        with patch.object(self.pool, "urlopen", return_value=self._ok_manifest()) as mock_get:
            resp = client.get("/pwa_listing", params={"url": "https://host/docs/notes/"})
        assert resp.status_code == 200
        assert resp.json() == {"name": "Notes"}
        assert mock_get.call_args[0][1] == "/docs/notes/manifest.json"

    def test_manifest_url_without_trailing_slash(self, client):
        """A registered path without a trailing slash resolves the same."""
        with patch.object(self.pool, "urlopen", return_value=self._ok_manifest()) as mock_get:
            resp = client.get("/pwa_listing", params={"url": "https://host/docs/notes"})
        assert resp.status_code == 200
        assert mock_get.call_args[0][1] == "/docs/notes/manifest.json"

    def test_manifest_url_root(self, client):
        with patch.object(self.pool, "urlopen", return_value=self._ok_manifest()) as mock_get:
            resp = client.get("/pwa_listing", params={"url": "https://host.example.com/"})
        assert resp.status_code == 200
        assert mock_get.call_args[0][1] == "/manifest.json"

    def test_oversized_manifest_rejected(self, client):
        """Hardening #7: a manifest over the byte cap → NO_PWA (no memory spike)."""
        import json as _json

        fake = MagicMock()
        fake.status = 200
        # two chunks that together exceed the 256 KiB cap
        big = _json.dumps({"name": "x", "pad": "a" * (140 * 1024)}).encode()
        fake.read.return_value = big + big
        with patch.object(self.pool, "urlopen", return_value=fake):
            resp = client.get("/pwa_listing", params={"url": "https://host/docs/notes/"})
        assert resp.status_code == 401  # NO_PWA

    def test_no_manifest_returns_no_pwa(self, client):
        import urllib3

        with patch.object(
            self.pool,
            "urlopen",
            side_effect=urllib3.exceptions.HTTPError("down"),
        ):
            resp = client.get("/pwa_listing", params={"url": "https://host/docs/notes/"})
        assert resp.status_code == 401  # NO_PWA — the store falls back to the registered name

    def test_non_json_200_body_returns_no_pwa(self, client):
        """A 200 with a non-JSON body (SPA fallback HTML) is NO_PWA, not a 500.

        Regression: a registered file URL (.../index.html) makes the manifest
        lookup hit <file>/manifest.json, which the static server's SPA
        fallback answers with HTML + 200 — json.loads used to 500 on it.
        """
        fake = MagicMock()
        fake.status = 200
        fake.read.return_value = b"<!DOCTYPE html><html></html>"
        with patch.object(self.pool, "urlopen", return_value=fake):
            resp = client.get("/pwa_listing", params={"url": "https://host/docs/media/index.html"})
        assert resp.status_code == 401  # NO_PWA — never a 500


class TestAppsRegister:
    def test_register_normalizes_url(self, client, token):
        """D49 / hardening #4: identity is canonical — one trailing slash,
        lowercase host, no query/fragment. app.com / app.com/ / APP.com → one row."""
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.return_value = MagicMock(result_rows=[])
            resp = client.post("/v3/apps/register", json={"body": {"url": "https://myapp.com"}})
        assert resp.status_code == 200
        assert resp.json()["url"] == "https://myapp.com/"

    def test_register_anonymous_creates_app_no_visit(self, client):
        """Anon ping (no token) registers the app but records NO visit —
        anon is dropped at ingest (D49). The app row is created; app_visits is not touched."""
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.return_value = MagicMock(result_rows=[])
            resp = client.post("/v3/apps/register", json={"body": {"url": "https://myapp.com"}})
        assert resp.status_code == 200
        tables = [c[0][0] for c in mock_ch.insert.call_args_list]
        assert "apps" in tables
        assert "app_visits" not in tables

    def test_register_verified_user_counts_visit(self, client, token):
        """A verified token records a counted visit in app_visits (D49), keyed
        by the canonical url + the token's username."""
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.return_value = MagicMock(result_rows=[])
            resp = client.post(
                "/v3/apps/register",
                json={"body": {"url": "https://myapp.com", "token": token}},
            )
        assert resp.status_code == 200
        visit_inserts = [c for c in mock_ch.insert.call_args_list if c[0][0] == "app_visits"]
        assert len(visit_inserts) == 1
        row = visit_inserts[0][0][1][0]
        assert row[0] == "https://myapp.com/"  # canonical url
        assert row[1] == "testuser"  # the token's username

    def test_register_forged_token_is_anon(self, client):
        """I2: a forged/unsigned token yields no username → no visit row.
        An app cannot fake another user's visit."""
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.return_value = MagicMock(result_rows=[])
            resp = client.post(
                "/v3/apps/register",
                json={"body": {"url": "https://myapp.com", "token": "garbage.not.a.jwt"}},
            )
        assert resp.status_code == 200
        tables = [c[0][0] for c in mock_ch.insert.call_args_list]
        assert "app_visits" not in tables

    def test_register_collapses_index_html_to_directory(self, client):
        """Canonical app identity (D47): a trailing /index.html is the
        server's way of serving the directory app, not a distinct app.
        Loading a demo via its /index.html link must not fork the identity
        into a second store entry whose manifest lookup 404s (icon-less,
        name-less card in the store)."""
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.return_value = MagicMock(result_rows=[])
            resp = client.post(
                "/v3/apps/register",
                json={"body": {"url": "https://myapp.com/docs/notes/index.html"}},
            )
        assert resp.status_code == 200
        assert resp.json()["url"] == "https://myapp.com/docs/notes/"
        apps_inserts = [c for c in mock_ch.insert.call_args_list if c[0][0] == "apps"]
        assert apps_inserts[0][0][1][0][0] == "https://myapp.com/docs/notes/"

    def test_register_plain_url_unchanged(self, client):
        """Normalization only touches the /index.html suffix — everything
        else registers byte-for-byte as sent."""
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.return_value = MagicMock(result_rows=[])
            resp = client.post(
                "/v3/apps/register",
                json={"body": {"url": "https://myapp.com/docs/notes/"}},
            )
        assert resp.status_code == 200
        assert resp.json()["url"] == "https://myapp.com/docs/notes/"

    def test_register_repeat_no_metadata_no_append(self, client, token):
        """D49: a repeat url-only ping does NOT append to apps — apps is a
        stable registration record, not a per-ping log (that piled on ClickHouse)."""
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.return_value = MagicMock(
                result_rows=[
                    (
                        "https://myapp.com/",
                        "My App",
                        "A web10 app",
                        "",
                        "[]",
                        1,
                        "approved",
                        3,
                        47,
                        "2026-01-01 00:00:00",
                    ),
                ]
            )
            resp = client.post("/v3/apps/register", json={"body": {"url": "https://myapp.com/"}})
        assert resp.status_code == 200
        assert resp.json()["review_state"] == "approved"
        mock_ch.command.assert_not_called()  # no metadata-change append
        tables = [c[0][0] for c in mock_ch.insert.call_args_list]
        assert "apps" not in tables  # no new apps row

    def test_register_metadata_change_appends(self, client, token):
        """A repeat ping WITH changed metadata appends a new apps row
        (metadata_version bumped) — the only repeat case that touches apps."""
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.return_value = MagicMock(
                result_rows=[
                    (
                        "https://myapp.com/",
                        "Old Name",
                        "A web10 app",
                        "",
                        "[]",
                        1,
                        "approved",
                        3,
                        47,
                        "2026-01-01 00:00:00",
                    ),
                ]
            )
            resp = client.post(
                "/v3/apps/register",
                json={"body": {"url": "https://myapp.com/", "name": "New Name"}},
            )
        assert resp.status_code == 200
        mock_ch.command.assert_called_once()  # the metadata-change append
        sql = mock_ch.command.call_args[0][0]
        assert "metadata_version + 1" in sql
        assert "visits + 1" not in sql  # D49: no per-ping visit bump on apps


class TestAppsList:
    def test_list(self, client, token):
        resp = client.post("/v3/apps/list", json={"token": token})
        assert resp.status_code == 200


class TestClearUnapprovedAppsEndpoint:
    def test_clear_all_requires_admin_and_returns_count(self, client, token):
        with (
            patch("app.v3.endpoints.appstore.check_admin") as mock_admin,
            patch("app.v3.services.clickhouse.clear_unapproved_apps", return_value=3) as mock_clear,
        ):
            resp = client.post("/v3/apps/clear-unapproved", json={"token": token})
        assert resp.status_code == 200
        assert resp.json() == {"status": "cleared", "cleared": 3}
        mock_admin.assert_called_once()
        mock_clear.assert_called_once_with(url=None)

    def test_clear_single_passes_url(self, client, token):
        with (
            patch("app.v3.endpoints.appstore.check_admin"),
            patch("app.v3.services.clickhouse.clear_unapproved_apps", return_value=1) as mock_clear,
        ):
            resp = client.post(
                "/v3/apps/clear-unapproved",
                json={"token": token, "url": "https://social.web10.app/u/alice"},
            )
        assert resp.status_code == 200
        assert resp.json() == {"status": "cleared", "cleared": 1}
        mock_clear.assert_called_once_with(url="https://social.web10.app/u/alice")

    def test_clear_denied_for_non_admin(self, client, token):
        from app import exceptions

        with patch("app.v3.endpoints.appstore.check_admin", side_effect=exceptions.NOT_ADMIN):
            resp = client.post("/v3/apps/clear-unapproved", json={"token": token})
        assert resp.status_code == exceptions.NOT_ADMIN.status_code


class TestAppsDetail:
    """GET /v3/apps/detail — the product page payload (D52)."""

    _NODE = {
        "users": 579,
        "documents": 100,
        "groups": 5,
        "app_count": 12,
        "active_users": {"users_1d": 1, "users_30d": 10, "users_90d": 20, "users_1y": 30},
        "storage": 1234,
    }

    def test_detail_composes_app_metrics_ratings_node(self, client):
        with (
            patch("app.v3.services.clickhouse.client") as mock_ch,
            patch("app.v3.services.clickhouse.get_node_stats", return_value=self._NODE),
        ):
            mock_ch.query.side_effect = [
                # get_app (canonical url, approved)
                MagicMock(
                    result_rows=[
                        (
                            "https://myapp.com/",
                            "My App",
                            "A web10 app",
                            "",
                            "[]",
                            1,
                            "approved",
                            1,
                            47,
                            "2026-01-01 00:00:00",
                        ),
                    ]
                ),
                # get_app_metrics
                MagicMock(result_rows=[("https://myapp.com/", 47, 4, 128, 301, 512)]),
                # get_app_ratings
                MagicMock(
                    result_rows=[
                        ("alice", 5, "fast.", "api.web10.app", "2026-08-01 12:00:00"),
                        ("bob", 3, "", "api.web10.app", "2026-08-02 12:00:00"),
                    ]
                ),
            ]
            resp = client.get("/v3/apps/detail", params={"url": "https://myapp.com"})
        assert resp.status_code == 200
        data = resp.json()
        assert data["url"] == "https://myapp.com/"  # canonical
        assert data["name"] == "My App"
        assert data["metrics"] == {"visits": 47, "users_1d": 4, "users_30d": 128, "users_90d": 301, "users_1y": 512}
        assert data["rating"] == {"average": 4.0, "count": 2}
        assert data["ratings"][0] == {
            "author": "alice",
            "rating": 5,
            "comment": "fast.",
            "provider": "api.web10.app",
            "created_at": "2026-08-01 12:00:00",
        }
        assert data["node"] == {
            "users": 579,
            "app_count": 12,
            "active_users": self._NODE["active_users"],
            "storage": 1234,
        }

    def test_detail_is_a_pure_read(self, client):
        """No app_visits row is written — a product-page view is not an app
        visit (usage rows come only from SDK pings with a verified token)."""
        with (
            patch("app.v3.services.clickhouse.client") as mock_ch,
            patch("app.v3.services.clickhouse.get_node_stats", return_value=self._NODE),
        ):
            mock_ch.query.side_effect = [
                MagicMock(
                    result_rows=[
                        ("https://myapp.com/", "My App", "", "", "[]", 1, "approved", 1, 0, "2026-01-01 00:00:00"),
                    ]
                ),
                MagicMock(result_rows=[]),  # no metrics rows → zeros
                MagicMock(result_rows=[]),  # no ratings
            ]
            resp = client.get("/v3/apps/detail", params={"url": "https://myapp.com"})
        assert resp.status_code == 200
        assert resp.json()["metrics"] == {"visits": 0, "users_1d": 0, "users_30d": 0, "users_90d": 0, "users_1y": 0}
        assert resp.json()["rating"] == {"average": None, "count": 0}
        # no usage row — the only inserts allowed are the request log's
        tables = [c[0][0] for c in mock_ch.insert.call_args_list]
        assert "app_visits" not in tables

    def test_detail_unknown_url_404(self, client):
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.return_value = MagicMock(result_rows=[])
            resp = client.get("/v3/apps/detail", params={"url": "https://nowhere.com"})
        assert resp.status_code == 404

    def test_detail_unapproved_404(self, client):
        """The product page is a store surface — the store lists approved
        only, so a pending app's page 404s (no existence leak beyond the URL)."""
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.return_value = MagicMock(
                result_rows=[
                    ("https://myapp.com/", "My App", "", "", "[]", 0, "pending", 1, 0, "2026-01-01 00:00:00"),
                ]
            )
            resp = client.get("/v3/apps/detail", params={"url": "https://myapp.com"})
        assert resp.status_code == 404

    def test_detail_normalizes_url(self, client):
        """Identity is canonical (D49 / hardening #4) — the lookup runs on
        the canonical form, so any spelling reaches the same page."""
        with (
            patch("app.v3.services.clickhouse.client") as mock_ch,
            patch("app.v3.services.clickhouse.get_node_stats", return_value=self._NODE),
        ):
            mock_ch.query.side_effect = [
                MagicMock(
                    result_rows=[
                        ("https://myapp.com/", "My App", "", "", "[]", 1, "approved", 1, 0, "2026-01-01 00:00:00"),
                    ]
                ),
                MagicMock(result_rows=[]),
                MagicMock(result_rows=[]),
            ]
            resp = client.get("/v3/apps/detail", params={"url": "WWW.MyApp.com?x=1"})
        assert resp.status_code == 200
        # the get_app lookup ran on the canonical url (params are positional)
        first_query_params = mock_ch.query.call_args_list[0][0][1].get("url")
        assert first_query_params == "https://myapp.com/"


class TestAppsRating:
    def test_rating(self, client, token):
        resp = client.post(
            "/v3/apps/rating",
            json={
                "token": token,
                "body": {"target_app_id": "https://myapp.com", "rating": 5},
            },
        )
        assert resp.status_code == 200
        assert resp.json()["rating"] == 5

    def test_invalid_rating(self, client, token):
        resp = client.post(
            "/v3/apps/rating",
            json={
                "token": token,
                "body": {"target_app_id": "https://myapp.com", "rating": 6},
            },
        )
        assert resp.status_code == 401

    def test_rating_with_comment(self, client, token):
        """D52: a review is a rating with words — the comment rides along
        and is echoed back."""
        resp = client.post(
            "/v3/apps/rating",
            json={
                "token": token,
                "body": {"target_app_id": "https://myapp.com", "rating": 5, "comment": "fast."},
            },
        )
        assert resp.status_code == 200
        assert resp.json()["comment"] == "fast."

    def test_rating_comment_over_cap_rejected(self, client, token):
        """A review is a paragraph, not a document — over the cap → rejected."""
        resp = client.post(
            "/v3/apps/rating",
            json={
                "token": token,
                "body": {"target_app_id": "https://myapp.com", "rating": 5, "comment": "a" * 1001},
            },
        )
        assert resp.status_code == 401


class TestAppsRatings:
    def test_ratings(self, client, token):
        resp = client.post(
            "/v3/apps/ratings",
            json={
                "token": token,
                "body": {"target_app_id": "https://myapp.com"},
            },
        )
        assert resp.status_code == 200


# ---------------------------------------------------------------------------
# Discover board — the universal public board (anon-readable)
# ---------------------------------------------------------------------------


class TestDiscoverBoardAnonRead:
    """The public board is the discover group, read via the normal /v3/read
    path as anon (no token). Discovery IS a group read in v3 — no separate
    discover endpoint."""

    def test_board_anon_readable(self, client):
        """No token → reads as anon → the discover group's docs come back."""
        mock_docs = [("doc-1", "alice", '{"text":"hello"}', [], datetime(2026, 1, 1), "", "none", "", "alice")]
        with (
            patch("app.v3.services.clickhouse.client") as mock_ch,
            patch("app.v3.services.clickhouse.readable_groups", side_effect=lambda p, s, a, c: c),
        ):
            # read_documents_in_groups is a single query
            mock_ch.query.return_value = MagicMock(result_rows=mock_docs)
            resp = client.post(
                "/v3/read",
                json={
                    "service": "posts",
                    "groups": ["web10.app/groups/web10/discover"],
                    "limit": 10,
                },
            )
        assert resp.status_code == 200
        body = resp.json()
        assert len(body) == 1
        assert body[0]["doc_id"] == "doc-1"
        assert body[0]["author_key"] == "alice"
        # the read ran as anon (member_key = "anon") — first query is the
        # group read; params are positional (call_args[0][1]).
        read_params = mock_ch.query.call_args_list[0][0][1]
        assert read_params["member_key"] == "anon"

    def test_board_anon_empty_is_ok(self, client):
        """An empty board is a valid (empty) result for anon, not a 403."""
        with patch("app.v3.services.clickhouse.client") as mock_ch:
            mock_ch.query.return_value = MagicMock(result_rows=[])
            resp = client.post(
                "/v3/read",
                json={
                    "service": "posts",
                    "groups": ["web10.app/groups/web10/discover"],
                },
            )
        assert resp.status_code == 200
        assert resp.json() == []

    def test_real_user_not_anon(self, client, token):
        """A token read uses the real username, not anon — the anon bypass
        only applies to token-less reads."""
        with (
            patch("app.v3.endpoints.documents._check_app_permission"),
            patch("app.v3.services.clickhouse.readable_groups", side_effect=lambda p, s, a, c: c),
            patch("app.v3.services.clickhouse.read_documents_in_groups", return_value=[]) as mock_read,
            patch("app.v3.services.clickhouse.resolve_media_urls_in_docs", return_value=[]),
        ):
            resp = client.post(
                "/v3/read",
                json={"token": token, "service": "posts", "groups": ["g"]},
            )
        assert resp.status_code == 200
        assert mock_read.call_args[1]["member_key"] == "testuser"


# ---------------------------------------------------------------------------
# Power-mean ranking — the feed knobs, server-side (D36, feed-lens-integration)
# ---------------------------------------------------------------------------


class TestPowerMeanScore:
    """The scoring math mirrors marketing-ui/src/lib/powerMean.ts so client
    and server rank identically. Pure function — no I/O, no mocks."""

    def test_recency_only_shortcut_is_reverse_chron(self):
        # "Newest" preset: recency weight only → pure reverse-chron, so a newer
        # post wins regardless of engagement.
        sort = {"recency": 1.0, "likes": 0.0, "comments": 0.0, "half_life_ms": 0, "character": 0.0}
        newer = _power_mean_score(1_000, 9999, 9999, sort)  # 1s old, huge engagement
        older = _power_mean_score(100_000, 0, 0, sort)  # 100s old, no engagement
        assert newer > older

    def test_most_loved_ignores_age(self):
        # "Most loved · all time": likes weight only, half_life 0 (no decay) →
        # an ancient post with huge likes beats a new post with one like.
        sort = {"recency": 0.0, "likes": 1.0, "comments": 0.0, "half_life_ms": 0, "character": 0.0}
        loved_old = _power_mean_score(10**12, 9999, 0, sort)
        unloved_new = _power_mean_score(1_000, 1, 0, sort)
        assert loved_old > unloved_new

    def test_geometric_mean_at_p_zero(self):
        # p = 0 → weighted geometric mean: a post with a dead signal scores
        # lower than one where every weighted signal is high.
        sort = {"recency": 1.0, "likes": 1.0, "comments": 0.0, "half_life_ms": 10**9, "character": 0.0}
        balanced = _power_mean_score(0, 9999, 9999, sort)
        one_dead = _power_mean_score(0, 9999, 0, sort)  # comments dead (but weight 0)
        # recency=1 for both (age 0); likes high for both; the dead comment is
        # weight-0 so it's excluded — scores are equal.
        assert balanced == one_dead

    def test_strict_p_penalizes_dead_weighted_signal(self):
        # p = -5 (strict): a post with a dead WEIGHTED signal scores lower than
        # one where every weighted signal is high.
        sort = {"recency": 1.0, "likes": 1.0, "comments": 1.0, "half_life_ms": 10**9, "character": -5.0}
        all_high = _power_mean_score(0, 9999, 9999, sort)
        dead_comments = _power_mean_score(0, 9999, 0, sort)
        assert all_high > dead_comments

    def test_zero_weight_signal_excluded(self):
        # A zero-weighted signal is excluded from both numerator and
        # denominator — it can't drag the score down even at strict p.
        sort = {"recency": 0.0, "likes": 1.0, "comments": 0.0, "half_life_ms": 0, "character": -5.0}
        with_dead_comments = _power_mean_score(0, 9999, 0, sort)
        with_comments = _power_mean_score(0, 9999, 9999, sort)
        assert with_dead_comments == with_comments

    def test_dead_weighted_signal_is_floored_at_the_signal_floor(self):
        # The signal floor (parity with the client's SIGNAL_FLOOR = 0.05): a
        # zeroed WEIGHTED signal counts 0.05 on the normalized scale, not the
        # old 1e-12 epsilon — in the geometric mean the epsilon made one dead
        # signal a near-veto that no recency weight could outrank.
        sort = {"recency": 0.0, "likes": 1.0, "comments": 0.0, "half_life_ms": 0, "character": 0.0}
        dead_likes = _power_mean_score(0, 0, 0, sort)
        assert dead_likes == pytest.approx(0.05, rel=1e-9)

    def test_cranked_recency_outranks_a_little_engagement_on_an_old_post(self):
        # The app's recency detents run 0..8 (steeper than the likes/comments
        # 0..1 scale — parity with the client's RECENCY_WEIGHTS): at the top
        # detent a fresh zero-engagement post beats a two-day-old post with a
        # few likes/comments.
        sort = {"recency": 8.0, "likes": 0.2, "comments": 0.2, "half_life_ms": 86_400_000, "character": 0.0}
        fresh = _power_mean_score(3_600_000, 0, 0, sort)  # 1h old
        old = _power_mean_score(2 * 86_400_000, 3, 1, sort)  # 2d old
        assert fresh > old


class TestPowerMeanRead:
    """read_documents_in_groups with a `sort` config runs ONE ranked query:
    the board base joined to exact engagement counts, scored in SQL, paged in
    ClickHouse (the v1 scale-up). The ranking MATH is pinned by
    TestPowerMeanScore (the Python reference) + the real-CH equivalence check;
    these tests pin the query shape, params, and row mapping."""

    def _capture_query(self, posts):
        """Patch the client so a single query returns `posts` rows; return
        (patch_ctx, mock_client) so the test can inspect the SQL + params."""
        mock_ch = MagicMock()
        mock_ch.query.return_value = MagicMock(result_rows=posts)
        return patch("app.v3.services.clickhouse.client", mock_ch), mock_ch

    def test_sort_path_runs_single_ranked_query(self):
        # A sort read is ONE query (board base + engagement joins + SQL score +
        # SQL paging) — not the v0 three-query fetch-count-sort.
        posts = [("doc-1", "bob", '{"text":"x"}', [], datetime(2026, 1, 1), "", "none", "", "bob")]
        ctx, mock_ch = self._capture_query(posts)
        with ctx:
            read_documents_in_groups(
                group_ids=["web10.app/groups/web10/discover"],
                member_key="anon",
                service="posts",
                limit=10,
                sort={"recency": 0.0, "likes": 1.0, "comments": 0.0, "half_life_ms": 0, "character": 0.0},
            )
        assert mock_ch.query.call_count == 1
        sql, params = mock_ch.query.call_args[0]
        # Board base + the two engagement joins + a score ORDER BY + paging.
        assert "collection_name = %(coll)s" in sql
        assert "collection_name = 'reactions'" in sql
        assert "collection_name = 'comments'" in sql
        assert "ORDER BY" in sql and "LIMIT %(limit)s OFFSET %(offset)s" in sql
        # The outer SELECT must project ALL nine board-base columns — the row
        # parser reads row[0]..row[8] (ad_mode/ad_target/posted_by included).
        # Projecting fewer makes real ClickHouse rows shorter than the parser
        # expects → IndexError: tuple index out of range.
        assert (
            "SELECT b.doc_id, b.author_key, b.body, b.tags, b.created_at, b.ref_value, b.ad_mode, b.ad_target, b.posted_by"
            in sql
        )
        # The sort config rides as params (never interpolated into the SQL).
        assert params["wr"] == 0.0 and params["wl"] == 1.0 and params["wc"] == 0.0
        assert params["hl"] == 0 and params["p"] == 0.0
        assert params["limit"] == 10 and params["offset"] == 0
        assert params["g0"] == "web10.app/groups/web10/discover"

    def test_sort_path_maps_rows_and_hides_score(self):
        # Rows come back mapped (body parsed, service added) with no internal
        # _score leaking into the response.
        posts = [("doc-1", "bob", '{"text":"x"}', ["t1"], datetime(2026, 1, 1), "ref-9", "none", "", "bob")]
        ctx, _ = self._capture_query(posts)
        with ctx:
            docs = read_documents_in_groups(
                group_ids=["g"],
                member_key="anon",
                service="posts",
                limit=10,
                sort={"recency": 1.0, "likes": 0.0, "comments": 0.0, "half_life_ms": 0, "character": 0.0},
            )
        assert docs == [
            {
                "doc_id": "doc-1",
                "author_key": "bob",
                "body": {"text": "x"},
                "tags": ["t1"],
                "created_at": "2026-01-01T00:00:00Z",
                "ref_value": "ref-9",
                "ad_mode": "none",
                "ad_target": "",
                "posted_by": "bob",
                "service": "posts",
            }
        ]
        assert "_score" not in docs[0]

    def test_sort_all_zero_weights_is_chronological(self):
        # A degenerate all-zero sort scores every post 0; v0's stable sort
        # preserved the board's created_at DESC order, so the SQL falls back to
        # a chronological ORDER BY (no power-mean score).
        ctx, mock_ch = self._capture_query([])
        with ctx:
            read_documents_in_groups(
                group_ids=["g"],
                member_key="anon",
                service="posts",
                limit=10,
                sort={"recency": 0.0, "likes": 0.0, "comments": 0.0, "half_life_ms": 0, "character": 0.0},
            )
        sql, _ = mock_ch.query.call_args[0]
        assert "toUnixTimestamp64Milli(b.created_at) DESC" in sql

    def test_no_sort_is_chronological(self):
        # Without a sort config, the read is the no-sort board query (newest
        # first) — unchanged behavior, and no engagement joins.
        posts = [
            ("doc-new", "bob", '{"text":"new"}', [], datetime(2026, 1, 1), "", "none", "", "bob"),
            ("doc-old", "alice", '{"text":"old"}', [], datetime(2025, 1, 1), "", "none", "", "alice"),
        ]
        ctx, mock_ch = self._capture_query(posts)
        with ctx:
            docs = read_documents_in_groups(
                group_ids=["web10.app/groups/web10/discover"],
                member_key="anon",
                service="posts",
                limit=10,
            )
        assert [d["doc_id"] for d in docs] == ["doc-new", "doc-old"]
        sql, _ = mock_ch.query.call_args[0]
        assert "collection_name = 'reactions'" not in sql
        assert "ORDER BY p.created_at DESC" in sql

    def test_endpoint_passes_sort_to_ranking(self, client, token):
        # The /v3/read endpoint forwards the `sort` config to the ranking.
        with (
            patch("app.v3.endpoints.documents._check_app_permission"),
            patch("app.v3.services.clickhouse.readable_groups", side_effect=lambda p, s, a, c: c),
            patch("app.v3.services.clickhouse.read_documents_in_groups", return_value=[]) as mock_read,
            patch("app.v3.services.clickhouse.resolve_media_urls_in_docs", return_value=[]),
        ):
            resp = client.post(
                "/v3/read",
                json={
                    "token": token,
                    "service": "posts",
                    "groups": ["web10.app/groups/web10/discover"],
                    "sort": {"recency": 1.0, "likes": 1.0, "half_life_ms": 86_400_000, "character": -1.0},
                },
            )
        assert resp.status_code == 200
        assert mock_read.call_args[1]["sort"] == {
            "recency": 1.0,
            "likes": 1.0,
            "comments": 0.0,
            "half_life_ms": 86_400_000,
            "character": -1.0,
        }


class TestGroupModeration:
    """Board moderation as a group op — hide content from a group's discover
    (KB: groups/overview.md "Moderation"). Gated by `hideAll` on the doc's
    service (D58: a content op) OR node admin."""

    _DOC = {"doc_id": "doc-1", "author_key": "alice", "service": "posts"}

    def test_hide(self, client, token):
        with (
            patch("app.v3.services.clickhouse.get_document_any_author", return_value=self._DOC),
            patch("app.v3.endpoints.groups._require_moderation"),
            patch("app.v3.services.clickhouse.hide_doc_from_group") as mock_hide,
        ):
            resp = client.post(
                "/v3/groups/hide",
                json={"token": token, "group_id": "g1", "doc_id": "doc-1"},
            )
        assert resp.status_code == 200
        assert resp.json()["status"] == "hidden"
        assert mock_hide.call_args[0][1] == "doc-1"

    def test_unhide(self, client, token):
        with (
            patch("app.v3.services.clickhouse.get_document_any_author", return_value=self._DOC),
            patch("app.v3.endpoints.groups._require_moderation"),
            patch("app.v3.services.clickhouse.unhide_doc_from_group") as mock_unhide,
        ):
            resp = client.post("/v3/groups/unhide", json={"token": token, "group_id": "g1", "doc_id": "doc-1"})
        assert resp.status_code == 200
        assert resp.json()["status"] == "restored"
        assert mock_unhide.call_args[0][1] == "doc-1"

    def test_hidden_list(self, client, token):
        with (
            patch("app.v3.endpoints.groups._require_moderation_any"),
            patch(
                "app.v3.services.clickhouse.get_hidden_docs",
                return_value=[
                    {
                        "doc_id": "doc-1",
                        "moderator_key": "admin1",
                        "hidden_at": "2026-01-02",
                        "author_key": "alice",
                        "body": {"text": "bad"},
                        "service": "posts",
                    }
                ],
            ) as mock_hidden,
        ):
            resp = client.post("/v3/groups/hidden", json={"token": token, "group_id": "g1"})
        assert resp.status_code == 200
        hidden = resp.json()["hidden"]
        assert hidden[0]["doc_id"] == "doc-1"
        assert hidden[0]["author_key"] == "alice"
        assert hidden[0]["body"]["text"] == "bad"
        assert hidden[0]["service"] == "posts"
        mock_hidden.assert_called_once_with("g1", service=None)

    def test_hidden_list_filtered_by_service(self, client, token):
        with (
            patch("app.v3.endpoints.groups._require_moderation_any"),
            patch("app.v3.services.clickhouse.get_hidden_docs", return_value=[]) as mock_hidden,
        ):
            resp = client.post(
                "/v3/groups/hidden",
                json={"token": token, "group_id": "g1", "service": "web10_ink_articles"},
            )
        assert resp.status_code == 200
        mock_hidden.assert_called_once_with("g1", service="web10_ink_articles")

    def test_hide_requires_moderation(self, client, token):
        """The gate runs before the hide — a non-moderator never reaches it."""
        with (
            patch("app.v3.services.clickhouse.get_document_any_author", return_value=self._DOC),
            patch(
                "app.v3.endpoints.groups._require_moderation",
                side_effect=Exception("NOT_ADMIN"),
            ) as mock_gate,
            patch("app.v3.services.clickhouse.hide_doc_from_group") as mock_hide,
        ):
            with pytest.raises(Exception, match="NOT_ADMIN"):
                client.post(
                    "/v3/groups/hide",
                    json={"token": token, "group_id": "g1", "doc_id": "doc-1"},
                )
        mock_gate.assert_called_once()
        mock_hide.assert_not_called()


class TestTrackContentEvent:
    """The D86 client-signal endpoint: gated on a preceding delivery, deduped,
    anon rejected. The gate logic is unit-tested in test_v3_clickhouse.py; here
    we isolate the endpoint's wiring (token → reader, service, surface, type,
    payload)."""

    def test_records_and_returns_recorded(self, client, token):
        with patch("app.v3.services.clickhouse.record_content_event", return_value=True) as mock_rec:
            resp = client.post(
                "/v3/trackContentEvent",
                json={
                    "token": token,
                    "doc_id": "doc-1",
                    "service": "posts",
                    "surface": "feed",
                    "type": "viewport",
                    "payload": '{"watched_ms": 1000, "duration_ms": 60000}',
                },
            )
        assert resp.status_code == 200
        assert resp.json()["recorded"] is True
        mock_rec.assert_called_once()
        kwargs = mock_rec.call_args.kwargs
        assert kwargs["doc_id"] == "doc-1"
        assert kwargs["service"] == "posts"
        assert kwargs["reader_key"] == "testuser"
        assert kwargs["surface"] == "feed"
        assert kwargs["event_type"] == "viewport"
        assert kwargs["payload"] == '{"watched_ms": 1000, "duration_ms": 60000}'

    def test_gated_out_returns_false(self, client, token):
        with patch("app.v3.services.clickhouse.record_content_event", return_value=False):
            resp = client.post(
                "/v3/trackContentEvent",
                json={
                    "token": token,
                    "doc_id": "doc-1",
                    "service": "posts",
                    "surface": "feed",
                    "type": "click",
                },
            )
        assert resp.status_code == 200
        assert resp.json()["recorded"] is False

    def test_anon_rejected(self, client):
        # An anon token has no verified reader — the endpoint raises TOKEN.
        anon = _make_token(username="anon")
        resp = client.post(
            "/v3/trackContentEvent",
            json={
                "token": anon,
                "doc_id": "doc-1",
                "service": "posts",
                "surface": "feed",
                "type": "click",
            },
        )
        assert resp.status_code == 401

    def test_missing_token_rejected(self, client):
        resp = client.post(
            "/v3/trackContentEvent",
            json={
                "token": "",
                "doc_id": "doc-1",
                "service": "posts",
                "surface": "feed",
                "type": "click",
            },
        )
        assert resp.status_code == 401


class TestContentAnalytics:
    """The D86 creator-metrics endpoint — I3-bound to the caller's own docs.
    The I3 scoping (author_key subquery) is unit-tested in
    test_v3_clickhouse.py; here we isolate the endpoint's wiring (token →
    reader, service, window)."""

    def test_returns_rows(self, client, token):
        rows = [
            {
                "doc_id": "p1",
                "surface": "feed",
                "day": "2026-10-01",
                "impressions": 100,
                "reach": 40,
                "clicks": 7,
                "avg_watch_pct": 0.62,
            }
        ]
        with patch("app.v3.services.clickhouse.content_event_creator_rows", return_value=rows) as mock_rows:
            resp = client.post(
                "/v3/contentAnalytics",
                json={"token": token, "service": "posts", "window_days": 30},
            )
        assert resp.status_code == 200
        assert resp.json()["count"] == 1
        assert resp.json()["rows"][0]["reach"] == 40
        mock_rows.assert_called_once_with("testuser", "posts", 30)

    def test_scopes_to_caller_not_another_creator(self, client, token):
        # The reader (testuser) is passed as the author — the I3 boundary.
        with patch("app.v3.services.clickhouse.content_event_creator_rows", return_value=[]) as mock_rows:
            client.post("/v3/contentAnalytics", json={"token": token, "service": "posts"})
        # default window_days is 30
        mock_rows.assert_called_once_with("testuser", "posts", 30)

    def test_anon_rejected(self, client):
        anon = _make_token(username="anon")
        resp = client.post(
            "/v3/contentAnalytics",
            json={"token": anon, "service": "posts"},
        )
        assert resp.status_code == 401


class TestContentViews:
    """The D86 on-surface view read (impressions + reach) — anon-capable,
    I3-scoped to the reader's readable groups. The I3 scoping (doc_groups join)
    is unit-tested in test_v3_clickhouse.py; here we isolate the endpoint's
    wiring."""

    def test_returns_views_map(self, client, token):
        with (
            patch("app.v3.services.clickhouse.readable_groups", return_value=["g1"]) as mock_groups,
            patch(
                "app.v3.services.clickhouse.content_event_views_for_docs",
                return_value={"p1": {"impressions": 50, "reach": 5}},
            ) as mock_views,
        ):
            resp = client.post(
                "/v3/contentViews",
                json={"token": token, "service": "posts", "doc_ids": ["p1"], "groups": ["g1"]},
            )
        assert resp.status_code == 200
        assert resp.json() == {"p1": {"impressions": 50, "reach": 5}}
        mock_groups.assert_called_once()
        mock_views.assert_called_once_with(["p1"], "posts", ["g1"])

    def test_anon_reads_public_board(self, client):
        # Anon (no token) reads as the node's anon member — the public board's
        # view metrics are visible to a signed-out visitor.
        with (
            patch("app.v3.services.clickhouse.readable_groups", return_value=["discover"]),
            patch(
                "app.v3.services.clickhouse.content_event_views_for_docs",
                return_value={"p1": {"impressions": 420, "reach": 42}},
            ),
        ):
            resp = client.post(
                "/v3/contentViews",
                json={"service": "posts", "doc_ids": ["p1"], "groups": ["discover"]},
            )
        assert resp.status_code == 200
        assert resp.json() == {"p1": {"impressions": 420, "reach": 42}}
