"""An assistant's whole sign-in: discover, register, approve, exchange, stop."""

import base64
import hashlib
from datetime import UTC, datetime, timedelta
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import jwt
import pytest
from fastapi.testclient import TestClient

import app.settings as settings
from app.main import app
from app.v3.endpoints import oauth
from app.v3.services import clickhouse as ch

VERIFIER = "v" * 43
CHALLENGE = base64.urlsafe_b64encode(hashlib.sha256(VERIFIER.encode()).digest()).rstrip(b"=").decode()
CALLBACK = "https://muse.example/callback?from=web10"
AUTHENTICATOR = {"origin": "http://auth.localhost"}


def session(username="alice"):
    body = {"username": username, "provider": settings.PROVIDER, "expires": "2099-01-01T00:00:00"}
    return jwt.encode(body, settings.PRIVATE_KEY, algorithm=settings.ALGORITHM)


@pytest.fixture
def http(monkeypatch):
    """In-memory registry and contracts; the code table keeps its real logic."""
    clients, contracts, refresh = {}, {}, {}
    rows = {}

    def add(client_id, secret, name, uris):
        clients[client_id] = {
            "client_id": client_id,
            "client_secret": secret,
            "client_name": name,
            "redirect_uris": uris,
        }
        return clients[client_id]

    def insert(table, values, **_):
        if table == "oauth_codes":
            rows[values[0][0]] = values[0]

    class Store:
        def query(self, sql, params=None):
            row = rows.get((params or {}).get("code_hash"))
            live = row and not row[7]
            return type("R", (), {"result_rows": [(row[2], row[5], row[1], row[3], row[8])] if live else []})

        def command(self, sql, params=None):
            if "INSERT INTO oauth_codes" in sql:
                rows[params["code_hash"]][7] = 1

    Store.insert = staticmethod(insert)
    monkeypatch.setattr(ch, "client", Store())
    monkeypatch.setattr(ch, "add_oauth_client", add)
    monkeypatch.setattr(ch, "get_oauth_client", clients.get)
    monkeypatch.setattr(ch, "grant_delegated_contract", lambda u, c, p: contracts.__setitem__((u, c), p))
    monkeypatch.setattr(ch, "get_app_permissions", lambda u, o, client_id=None: contracts.get((u, client_id), {}))
    monkeypatch.setattr(
        ch,
        "store_refresh_token",
        lambda t, c, u, f, d: refresh.__setitem__(
            t,
            {
                "client_id": c,
                "username": u,
                "family_id": f,
                "deleted": False,
                "expires_at": datetime.now(UTC) + timedelta(days=1),
            },
        ),
    )
    monkeypatch.setattr(ch, "get_refresh_token", refresh.get)
    monkeypatch.setattr(ch, "rotate_refresh_token", lambda *a: None)
    oauth._registrations.clear()
    client = TestClient(app, raise_server_exceptions=False, follow_redirects=False)
    client.contracts = contracts
    return client


def register(http, uri=CALLBACK):
    return http.post("/v3/oauth/register", json={"client_name": "Muse", "redirect_uris": [uri], "logo_uri": "x"})


def approve(http, client_id, headers=AUTHENTICATOR, **changes):
    body = {
        "token": session(),
        "client_id": client_id,
        "redirect_uri": CALLBACK,
        "state": "s t",
        "scope": "posts:create posts:readAll",
        "code_challenge": CHALLENGE,
        "code_challenge_method": "S256",
    }
    return http.post("/v3/oauth/authorize", json=body | changes, headers=headers)


def exchange(http, client_id, **fields):
    return http.post("/v3/oauth/token", data={"client_id": client_id, "redirect_uri": CALLBACK, **fields})


def test_an_assistant_signs_in_and_stops_when_disconnected(http):
    found = http.get("/.well-known/oauth-authorization-server").json()
    assert found["code_challenge_methods_supported"] == ["S256"]
    assert urlsplit(found["registration_endpoint"]).path == "/v3/oauth/register"
    client_id = register(http).json()["client_id"]

    opened = http.get("/v3/oauth/authorize", params={"client_id": client_id, "state": "s t", "oauth": "0"})
    target = urlsplit(opened.headers["location"])
    assert target.netloc.startswith("auth.")
    assert parse_qs(target.query) == {"oauth": ["1"], "client_id": [client_id], "state": ["s t"]}

    back = urlsplit(approve(http, client_id).json()["redirect_to"])
    answer = parse_qs(back.query)
    assert back.netloc == "muse.example" and answer["from"] == ["web10"]
    assert answer["state"] == ["s t"] and answer["iss"] == [found["issuer"]]
    assert http.contracts == {("alice", client_id): {"posts": ["create", "readAll"]}}

    code = {"grant_type": "authorization_code", "code": answer["code"][0]}
    issued = exchange(http, client_id, code_verifier=VERIFIER, **code)
    assert issued.status_code == 200 and issued.headers["cache-control"] == "no-store"
    claims = jwt.decode(issued.json()["access_token"], options={"verify_signature": False})
    assert (claims["username"], claims["client_id"]) == ("alice", client_id)
    assert exchange(http, client_id, code_verifier=VERIFIER, **code).json()["error"] == "invalid_grant"

    again = {"grant_type": "refresh_token", "refresh_token": issued.json()["refresh_token"]}
    assert exchange(http, client_id, **again).status_code == 200
    http.contracts.clear()
    assert exchange(http, client_id, **again).json()["error"] == "invalid_grant"


@pytest.mark.parametrize("verifier", [{}, {"code_verifier": "w" * 43}])
def test_a_stolen_code_is_useless_without_the_verifier(http, verifier):
    client_id = register(http).json()["client_id"]
    code = approve(http, client_id).json()["code"]
    stolen = exchange(http, client_id, grant_type="authorization_code", code=code, **verifier)
    assert (stolen.status_code, stolen.json()["error"]) == (400, "invalid_grant")


@pytest.mark.parametrize(
    "headers,changes,status",
    [
        ({"origin": "https://other-app.example"}, {}, 403),
        (AUTHENTICATOR, {"code_challenge": None}, 400),
        (AUTHENTICATOR, {"code_challenge_method": "plain"}, 400),
        (AUTHENTICATOR, {"scope": ""}, 400),
        (AUTHENTICATOR, {"scope": "*:create"}, 400),
        (AUTHENTICATOR, {"scope": "group:manageRoles"}, 400),
        (AUTHENTICATOR, {"scope": "posts:updateAll"}, 400),
        (AUTHENTICATOR, {"redirect_uri": "https://evil.example/"}, 400),
    ],
)
def test_a_bad_approval_grants_nothing(http, headers, changes, status):
    client_id = register(http).json()["client_id"]
    with patch.object(ch, "store_oauth_code") as code:
        assert approve(http, client_id, headers, **changes).status_code == status
    code.assert_not_called()
    assert not http.contracts


@pytest.mark.parametrize(
    "uri",
    ["http://muse.example/cb", "javascript:alert(1)", "https://a@b.example/", "https://x.example/#f", "https://["],
)
def test_unsafe_return_addresses_cannot_register(http, uri):
    assert register(http, uri).status_code == 400


def test_registration_is_capped_and_allows_a_local_app(http):
    assert register(http, "http://127.0.0.1:3000/cb").status_code == 201
    codes = [register(http).status_code for _ in range(oauth._MAX_REGISTRATIONS_PER_HOUR)]
    assert codes[-1] == 429 and codes.count(201) == oauth._MAX_REGISTRATIONS_PER_HOUR - 1
