"""Repro-gate tests for opt-in Continue with Google sign-in (OIDC + PKCE)."""

from unittest.mock import MagicMock, patch
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi.testclient import TestClient

import app.settings as settings
from app.main import app as fastapi_app
from app.v3.endpoints import google_auth


@pytest.fixture
def client():
    with patch("app.v3.services.clickhouse.client"):
        yield TestClient(fastapi_app)


@pytest.fixture
def google_enabled(monkeypatch):
    monkeypatch.setattr(settings, "GOOGLE_LOGIN_CLIENT_ID", "test-client.apps.googleusercontent.com")
    monkeypatch.setattr(settings, "GOOGLE_LOGIN_CLIENT_SECRET", "test-secret")
    monkeypatch.setattr(settings, "GOOGLE_LOGIN_REDIRECT_URI", "https://api.torah.web10.app/v3/auth/google/callback")
    monkeypatch.setattr(settings, "GOOGLE_LOGIN_AUTH_URL", "https://auth.torah.web10.app")


def test_disabled_by_default(client, monkeypatch):
    monkeypatch.setattr(settings, "GOOGLE_LOGIN_CLIENT_ID", "")
    assert client.get("/v3/auth/providers").json() == {"google": False}
    assert client.get("/v3/auth/google/start", follow_redirects=False).status_code == 404
    assert client.get("/v3/auth/google/callback?code=x&state=y").status_code == 404
    assert client.post("/v3/auth/google/complete", json={"ticket": "x"}).status_code == 404


def test_start_sets_pkce_state_and_callback_rejects_bad_state(client, google_enabled):
    assert client.get("/v3/auth/providers").json() == {"google": True}
    start = client.get("/v3/auth/google/start", follow_redirects=False)
    assert start.status_code == 302
    qs = parse_qs(urlparse(start.headers["location"]).query)
    assert qs["redirect_uri"] == [settings.GOOGLE_LOGIN_REDIRECT_URI]
    assert qs["code_challenge_method"] == ["S256"]
    assert "w10_g_state=" in start.headers.get("set-cookie", "")
    assert "HttpOnly" in start.headers.get("set-cookie", "")

    # Missing/wrong CSRF state denied.
    assert client.get("/v3/auth/google/callback?code=abc&state=wrong").status_code == 400


def test_callback_denies_unverified_or_forged_id_token(client, google_enabled):
    state_jwt = google_auth._mint_signed(
        {"purpose": "google_oauth_state", "state": "s1", "nonce": "n1", "verifier": "v1"}
    )
    fake_tok = MagicMock(status_code=200)
    fake_tok.json.return_value = {"id_token": "forged.jwt.token"}
    client.cookies.set(google_auth._STATE_COOKIE, state_jwt)
    with (
        patch("app.v3.endpoints.google_auth.requests.post", return_value=fake_tok),
        patch("app.v3.endpoints.google_auth._verify_google_id_token", side_effect=ValueError("unverified")),
    ):
        resp = client.get("/v3/auth/google/callback?code=abc&state=s1", follow_redirects=False)
    assert resp.status_code == 401


def test_signup_requires_username_never_merges_by_email_and_denies_replay(client, google_enabled):
    ticket = google_auth._mint_signed({"purpose": "google_signup", "sub": "g-123", "email": "alice@example.com"})
    assert client.post("/v3/auth/google/inspect", json={"ticket": ticket}).json() == {
        "mode": "signup",
        "email": "alice@example.com",
    }

    # Invalid username rejected.
    with patch("app.v3.services.clickhouse.get_external_identity", return_value=None):
        assert (
            client.post("/v3/auth/google/complete", json={"ticket": ticket, "username": "Bad Name!"}).status_code == 401
        )

    # Existing email does NOT auto-merge; creates new user only with chosen username.
    with (
        patch("app.v3.services.clickhouse.get_external_identity", return_value=None),
        patch("app.v3.services.clickhouse.create_user", return_value={"username": "aliceg"}) as create_mock,
        patch("app.v3.services.clickhouse.save_external_identity") as save_mock,
    ):
        resp = client.post("/v3/auth/google/complete", json={"ticket": ticket, "username": "aliceg"})
    assert resp.status_code == 200
    assert resp.json()["username"] == "aliceg" and resp.json()["created"] is True and resp.json()["token"]
    create_mock.assert_called_once()
    save_mock.assert_called_once_with("google", "g-123", "aliceg", "alice@example.com")

    # Replaying signup ticket after link exists is denied (409).
    with patch(
        "app.v3.services.clickhouse.get_external_identity",
        return_value={"username": "aliceg", "email": "alice@example.com"},
    ):
        assert client.post("/v3/auth/google/complete", json={"ticket": ticket, "username": "other"}).status_code == 409


def test_returning_google_user_ignores_supplied_username(client, google_enabled):
    ticket = google_auth._mint_signed(
        {"purpose": "google_login", "sub": "g-123", "username": "aliceg", "email": "alice@example.com"}
    )
    with (
        patch(
            "app.v3.services.clickhouse.get_external_identity",
            return_value={"username": "aliceg", "email": "alice@example.com"},
        ),
        patch("app.v3.services.clickhouse.get_user", return_value={"username": "aliceg"}),
    ):
        resp = client.post("/v3/auth/google/complete", json={"ticket": ticket, "username": "victim"})
    assert resp.status_code == 200
    assert resp.json()["username"] == "aliceg"
    assert resp.json()["created"] is False


def test_external_identities_schema_idempotent():
    from app.v3.services import clickhouse as ch

    with patch.object(ch, "client") as mock_client:
        ch.ensure_external_identities_schema()
        mock_client.command.assert_called_once()
        sql = mock_client.command.call_args.args[0]
        assert "CREATE TABLE IF NOT EXISTS external_identities" in sql
