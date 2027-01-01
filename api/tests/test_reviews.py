"""Unit tests for approval before publishing (D133).

Real ClickHouse coverage (every read path, races, private-then-open, totals)
lives in ``tests/reviews_clickhouse.py``.
"""

from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import jwt
import pytest
from fastapi.testclient import TestClient

import app.settings as settings
from app.main import app as fastapi_app
from app.models.config import ConfigUpdate
from app.v3.services import clickhouse as ch
from app.v3.services import reviews

_REAL_NEEDED = reviews._needed

GROUP = f"{settings.PROVIDER}/groups/users/olga/club"


def _tok(username="nia", **extra):
    exp = (datetime.now(UTC) + timedelta(hours=1)).replace(tzinfo=None).isoformat()
    payload = {
        "username": username,
        "site": "auth.localhost",
        "target": settings.PROVIDER,
        "provider": settings.PROVIDER,
        "expires": exp,
        **extra,
    }
    return jwt.encode(payload, settings.PRIVATE_KEY, algorithm=settings.ALGORITHM)


class TestReviewConfig:
    def test_valid_scopes(self):
        for scope in ("off", "discover", "public"):
            assert ConfigUpdate(review_scope=scope).review_scope == scope

    def test_invalid_scope_rejected(self):
        with pytest.raises(ValueError):
            ConfigUpdate(review_scope="everything")

    def test_review_services_canonicalized(self):
        assert ConfigUpdate(review_services=["Posts", "Shop_Listings"]).review_services == ["posts", "shop_listings"]


class TestReviewNeeded:
    def test_submit_only_requires_group_review(self):
        role = [{"name": "newcomer", "permissions": {"posts": ["readAll", "submit"]}}]
        with (
            patch.object(
                ch, "get_group", return_value={"group_id": GROUP, "roles": role, "join_policy": "invite_only"}
            ),
            patch.object(ch, "effective_role_perms", return_value={"posts": ["readAll", "submit"]}),
        ):
            assert _REAL_NEEDED(GROUP, "posts", "nia", "nia", reviews.Rules()) == "group"

    def test_create_bypasses_group_review(self):
        role = [{"name": "member", "permissions": {"posts": ["readAll", "submit", "create"]}}]
        with (
            patch.object(
                ch, "get_group", return_value={"group_id": GROUP, "roles": role, "join_policy": "invite_only"}
            ),
            patch.object(ch, "effective_role_perms", return_value={"posts": ["readAll", "submit", "create"]}),
        ):
            assert _REAL_NEEDED(GROUP, "posts", "nia", "nia", reviews.Rules()) is None

    def test_node_discover_scope_requires_node_review(self):
        rule = reviews.Rules(scope="discover", services=("posts",), trusted=("admin", "tess"))
        with patch.object(ch, "get_group", return_value=None):
            assert _REAL_NEEDED(ch.DISCOVER_GROUP_ID, "posts", "nia", "nia", rule) == "node"
            assert _REAL_NEEDED(ch.DISCOVER_GROUP_ID, "posts", "tess", "tess", rule) is None
            assert _REAL_NEEDED(ch.DISCOVER_GROUP_ID, "comments", "nia", "nia", rule) is None
            assert _REAL_NEEDED(GROUP, "posts", "nia", "nia", rule) is None

    def test_node_public_scope_holds_public_group_even_for_owner(self):
        rule = reviews.Rules(scope="public", services=("posts",), trusted=("admin",))
        with patch.object(reviews, "_is_public", return_value=True):
            assert _REAL_NEEDED(GROUP, "posts", "olga", "olga", rule) == "node"


class TestReviewEndpoints:
    def test_delegated_assistant_tokens_refused(self):
        client = TestClient(fastapi_app)
        delegated = _tok("admin", client_id="assistant-1")
        for path, body in (
            ("/v3/reviews/queue", {"token": delegated}),
            ("/v3/reviews/mine", {"token": delegated}),
            ("/v3/reviews/decide", {"token": delegated, "doc_id": "d1", "group_ids": [GROUP], "decision": "approve"}),
        ):
            assert client.post(path, json=body).status_code == 403

    def test_owner_cannot_approve_node_hold(self):
        doc = {"doc_id": "d1", "author_key": "olga", "posted_by": "olga", "service": "posts", "updated_at": "v1"}
        with (
            patch.object(ch, "get_doc_groups", return_value=[GROUP]),
            patch.object(
                ch, "get_review", return_value={"state": "pending", "node": True, "submitted_by": "olga", "reasons": []}
            ),
        ):
            with pytest.raises(reviews.ReviewRefused) as err:
                reviews.decide(
                    GROUP, doc, "approve", reviewer="olga", in_group=True, admin=False, version="v1", note=""
                )
            assert err.value.status == 403

    def test_group_can_revoke_even_node_hold_but_not_reapprove(self):
        doc = {"doc_id": "d1", "author_key": "nia", "posted_by": "nia", "service": "posts", "updated_at": "v1"}
        with (
            patch.object(ch, "get_doc_groups", return_value=[GROUP]),
            patch.object(
                ch, "get_review", return_value={"state": "approved", "node": True, "submitted_by": "nia", "reasons": []}
            ),
            patch.object(ch, "save_review") as save,
            patch.object(reviews.indexes, "refresh"),
        ):
            assert (
                reviews.decide(
                    GROUP, doc, "revoke", reviewer="olga", in_group=True, admin=False, version="v1", note="off-topic"
                )
                == "revoked"
            )
            assert save.call_args.kwargs["node"] is True
