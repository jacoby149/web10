"""Shared fixtures for the API test suite."""

import datetime
import socket
import sys
import types
from unittest.mock import MagicMock, patch

sys.modules["boto3"] = MagicMock()
sys.modules["botocore"] = MagicMock()
sys.modules["botocore.config"] = MagicMock()
sys.modules["clickhouse_connect"] = MagicMock()


# clickhouse_connect.driver.exceptions — a REAL exception class, so
# `except _ch_exceptions.Error` clauses stay valid under the mock (a bare
# MagicMock is not a catchable class).
class _ClickHouseError(Exception):
    pass


_ch_exceptions_mod = types.ModuleType("clickhouse_connect.driver.exceptions")
_ch_exceptions_mod.Error = _ClickHouseError
_ch_driver_mod = types.ModuleType("clickhouse_connect.driver")
_ch_driver_mod.exceptions = _ch_exceptions_mod
sys.modules["clickhouse_connect.driver"] = _ch_driver_mod
sys.modules["clickhouse_connect.driver.exceptions"] = _ch_exceptions_mod

import jwt
import pytest

import app.settings as settings

# The mocked database would let the index worker run in the background.
settings.INDEX_WORKER_ENABLED = False


@pytest.fixture(autouse=True)
def _indexes_off():
    """A test that starts the app would leave fast indexes on for the next one."""
    from app.v3.services import indexes

    indexes._enabled = False
    yield
    indexes._enabled = False


@pytest.fixture(autouse=True)
def _review_off(monkeypatch):
    """Approval before publishing is off, as on a node that never turned it on. The mocked
    database has no saved config to read. tests/reviews_clickhouse.py covers it for real."""
    from app.v3.services import reviews

    monkeypatch.setattr(reviews, "rules", reviews.Rules)
    monkeypatch.setattr(reviews, "_needed", lambda *_: None)


def _make_token(payload: dict) -> str:
    return jwt.encode(payload, settings.PRIVATE_KEY, algorithm=settings.ALGORITHM)


def _future_iso(minutes_from_now: int = 60) -> str:
    return (datetime.datetime.utcnow() + datetime.timedelta(minutes=minutes_from_now)).isoformat()


def _past_iso(minutes_ago: int = 60) -> str:
    return (datetime.datetime.utcnow() - datetime.timedelta(minutes=minutes_ago)).isoformat()


@pytest.fixture
def valid_token_payload():
    return {
        "username": "testuser",
        "site": "auth.localhost",
        "target": settings.PROVIDER,
        "provider": settings.PROVIDER,
        "expires": _future_iso(),
    }


@pytest.fixture
def valid_token(valid_token_payload):
    return _make_token(valid_token_payload)


@pytest.fixture
def expired_token_payload():
    return {
        "username": "testuser",
        "site": "auth.localhost",
        "target": settings.PROVIDER,
        "provider": settings.PROVIDER,
        "expires": _past_iso(),
    }


@pytest.fixture
def expired_token(expired_token_payload):
    return _make_token(expired_token_payload)


@pytest.fixture
def anon_payload():
    return {
        "username": "anon",
        "site": None,
        "target": settings.PROVIDER,
        "provider": settings.PROVIDER,
        "expires": None,
    }


@pytest.fixture
def anon_token(anon_payload):
    return _make_token(anon_payload)


@pytest.fixture
def cross_origin_token_payload():
    return {
        "username": "otheruser",
        "site": "myapp.example.com",
        "target": settings.PROVIDER,
        "provider": settings.PROVIDER,
        "expires": _future_iso(),
    }


@pytest.fixture
def cross_origin_token(cross_origin_token_payload):
    return _make_token(cross_origin_token_payload)


@pytest.fixture
def service_manager_token_payload():
    return {
        "username": "testuser",
        "site": "auth.localhost",
        "target": settings.PROVIDER,
        "provider": settings.PROVIDER,
        "expires": _future_iso(),
    }


@pytest.fixture
def service_manager_token(service_manager_token_payload):
    return _make_token(service_manager_token_payload)


@pytest.fixture
def mock_twilio():
    with patch("app.services.twilio.Client") as m:
        yield m


@pytest.fixture
def mock_certify_post():
    """Pinned HTTPS transport, with deterministic public DNS and no network."""
    with (
        patch(
            "app.services.auth.socket.getaddrinfo",
            return_value=[(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 443))],
        ),
        patch("app.services.auth.urllib3.HTTPSConnectionPool") as pool,
    ):
        m = pool.return_value.urlopen
        m.return_value.status = 200
        yield m


@pytest.fixture
def mock_requests_get():
    with patch("app.endpoints.system.requests.get") as m:
        yield m
