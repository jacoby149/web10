"""Two communities on two nodes, and one reader who follows people on both.

Runs inside node B's container. Everything goes through the HTTP API, as an app would.
Node A is the loud one: every post has likes. Node B is quiet.
"""

import json
import sys
from concurrent.futures import ThreadPoolExecutor

import requests

A, B = "http://api-a", "http://api-b"
POSTS, AUTHORS, FANS = 30, 5, 4
READ = ["posts", "reactions", "comments", "profile"]
ROLES = [
    {"name": "owner", "permissions": {"group": ["assignRoles", "revokeRoles"], **{s: ["readAll", "create"] for s in READ}}},
    {"name": "member", "permissions": {**{s: ["readAll"] for s in READ}, "reactions": ["readAll", "create"]}},
]
http = requests.Session()
http.trust_env = False
http.mount("http://", requests.adapters.HTTPAdapter(pool_maxsize=16))


def post(node, path, data, expected=200):
    response = http.post(node + path, json=data, timeout=60)
    assert response.status_code == expected, f"{node}{path}: {response.status_code} {response.text[:200]}"
    return response.json()


def person(node, name):
    account = {"username": name, "password": "synthetic-demo-password"}
    post(node, "/v3/signup", account)
    return post(node, "/v3/login", account)["token"]


def community(node, label, likes, fans):
    people = []
    for n in range(AUTHORS):
        name = f"{label}{n}"
        token = person(node, name)
        policy = "closed" if n == AUTHORS - 1 else "open"
        group = post(node, "/v3/groups/create", {
            "token": token, "name": "followers", "join_policy": policy, "roles": ROLES, "members": [],
        })["group_id"]  # fmt: skip
        people.append({"name": name, "token": token, "group": group, "policy": policy})

    def write(job):
        who, n = job
        doc = post(node, "/v3/create", {
            "token": who["token"], "service": "posts", "groups": [who["group"]],
            "body": {"text": f"{who['name']} post {n}"},
        })["doc_id"]  # fmt: skip
        for fan in fans[:likes]:
            post(node, "/v3/create", {
                "token": fan, "service": "reactions", "groups": [who["group"]], "ref_value": doc, "body": {"type": "like"},
            })  # fmt: skip

    for who in people:
        for fan in fans:
            if who["policy"] == "open":
                post(node, "/v3/groups/join", {"token": fan, "group_id": who["group"]})
            else:
                post(node, "/v3/groups/members/add", {
                    "token": who["token"], "group_id": who["group"], "member_key": decode(fan), "role": "member"})  # fmt: skip
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(write, [(who, n) for n in range(POSTS) for who in people]))
    return people


def decode(token):
    import jwt

    return jwt.decode(token, options={"verify_signature": False})["username"]


alice = person(A, "alice")
on_a = community(A, "a", FANS, [person(A, f"fan{n}") for n in range(FANS)])
on_b = community(B, "b", 1, [person(B, "fan0")])
# Alice has no account on B. She joins with her token from A, and nobody lets her into the closed group.
for node, people in ((A, on_a), (B, on_b)):
    for who in people:
        if who["policy"] == "open":
            post(node, "/v3/groups/join", {"token": alice, "group_id": who["group"]})
refused = http.post(B + "/v3/groups/join", json={"token": alice, "group_id": on_b[-1]["group"]}, timeout=60).status_code
assert refused in (401, 403), refused
post(B, "/v3/login", {"username": "alice", "password": "synthetic-demo-password"}, 401)
json.dump({
    "alice": alice, "posts_each": POSTS * (AUTHORS - 1), "likes_per_post": {"a": FANS, "b": 1},
    "b_first": {"token": on_b[0]["token"], "group": on_b[0]["group"], "name": on_b[0]["name"]},
    "b_closed": on_b[-1]["name"], "a_closed": on_a[-1]["name"],
}, sys.stdout)  # fmt: skip
