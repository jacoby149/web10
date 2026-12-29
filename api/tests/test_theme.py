"""Tests for generic public GET /theme + GET /theme.css and ConfigUpdate validation."""

from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import jwt
import pytest
from fastapi.testclient import TestClient

import app.settings as settings
from app.main import app as fastapi_app


@pytest.fixture
def client():
    with patch("app.v3.services.clickhouse.client"):
        yield TestClient(fastapi_app)


@pytest.fixture
def admin_token():
    payload = {
        "username": "testadmin",
        "site": "auth.localhost",
        "target": settings.PROVIDER,
        "provider": settings.PROVIDER,
        "expires": (datetime.now(UTC) + timedelta(minutes=60)).isoformat(),
    }
    return jwt.encode(payload, settings.PRIVATE_KEY, algorithm=settings.ALGORITHM)


def test_default_theme_and_css_are_safe_and_empty(client):
    with patch("app.services.config.get_config", return_value={}):
        resp = client.get("/theme")
        assert resp.status_code == 200
        data = resp.json()
        assert data["version"] == 1
        assert data["brand_name"] == "web10"
        assert data["logo_light"] == ""
        assert data["logo_dark"] == ""
        assert data["palette"] == {"light": {}, "dark": {}}
        assert data["fonts"] == {}
        assert "etag" in resp.headers or "ETag" in resp.headers

        # No secrets leaked.
        for forbidden in ("private_key", "s3_secret_key", "stripe_live_key", "twilio_auth_token", "admins"):
            assert forbidden not in data

        css_resp = client.get("/theme.css")
        assert css_resp.status_code == 200
        assert css_resp.headers["content-type"].startswith("text/css")
        assert css_resp.text == "/* web10 default theme */\n"

        # ETag 304 round-trip.
        etag = css_resp.headers["etag"]
        assert client.get("/theme.css", headers={"If-None-Match": etag}).status_code == 304
        assert client.get("/theme", headers={"If-None-Match": etag}).status_code == 304


def test_custom_theme_renders_safe_css_custom_properties(client):
    saved = {
        "brand_text": "TorahAnytime",
        "logo_light": "https://cdn.example.com/ta-dark.png",
        "logo_dark": "https://cdn.example.com/ta-light.png",
        "theme_light": {
            "brand": "#1873e7",
            "secondary": "#f48204",
            "background": "#fcfdfd",
        },
        "theme_dark": {
            "brand": "#5d9dee",
            "background": "#0b1220",
        },
        "theme_fonts": {"sans": "inter", "display": "space-grotesk"},
        # Malicious/invalid stored values must still be dropped at read time.
        "s3_secret_key": "should-never-appear",
    }
    with patch("app.services.config.get_config", return_value=saved):
        data = client.get("/theme").json()
        assert data["brand_name"] == "TorahAnytime"
        assert data["palette"]["light"]["brand"] == "#1873E7"
        assert data["palette"]["light"]["secondary"] == "#F48204"
        assert data["palette"]["dark"]["brand"] == "#5D9DEE"
        assert "s3_secret_key" not in data

        css = client.get("/theme.css").text
        assert ':root[data-theme="light"]' in css
        assert "--color-brand: #1873E7;" in css
        assert "--color-brand-secondary: #F48204;" in css
        assert "--color-brand-secondary-muted:" in css
        assert "--color-brand-secondary-text:" in css
        assert "--color-background: #FCFDFD;" in css
        assert "--color-brand-300:" in css
        assert "--color-brand-muted:" in css
        assert "--color-ring: #1873E7;" in css
        assert "--color-brand: #5D9DEE;" in css
        assert "@import" not in css
        assert "url(" not in css


@pytest.mark.parametrize(
    "bad_update",
    [
        {"theme_light": {"brand": "red; background:url(https://evil.example)"}},
        {"theme_light": {"brand": "#fff"}},
        {"theme_dark": {"unknown_token": "#112233"}},
        {"logo_light": "javascript:alert(1)"},
        {"logo_dark": "data:text/html,<script>alert(1)</script>"},
        {"logo_light": 'https://evil.example/a.png" onload="alert(1)'},
        {"theme_fonts": {"sans": "https://fonts.googleapis.com/css2?family=Evil"}},
        {"theme_fonts": {"body": "inter"}},
        {"brand_favicon": "javascript:alert(1)"},
        {"brand_banner_link": "javascript:alert(1)"},
        {"brand_banner": "x" * 241},
        {"brand_tagline": "x" * 161},
        {"brand_nav_labels": {"unknown_tab": "Oops"}},
        {"brand_nav_labels": {"people": "x" * 25}},
        {"app_settings": {"Bad App": {}}},
        {"app_settings": {"web10-social": ["not", "an", "object"]}},
        {"app_settings": {"web10-social": {"x": "y" * 20_000}}},
    ],
)
def test_config_update_rejects_invalid_theme_inputs(client, admin_token, bad_update):
    with (
        patch("app.services.config.list_admins", return_value=["testadmin"]),
        patch("app.services.config.get_config", return_value={}),
        patch("app.services.config.save_config") as save_mock,
    ):
        resp = client.post(
            "/config/update",
            json={"token": {"token": admin_token}, "update": bad_update},
        )
        assert resp.status_code == 422, resp.text
        save_mock.assert_not_called()


def test_config_update_accepts_valid_theme_fields(client, admin_token):
    with (
        patch("app.services.config.list_admins", return_value=["testadmin"]),
        patch("app.services.config.get_config", return_value={}),
        patch("app.services.config.save_config") as save_mock,
    ):
        resp = client.post(
            "/config/update",
            json={
                "token": {"token": admin_token},
                "update": {
                    "brand_text": "TorahAnytime",
                    "logo_light": "/ta-light.png",
                    "logo_dark": "https://cdn.example.com/ta-dark.png",
                    "theme_light": {"brand": "#1873e7", "secondary": "#f48204"},
                    "theme_dark": {"brand": "#5d9dee"},
                    "theme_fonts": {"sans": "manrope", "display": "playfair-display"},
                    "brand_favicon": "https://cdn.example.com/favicon.svg",
                    "brand_tagline": "Torah lectures and community.",
                    "brand_banner": "Today's learning preview",
                    "brand_banner_link": "https://example.com/dedicate",
                    "brand_banner_cta": "Dedicate",
                    "brand_nav_labels": {"people": "Speakers", "video": "Shiurim"},
                },
            },
        )
        assert resp.status_code == 200, resp.text
        saved = save_mock.call_args[0][0]
        assert saved["theme_light"] == {"brand": "#1873E7", "secondary": "#F48204"}
        assert saved["theme_dark"] == {"brand": "#5D9DEE"}
        assert saved["logo_light"] == "/ta-light.png"
        assert saved["theme_fonts"] == {"sans": "manrope", "display": "playfair-display"}
        assert saved["brand_favicon"] == "https://cdn.example.com/favicon.svg"
        assert saved["brand_tagline"] == "Torah lectures and community."
        assert saved["brand_banner"] == "Today's learning preview"
        assert saved["brand_nav_labels"] == {"people": "Speakers", "video": "Shiurim"}


def test_app_settings_are_served_without_being_interpreted(client):
    saved = {"web10-social": {"surfaces": ["posts"], "anything": {"nested": [1, None]}}}
    with patch("app.services.config.get_config", return_value={"app_settings": saved}):
        first = client.get("/theme")
    assert first.json()["app_settings"] == saved
    with patch("app.services.config.get_config", return_value={"app_settings": {"BAD ID": {}}}):
        broken = client.get("/theme")
    assert broken.json()["app_settings"] == {} and broken.headers["etag"] != first.headers["etag"]
