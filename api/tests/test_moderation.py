"""Tests for content moderation (D59) — sensitive-language detection + discover
suppression.

The detection is a pure whole-word, case-insensitive blocklist check. The
write-path hook auto-hides a matching post from the discover group (the
existing group_hidden_docs mechanism) and records a flag for the operator's
review queue. I3: the hide is scoped to the discover group — the author's copy
and their followers-group posts are untouched.
"""

from datetime import datetime
from unittest.mock import MagicMock, patch

import jwt
import pytest
from fastapi.testclient import TestClient

import app.settings as settings
from app.main import app as fastapi_app
from app.v3.services import moderation
from app.v3.services.clickhouse import DISCOVER_GROUP_ID

FOLLOWERS_GROUP = "web10.app/groups/users/testuser/followers"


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


def _admin_token(username="admin"):
    return _make_token(username=username)


# ---------------------------------------------------------------------------
# check_text — pure detection
# ---------------------------------------------------------------------------


class TestCheckText:
    def test_exact_match(self):
        assert moderation.check_text("you are a nigger", ["nigger"]) == ["nigger"]

    def test_case_insensitive(self):
        assert moderation.check_text("NIGGER", ["nigger"]) == ["nigger"]
        assert moderation.check_text("Nigger", ["nigger"]) == ["nigger"]

    def test_whole_word_no_substring(self):
        # "ass" must not match "assassin"
        assert moderation.check_text("the assassin", ["ass"]) == []
        assert moderation.check_text("be an ass", ["ass"]) == ["ass"]

    def test_empty_text(self):
        assert moderation.check_text("", ["nigger"]) == []
        assert moderation.check_text(None, ["nigger"]) == []

    def test_empty_blocklist(self):
        assert moderation.check_text("nigger", []) == []

    def test_multiple_matches(self):
        text = "a nigger and a kike"
        assert sorted(moderation.check_text(text, ["nigger", "kike", "spic"])) == ["kike", "nigger"]

    def test_leetspeak_variant(self):
        assert moderation.check_text("you n1gger", ["n1gger", "nigger"]) == ["n1gger"]

    def test_deduped_stable_order(self):
        # blocklist order is preserved, not text order
        assert moderation.check_text("kike nigger", ["nigger", "kike"]) == ["nigger", "kike"]


# ---------------------------------------------------------------------------
# should_auto_hide — the decision
# ---------------------------------------------------------------------------


class TestShouldAutoHide:
    def _cfg(self, **over):
        base = {
            "sensitive_words": ["nigger", "kike"],
            "auto_moderate": True,
            "moderation_enabled": True,
            "auto_hide_users": [],
        }
        base.update(over)
        return base

    def test_disabled_returns_empty(self):
        assert moderation.should_auto_hide("u", "a nigger", self._cfg(moderation_enabled=False)) == []

    def test_listed_user_always_flagged(self):
        # A listed user is flagged even with clean text (no blocklist match).
        assert moderation.should_auto_hide("bad", "hello", self._cfg(auto_hide_users=["bad"])) == ["auto_hide_users"]

    def test_text_match(self):
        assert moderation.should_auto_hide("u", "a nigger", self._cfg()) == ["nigger"]

    def test_no_match(self):
        assert moderation.should_auto_hide("u", "hello world", self._cfg()) == []

    def test_listed_user_short_circuits_blocklist(self):
        # Listed user: the reason is the list, not the (also-matching) text.
        assert moderation.should_auto_hide("bad", "a nigger", self._cfg(auto_hide_users=["bad"])) == ["auto_hide_users"]


# ---------------------------------------------------------------------------
# Write-path hook — via the create endpoint
# ---------------------------------------------------------------------------


class TestExtractText:
    def test_joins_standard_content_fields(self):
        body = {
            "title": "Story Title",
            "subtitle": "A subtitle",
            "text": "Post body",
            "markdown": "## Heading\nStory body",
            "cover_url": "https://example.com/slur",
            "status": "published",
        }
        assert moderation.extract_text(body) == "Story Title\nA subtitle\nPost body\n## Heading\nStory body"

    def test_ignores_missing_blank_and_non_strings(self):
        assert moderation.extract_text({"title": "  ", "text": 123, "markdown": "ok"}) == "ok"
        assert moderation.extract_text(None) == ""
        assert moderation.extract_text({}) == ""


class TestCreateModeration:
    def _post(self, client, token, text, groups, service="posts", body=None):
        with (
            patch("app.v3.services.clickhouse._gen_doc_id", return_value="doc-1"),
            patch("app.v3.services.clickhouse.insert_moderation_flag") as mock_flag,
            patch("app.v3.services.clickhouse.hide_doc_from_group") as mock_hide,
            # D58 write gate: the author can write to the target groups.
            patch("app.v3.services.clickhouse.can_write_group", return_value=True),
        ):
            resp = client.post(
                "/v3/create",
                json={
                    "token": token,
                    "service": service,
                    "body": body if body is not None else {"text": text},
                    "groups": groups,
                },
            )
        return resp, mock_flag, mock_hide

    def test_slur_on_discover_auto_hidden(self, client, token):
        cfg = {
            "sensitive_words": ["nigger"],
            "auto_moderate": True,
            "moderation_enabled": True,
            "auto_hide_users": [],
        }
        with patch("app.v3.services.moderation.moderation_config", return_value=cfg):
            resp, mock_flag, mock_hide = self._post(client, token, "you are a nigger", [DISCOVER_GROUP_ID])
        assert resp.status_code == 200
        assert resp.json()["doc_id"] == "doc-1"  # the doc is created, not rejected
        # Hidden from the DISCOVER group specifically (I3: scoped to the board).
        mock_hide.assert_called_once_with(DISCOVER_GROUP_ID, "doc-1", moderation.NODE_MODERATOR)
        mock_flag.assert_called_once_with("testuser", "doc-1", ["nigger"], service="posts")

    def test_slur_off_discover_not_hidden(self, client, token):
        cfg = {
            "sensitive_words": ["nigger"],
            "auto_moderate": True,
            "moderation_enabled": True,
            "auto_hide_users": [],
        }
        with patch("app.v3.services.moderation.moderation_config", return_value=cfg):
            resp, mock_flag, mock_hide = self._post(client, token, "you are a nigger", [FOLLOWERS_GROUP])
        assert resp.status_code == 200
        mock_hide.assert_not_called()  # not on the board → not hidden
        mock_flag.assert_not_called()  # and not flagged (moderation is board-scoped)

    def test_listed_user_auto_hidden_no_match(self, client, token):
        cfg = {
            "sensitive_words": ["nigger"],
            "auto_moderate": True,
            "moderation_enabled": True,
            "auto_hide_users": ["testuser"],
        }
        with patch("app.v3.services.moderation.moderation_config", return_value=cfg):
            resp, mock_flag, mock_hide = self._post(client, token, "clean post", [DISCOVER_GROUP_ID])
        assert resp.status_code == 200
        # Listed user: hidden even though the text is clean.
        mock_hide.assert_called_once_with(DISCOVER_GROUP_ID, "doc-1", moderation.NODE_MODERATOR)
        mock_flag.assert_called_once_with("testuser", "doc-1", ["auto_hide_users"], service="posts")

    def test_auto_moderate_off_flags_only(self, client, token):
        cfg = {
            "sensitive_words": ["nigger"],
            "auto_moderate": False,
            "moderation_enabled": True,
            "auto_hide_users": [],
        }
        with patch("app.v3.services.moderation.moderation_config", return_value=cfg):
            resp, mock_flag, mock_hide = self._post(client, token, "a nigger", [DISCOVER_GROUP_ID])
        assert resp.status_code == 200
        mock_hide.assert_not_called()  # auto_moderate off → not hidden
        mock_flag.assert_called_once_with("testuser", "doc-1", ["nigger"], service="posts")  # but flagged

    def test_moderation_disabled_noop(self, client, token):
        cfg = {
            "sensitive_words": ["nigger"],
            "auto_moderate": True,
            "moderation_enabled": False,
            "auto_hide_users": [],
        }
        with patch("app.v3.services.moderation.moderation_config", return_value=cfg):
            resp, mock_flag, mock_hide = self._post(client, token, "a nigger", [DISCOVER_GROUP_ID])
        assert resp.status_code == 200
        mock_hide.assert_not_called()
        mock_flag.assert_not_called()

    def test_non_post_service_on_discover_moderated(self, client, token):
        """D60: Discover moderation applies to every service attached to Discover."""
        cfg = {
            "sensitive_words": ["nigger"],
            "auto_moderate": True,
            "moderation_enabled": True,
            "auto_hide_users": [],
        }
        body = {"title": "Clean title", "subtitle": "", "markdown": "a nigger in markdown"}
        with patch("app.v3.services.moderation.moderation_config", return_value=cfg):
            resp, mock_flag, mock_hide = self._post(
                client, token, "", [DISCOVER_GROUP_ID], service="web10_ink_articles", body=body
            )
        assert resp.status_code == 200
        mock_hide.assert_called_once_with(DISCOVER_GROUP_ID, "doc-1", moderation.NODE_MODERATOR)
        mock_flag.assert_called_once_with("testuser", "doc-1", ["nigger"], service="web10_ink_articles")

    def test_private_non_post_service_not_moderated(self, client, token):
        """I3: a private draft outside Discover is never flagged or hidden."""
        cfg = {
            "sensitive_words": ["nigger"],
            "auto_moderate": True,
            "moderation_enabled": True,
            "auto_hide_users": [],
        }
        body = {"title": "Draft", "markdown": "a nigger"}
        with patch("app.v3.services.moderation.moderation_config", return_value=cfg):
            resp, mock_flag, mock_hide = self._post(
                client,
                token,
                "",
                ["web10.app/groups/users/testuser/web10-ink"],
                service="web10_ink_articles",
                body=body,
            )
        assert resp.status_code == 200
        mock_hide.assert_not_called()
        mock_flag.assert_not_called()

    def test_clean_post_noop(self, client, token):
        cfg = {
            "sensitive_words": ["nigger"],
            "auto_moderate": True,
            "moderation_enabled": True,
            "auto_hide_users": [],
        }
        with patch("app.v3.services.moderation.moderation_config", return_value=cfg):
            resp, mock_flag, mock_hide = self._post(client, token, "hello world", [DISCOVER_GROUP_ID])
        assert resp.status_code == 200
        mock_hide.assert_not_called()
        mock_flag.assert_not_called()


class TestAttachAndUpdateModeration:
    def test_attach_to_discover_moderates_draft_publish(self, client, token):
        """Publishing an existing Ink draft calls /v3/attachment(attached=True)."""
        cfg = {
            "sensitive_words": ["zorbax"],
            "auto_moderate": True,
            "moderation_enabled": True,
            "auto_hide_users": [],
        }
        doc = {
            "doc_id": "ink-1",
            "author_key": "testuser",
            "service": "web10_ink_articles",
            "body": {"title": "zorbax story", "markdown": "body"},
        }
        with (
            patch("app.v3.services.clickhouse.get_document", return_value=doc),
            patch("app.v3.services.clickhouse.get_doc_groups", return_value=["private-ink"]),
            patch("app.v3.services.clickhouse.set_doc_attachment"),
            patch("app.v3.services.indexes.refresh"),
            patch("app.v3.services.identities.can_target", return_value=True),
            patch("app.v3.endpoints.documents._check_app_permission"),
            patch("app.v3.services.moderation.moderation_config", return_value=cfg),
            patch("app.v3.services.clickhouse.insert_moderation_flag") as mock_flag,
            patch("app.v3.services.clickhouse.hide_doc_from_group") as mock_hide,
        ):
            resp = client.post(
                "/v3/attachment",
                json={"token": token, "doc_id": "ink-1", "group_id": DISCOVER_GROUP_ID, "attached": True},
            )
        assert resp.status_code == 200
        mock_flag.assert_called_once_with("testuser", "ink-1", ["zorbax"], service="web10_ink_articles")
        mock_hide.assert_called_once_with(DISCOVER_GROUP_ID, "ink-1", moderation.NODE_MODERATOR)

    def test_detach_from_discover_does_not_moderate(self, client, token):
        cfg = {
            "sensitive_words": ["zorbax"],
            "auto_moderate": True,
            "moderation_enabled": True,
            "auto_hide_users": [],
        }
        doc = {
            "doc_id": "ink-1",
            "author_key": "testuser",
            "service": "web10_ink_articles",
            "body": {"title": "zorbax story", "markdown": "body"},
        }
        with (
            patch("app.v3.services.clickhouse.get_document", return_value=doc),
            patch("app.v3.services.clickhouse.get_doc_groups", return_value=[DISCOVER_GROUP_ID]),
            patch("app.v3.services.clickhouse.set_doc_attachment"),
            patch("app.v3.services.indexes.refresh"),
            patch("app.v3.endpoints.documents._check_app_permission"),
            patch("app.v3.services.moderation.moderation_config", return_value=cfg),
            patch("app.v3.services.clickhouse.insert_moderation_flag") as mock_flag,
            patch("app.v3.services.clickhouse.hide_doc_from_group") as mock_hide,
        ):
            resp = client.post(
                "/v3/attachment",
                json={"token": token, "doc_id": "ink-1", "group_id": DISCOVER_GROUP_ID, "attached": False},
            )
        assert resp.status_code == 200
        mock_flag.assert_not_called()
        mock_hide.assert_not_called()

    def test_update_on_discover_moderates_edited_story(self, client, token):
        cfg = {
            "sensitive_words": ["zorbax"],
            "auto_moderate": True,
            "moderation_enabled": True,
            "auto_hide_users": [],
        }
        existing = {
            "doc_id": "ink-2",
            "author_key": "testuser",
            "service": "web10_ink_articles",
            "body": {"title": "clean", "markdown": "clean"},
            "ref_value": "",
        }
        with (
            patch("app.v3.services.clickhouse.get_document", return_value=existing),
            patch("app.v3.services.clickhouse.update_document", return_value={"doc_id": "ink-2"}),
            patch("app.v3.services.clickhouse.get_doc_groups", return_value=[DISCOVER_GROUP_ID]),
            patch("app.v3.services.indexes.refresh"),
            patch("app.v3.endpoints.documents._check_app_permission"),
            patch("app.v3.services.moderation.moderation_config", return_value=cfg),
            patch("app.v3.services.clickhouse.insert_moderation_flag") as mock_flag,
            patch("app.v3.services.clickhouse.hide_doc_from_group") as mock_hide,
        ):
            resp = client.post(
                "/v3/update",
                json={"token": token, "doc_id": "ink-2", "body": {"markdown": "edited zorbax"}},
            )
        assert resp.status_code == 200
        mock_flag.assert_called_once_with("testuser", "ink-2", ["zorbax"], service="web10_ink_articles")
        mock_hide.assert_called_once_with(DISCOVER_GROUP_ID, "ink-2", moderation.NODE_MODERATOR)


# ---------------------------------------------------------------------------
# I3 — the hide is scoped to the discover group
# ---------------------------------------------------------------------------


class TestI3:
    def test_hide_targets_discover_group_only(self, client, token):
        """The auto-hide writes a group_hidden_docs row for the DISCOVER group
        only. The author's followers group is untouched — a follower can still
        read the post there (the read anti-join is per-group)."""
        cfg = {
            "sensitive_words": ["nigger"],
            "auto_moderate": True,
            "moderation_enabled": True,
            "auto_hide_users": [],
        }
        with (
            patch("app.v3.services.clickhouse._gen_doc_id", return_value="doc-1"),
            patch("app.v3.services.clickhouse.insert_moderation_flag"),
            patch("app.v3.services.clickhouse.hide_doc_from_group") as mock_hide,
            patch("app.v3.services.moderation.moderation_config", return_value=cfg),
            # D58 write gate: the author can write to the target groups.
            patch("app.v3.services.clickhouse.can_write_group", return_value=True),
        ):
            # Post to BOTH the discover board and the followers group.
            resp = client.post(
                "/v3/create",
                json={
                    "token": token,
                    "service": "posts",
                    "body": {"text": "a nigger"},
                    "groups": [DISCOVER_GROUP_ID, FOLLOWERS_GROUP],
                },
            )
        assert resp.status_code == 200
        # Exactly one hide, and it's for the discover group — never the followers group.
        mock_hide.assert_called_once()
        args = mock_hide.call_args.args
        assert args[0] == DISCOVER_GROUP_ID
        assert FOLLOWERS_GROUP not in args


# ---------------------------------------------------------------------------
# Review queue + auto-hide endpoints
# ---------------------------------------------------------------------------


class TestModerationEndpoints:
    def test_flags_admin(self, client):
        with (
            patch("app.services.config.is_admin", return_value=True),
            patch("app.v3.services.moderation.get_flags", return_value=[{"username": "bad", "flag_count": 2}]) as mock,
        ):
            resp = client.post("/v3/moderation/flags", json={"token": _admin_token()})
        assert resp.status_code == 200
        assert resp.json()["flags"] == [{"username": "bad", "flag_count": 2}]
        mock.assert_called_once_with(service=None)

    def test_flags_admin_filtered_by_service(self, client):
        with (
            patch("app.services.config.is_admin", return_value=True),
            patch(
                "app.v3.services.moderation.get_flags",
                return_value=[{"username": "bad", "flag_count": 1, "doc_ids": ["ink-1"]}],
            ) as mock,
        ):
            resp = client.post(
                "/v3/moderation/flags",
                json={"token": _admin_token(), "service": "web10_ink_articles"},
            )
        assert resp.status_code == 200
        assert resp.json()["flags"] == [{"username": "bad", "flag_count": 1, "doc_ids": ["ink-1"]}]
        mock.assert_called_once_with(service="web10_ink_articles")

    def test_flags_non_admin_rejected(self):
        # raise_server_exceptions=False so the bare Exception("NOT_ADMIN")
        # runs through the production handler (→ 403) instead of re-raising.
        with TestClient(fastapi_app, raise_server_exceptions=False) as tc:
            with patch("app.services.config.is_admin", return_value=False):
                resp = tc.post("/v3/moderation/flags", json={"token": _make_token("rando")})
        assert resp.status_code == 403

    def test_auto_hide_add(self, client):
        saved = {"auto_hide_users": ["existing"]}
        with (
            patch("app.services.config.is_admin", return_value=True),
            patch("app.services.config.get_config", return_value=saved),
            patch("app.services.config.save_config") as mock_save,
        ):
            resp = client.post(
                "/v3/moderation/auto-hide", json={"token": _admin_token(), "username": "newuser", "hide": True}
            )
        assert resp.status_code == 200
        assert resp.json()["auto_hide_users"] == ["existing", "newuser"]
        mock_save.assert_called_once()
        assert mock_save.call_args.args[0]["auto_hide_users"] == ["existing", "newuser"]

    def test_auto_hide_remove(self, client):
        saved = {"auto_hide_users": ["existing", "newuser"]}
        with (
            patch("app.services.config.is_admin", return_value=True),
            patch("app.services.config.get_config", return_value=saved),
            patch("app.services.config.save_config") as mock_save,
        ):
            resp = client.post(
                "/v3/moderation/auto-hide", json={"token": _admin_token(), "username": "newuser", "hide": False}
            )
        assert resp.status_code == 200
        assert resp.json()["auto_hide_users"] == ["existing"]
        mock_save.assert_called_once()
        assert mock_save.call_args.args[0]["auto_hide_users"] == ["existing"]

    def test_auto_hide_add_absent_user(self, client):
        saved = {"auto_hide_users": ["existing"]}
        with (
            patch("app.services.config.is_admin", return_value=True),
            patch("app.services.config.get_config", return_value=saved),
            patch("app.services.config.save_config") as mock_save,
        ):
            resp = client.post(
                "/v3/moderation/auto-hide", json={"token": _admin_token(), "username": "ghost", "hide": True}
            )
        assert resp.status_code == 200
        assert resp.json()["auto_hide_users"] == ["existing", "ghost"]
        mock_save.assert_called_once()

    def test_auto_hide_non_admin_rejected(self):
        with TestClient(fastapi_app, raise_server_exceptions=False) as tc:
            with patch("app.services.config.is_admin", return_value=False):
                resp = tc.post(
                    "/v3/moderation/auto-hide", json={"token": _make_token("rando"), "username": "x", "hide": True}
                )
        assert resp.status_code == 403


# ---------------------------------------------------------------------------
# get_moderation_flags — the review queue is ONE row per user
# ---------------------------------------------------------------------------


class TestGetModerationFlagsQuery:
    """The review queue must return exactly one row per flagged user. The
    matched_words column is Array(String); the query must collect every word
    across a user's flags into a single array on a single row
    (arrayFlatten(groupArray(...))). An arrayJoin here would split a
    multi-flag user into one row PER flag, duplicating them in the queue
    (caught by the e2e moderation gauntlet)."""

    def _run(self, service=None):
        import app.v3.services.clickhouse as ch

        mock_client = MagicMock()
        # Simulate the ClickHouse result: one row per user, all_words already
        # flattened (what arrayFlatten produces) + unique flagged doc_ids.
        mock_client.query.return_value = MagicMock(
            result_rows=[
                ("bad", 2, "2026-09-07 12:00:00", ["nigger", "auto_hide_users"], ["doc-1", "doc-2"]),
                ("other", 1, "2026-09-07 11:00:00", ["kike"], ["doc-3"]),
            ]
        )
        with patch.object(ch, "client", mock_client):
            flags = ch.get_moderation_flags(service=service)
        return mock_client.query.call_args, flags

    def test_query_uses_array_flatten_not_array_join(self):
        call, _ = self._run()
        sql = call[0][0]
        assert "arrayFlatten(groupArray(matched_words))" in sql
        assert "arrayJoin" not in sql  # arrayJoin splits a user into N rows
        assert "GROUP BY username" in sql
        assert "WHERE service =" not in sql

    def test_query_filters_by_service_when_provided(self):
        call, _ = self._run(service="web10_ink_articles")
        sql, params = call[0][0], call[0][1]
        assert "WHERE service = %(service)s" in sql
        assert params == {"service": "web10_ink_articles"}

    def test_one_row_per_user_with_flattened_words(self):
        _, flags = self._run()
        # One row per user (no duplicates), newest first.
        assert [f["username"] for f in flags] == ["bad", "other"]
        # All matched words across the user's flags are collected on the one row.
        assert flags[0]["matched_words"] == ["nigger", "auto_hide_users"]
        assert flags[0]["flag_count"] == 2
        assert flags[0]["doc_ids"] == ["doc-1", "doc-2"]
        assert flags[1]["matched_words"] == ["kike"]
        assert flags[1]["doc_ids"] == ["doc-3"]


# ---------------------------------------------------------------------------
# Retroactive user-hide sweep (D59a) — hiding a user sweeps their EXISTING
# discover-board docs, not just future posts
# ---------------------------------------------------------------------------


class TestAutoHideRetroactiveSweep:
    def test_hide_sweeps_existing_posts(self, client):
        saved = {"auto_hide_users": []}
        with (
            patch("app.services.config.is_admin", return_value=True),
            patch("app.services.config.get_config", return_value=saved),
            patch("app.services.config.save_config"),
            patch("app.v3.services.clickhouse.get_user_discover_posts", return_value=["doc-a", "doc-b"]),
            patch("app.v3.services.clickhouse.hide_doc_from_group") as mock_hide,
        ):
            resp = client.post(
                "/v3/moderation/auto-hide", json={"token": _admin_token(), "username": "badguy", "hide": True}
            )
        assert resp.status_code == 200
        # Each existing discover-board doc is hidden from the discover group by
        # the node moderator (the same mechanism the write-path hook uses).
        assert mock_hide.call_count == 2
        mock_hide.assert_any_call(DISCOVER_GROUP_ID, "doc-a", moderation.NODE_MODERATOR)
        mock_hide.assert_any_call(DISCOVER_GROUP_ID, "doc-b", moderation.NODE_MODERATOR)

    def test_unhide_restores_existing_posts(self, client):
        saved = {"auto_hide_users": ["badguy"]}
        with (
            patch("app.services.config.is_admin", return_value=True),
            patch("app.services.config.get_config", return_value=saved),
            patch("app.services.config.save_config"),
            patch("app.v3.services.clickhouse.get_user_discover_posts", return_value=["doc-a"]),
            patch("app.v3.services.clickhouse.unhide_doc_from_group") as mock_unhide,
        ):
            resp = client.post(
                "/v3/moderation/auto-hide", json={"token": _admin_token(), "username": "badguy", "hide": False}
            )
        assert resp.status_code == 200
        mock_unhide.assert_called_once_with(DISCOVER_GROUP_ID, "doc-a")

    def test_sweep_failure_does_not_fail_endpoint(self, client):
        # The sweep is best-effort: a DB failure must not fail the list update
        # (the list is the source of truth for future posts).
        saved = {"auto_hide_users": []}
        with (
            patch("app.services.config.is_admin", return_value=True),
            patch("app.services.config.get_config", return_value=saved),
            patch("app.services.config.save_config"),
            patch("app.v3.services.clickhouse.get_user_discover_posts", side_effect=Exception("db down")),
        ):
            resp = client.post(
                "/v3/moderation/auto-hide", json={"token": _admin_token(), "username": "badguy", "hide": True}
            )
        assert resp.status_code == 200
        assert resp.json()["auto_hide_users"] == ["badguy"]

    def test_sweep_is_service_agnostic(self):
        # D60: a hide is "take this user off the board" — the sweep is NOT
        # scoped to collection_name = 'posts' (no social concept in the node).
        import app.v3.services.clickhouse as ch

        mock_client = MagicMock()
        mock_client.query.return_value = MagicMock(result_rows=[("doc-a",)])
        with patch.object(ch, "client", mock_client):
            ch.get_user_discover_posts("badguy")
        sql = mock_client.query.call_args[0][0]
        assert "collection_name" not in sql
        assert "author_key = %(author)s" in sql
        assert "group_id = %(group)s" in sql


# ---------------------------------------------------------------------------
# The node-level ban endpoint (D59a) — banned_users list, admin-only
# ---------------------------------------------------------------------------


class TestBanEndpoint:
    def test_ban_add(self, client):
        with (
            patch("app.services.config.is_admin", return_value=True),
            patch("app.v3.services.clickhouse.ban_user") as mock_ban,
            patch("app.v3.services.clickhouse.get_banned_users", return_value=["existing", "newuser"]),
        ):
            resp = client.post("/v3/moderation/ban", json={"token": _admin_token(), "username": "newuser", "ban": True})
        assert resp.status_code == 200
        assert resp.json()["banned_users"] == ["existing", "newuser"]
        mock_ban.assert_called_once_with("newuser", "node-admin")

    def test_ban_remove(self, client):
        with (
            patch("app.services.config.is_admin", return_value=True),
            patch("app.v3.services.clickhouse.unban_user") as mock_unban,
            patch("app.v3.services.clickhouse.get_banned_users", return_value=["existing"]),
        ):
            resp = client.post(
                "/v3/moderation/ban", json={"token": _admin_token(), "username": "newuser", "ban": False}
            )
        assert resp.status_code == 200
        assert resp.json()["banned_users"] == ["existing"]
        mock_unban.assert_called_once_with("newuser")

    def test_ban_empty_username_rejected(self, client):
        with patch("app.services.config.is_admin", return_value=True):
            resp = client.post("/v3/moderation/ban", json={"token": _admin_token(), "username": "  ", "ban": True})
        assert resp.status_code != 200

    def test_ban_non_admin_rejected(self):
        with TestClient(fastapi_app, raise_server_exceptions=False) as tc:
            with patch("app.services.config.is_admin", return_value=False):
                resp = tc.post("/v3/moderation/ban", json={"token": _make_token("rando"), "username": "x", "ban": True})
        assert resp.status_code == 403


# ---------------------------------------------------------------------------
# The ban read-path filter (D59a) — banned_users' docs are filtered out of
# every read path (the board read + the query engine), service-agnostic
# ---------------------------------------------------------------------------


class TestBanReadPathFilter:
    def test_board_base_sql_filters_banned(self):
        import app.v3.services.clickhouse as ch

        # The ban is a LEFT ANTI JOIN against the banned_users table (no
        # inlined list, no config read).
        sql = ch._board_base_sql(["g1"], require_membership=False)
        assert "FROM banned_users" in sql
        assert "bu.username = p.author_key" in sql

    def test_board_base_sql_ban_is_always_present(self):
        import app.v3.services.clickhouse as ch

        # The anti-join is unconditional (no parameter to toggle it) — the
        # table is empty by default, so the join is a no-op when no one is
        # banned.
        sql = ch._board_base_sql(["g1"], require_membership=True)
        assert "FROM banned_users" in sql

    def test_boundary_cte_sql_filters_banned(self):
        from app.v3.services import safe_query

        sql = safe_query._boundary_cte_sql("posts", ["g1"], "reader")
        # The banned predicate is a subquery against the banned_users table
        # (same pattern as the other ReplacingMergeTree filters).
        assert "FROM banned_users" in sql
        assert "d.author_key NOT IN" in sql

    def test_banned_users_in_raw_tables(self):
        from app.v3.services import safe_query

        # Callers must not be able to reference banned_users directly.
        assert "banned_users" in safe_query.RAW_TABLES
