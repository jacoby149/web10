"""Offline controls for the rack runner; no Docker, engine or network."""
import asyncio
import copy
import json
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx
import rack_feed as rack
import rack_host
import restore_realism as restore


def answer():
    doc = "11111111-1111-4111-8111-111111111111"
    facts = {
        "groups": {"r": ["g/followers"]}, "pages": {"r": [doc]},
        "posts": {doc: {"author_key": "a", "body": '{"text":"hi"}', "ms": "1000"}},
        "profiles": {"a": {"display_name": "A"}},
        "engagement": {doc: [{"kind": "like", "groups": ["g/followers", rack.DISCOVER], "n": "2"},
                             {"kind": "like", "groups": [rack.DISCOVER], "n": "3"},
                             {"kind": "comment", "groups": ["elsewhere"], "n": "9"}]},
        "views_before": {doc: {"impressions": "4", "reach": "3"}},
        "views_after": {doc: {"impressions": "6", "reach": "5"}}}
    main = {"rows": [{"doc_id": doc, "author_key": "a", "body": {"text": "hi"}, "group_id": "g/followers",
                      "created_at": "1970-01-01T00:00:01Z", "profile_body": '{"display_name":"A"}',
                      "likes": 2, "dislikes": 0, "comments": 0, "reposts": 0}]}
    follow = [{"rows": [{"ref_value": doc, "like_count": 5, "dislike_count": 0}]}, {"rows": []},
              {doc: {"impressions": 5, "reach": 4}}]
    return facts, main, follow, doc


class RackTests(unittest.TestCase):
    def test_exact_answer_passes(self):
        facts, main, follow, _ = answer()
        rack.check("r", main, follow, facts)

    def test_each_wrong_answer_is_caught(self):
        facts, main, follow, doc = answer()
        changes = {
            "order": lambda m, f: m["rows"].append(m["rows"][0]),
            "author": lambda m, f: m["rows"][0].update(author_key="b"),
            "body": lambda m, f: m["rows"][0].update(body={"text": "no"}),
            "time": lambda m, f: m["rows"][0].update(created_at="1970-01-01T00:00:02Z"),
            "group": lambda m, f: m["rows"][0].update(group_id="other"),
            "profile": lambda m, f: m["rows"][0].update(profile_body=None),
            "page likes": lambda m, f: m["rows"][0].update(likes=5),
            "reactions": lambda m, f: f[0]["rows"][0].update(like_count=2),
            "missing reactions": lambda m, f: f[0].update(rows=[]),
            "comments": lambda m, f: f[1]["rows"].append({"post_id": doc, "comment_count": 9}),
            "views low": lambda m, f: f[2][doc].update(impressions=3),
            "views high": lambda m, f: f[2][doc].update(reach=6),
            "foreign post": lambda m, f: f[2].update(other={}),
        }
        for name, change in changes.items():
            changed_main, changed_follow = copy.deepcopy(main), copy.deepcopy(follow)
            change(changed_main, changed_follow)
            with self.subTest(name), self.assertRaises(ValueError):
                rack.check("r", changed_main, changed_follow, facts)

    def test_readers_are_never_reused(self):
        serial, bursts = rack.split_readers(list("abcdef"), 1, [2, 3])
        self.assertEqual((serial, bursts), (["a"], [["b", "c"], ["d", "e", "f"]]))
        with self.assertRaises(ValueError):
            rack.split_readers(list("abcde"), 1, [2, 3])

    def test_short_pages_are_skipped_until_enough_readers_qualify(self):
        readers = [f"r{index}" for index in range(180)]
        asked = []

        class Fake:
            def sql(self, text):
                if "repost_of" in text:
                    return [{"n": "0"}]
                if "LIMIT 22 BY" in text:
                    # Every third reader has a short page.
                    return [{"reader": r, "doc": f"d{n}", "ms": str(99 - n)} for r in asked[-1]
                            for n in range(20 if int(r[1:]) % 3 == 0 else 21)]
                if text.startswith("SELECT member_key"):
                    asked.append([r for r in readers if f"'{r}'" in text])
                    return [{"member_key": r, "group_id": "g/followers"} for r in asked[-1]]
                if text.startswith("SELECT doc_id"):
                    return [{"doc_id": f"d{n}", "author_key": "a", "body": "{}", "ms": "1"} for n in range(21)]
                return []

        facts, skipped = rack.page_facts(Fake(), readers, 60)
        self.assertGreaterEqual(len(facts["pages"]), 60)
        self.assertEqual((len(asked), skipped), (2, {"short page": 34}))

    def test_group_list_failure_is_reported_and_mismatch_refused(self):
        def client(status, groups):
            def respond(request):
                if request.url.path == "/v3/login":
                    return httpx.Response(200, json={"token": "t"})
                calls.append(1)
                return httpx.Response(status, json=[{"group_id": g} for g in groups])
            return httpx.AsyncClient(transport=httpx.MockTransport(respond), base_url="http://127.0.0.1")

        manifest = {"password": "p", "origin": "o"}
        facts = {"groups": {"a": ["g/followers"], "b": ["g/followers"]}}
        for status, groups, expected_calls in ((200, ["g/followers", "other"], 2), (500, [], 1)):
            calls = []
            sessions, listing = asyncio.run(rack.sign_in(client(status, groups), manifest, ["a", "b"], facts))
            self.assertEqual((listing, len(calls)), (status, expected_calls))
            self.assertEqual(sessions, {"a": ("t", ["g/followers"]), "b": ("t", ["g/followers"])})
        calls = []
        with self.assertRaises(ValueError):
            asyncio.run(rack.sign_in(client(200, ["x/followers"]), manifest, ["a", "b"], facts))

    def test_view_lists_stay_under_the_query_size_limit(self):
        sizes = []

        class Fake:
            def sql(self, text):
                sizes.append(len(text))
                return []

        docs = [f"{index:036d}" for index in range(9450)]
        self.assertEqual(rack.views(Fake(), docs), {})
        self.assertEqual(len(sizes), 5)
        self.assertLess(max(sizes), 262144)

    def test_schedule_is_fixed(self):
        self.assertEqual(rack.arrivals(4, 2), [0, 0.5, 1, 1.5])
        for bad in ((0, 1), (1, 0)):
            with self.assertRaises(ValueError):
                rack.arrivals(*bad)

    def test_late_and_failed_loads_are_not_hidden(self):
        base = {"due_s": 0, "lag_ms": 1, "page_ms": 5, "ok": True, "failure": None}
        result = rack.summarize([{**base, "done_s": 1}, {**base, "done_s": 62}, {**base, "done_s": 70},
                                 {**base, "done_s": 64, "ok": False, "failure": "http_500"}], 60)
        self.assertEqual((result["offered"], result["correct"], result["correct_in_window"]), (4, 3, 1))
        self.assertEqual(result["unfinished_at_drain_check"], 2)
        self.assertEqual(result["failures"], {"http_500": 1})
        self.assertEqual(result["feed_ms"]["p95"], 70000)

    def test_other_machines_are_refused(self):
        with self.assertRaises(ValueError):
            rack_host.require()
        with patch.object(rack_host.platform, "system", return_value="Linux"), \
             patch.object(rack_host.socket, "gethostname", return_value="web10-debian"), \
             self.assertRaises(ValueError):
            rack_host.require()

    def test_profile_must_match_the_current_vm(self):
        with patch.object(rack_host.os, "cpu_count", return_value=16), \
             patch.object(rack_host.os, "sysconf", side_effect=lambda key: 4096 if "SIZE" in key else 31 * 2**18):
            self.assertEqual(rack_host.profile("16x32")["server_gib"], 14)
            with self.assertRaises(ValueError):
                rack_host.profile("32x64")

    def test_profiles_leave_room_for_the_vm(self):
        for name, item in rack_host.PROFILES.items():
            with self.subTest(name):
                self.assertGreaterEqual(item["ram_gib"] - item["api_gib"] - item["engine_gib"], 5)
                self.assertLess(item["server_gib"], item["engine_gib"])

    def test_rack_restore_checks_the_host_before_reading_input(self):
        with patch.object(restore, "verified_input") as read, self.assertRaisesRegex(ValueError, "restricted"):
            restore.restore("in", "v", "id", "sha", "web10-costfn-frozen-rack", 6095, "/nonexistent/r.json", rack=True)
        read.assert_not_called()

    def test_overlay_runs_ordinary_web10_with_policy_on(self):
        text = (Path(rack.__file__).parent / "rack.compose.yml").read_text()
        self.assertIn('"app.main:app"', text)
        for forbidden in ("research_api", "QUERY_EVAL_NO_POLICY", "QUERY_EVAL_STUB", "COSTFN_ARM"):
            self.assertNotIn(forbidden, text)

    def test_captured_feed_is_current(self):
        self.assertEqual(len(rack.core_feed.wire()["requests"]), 4)
        json.dumps(rack.rack_host.PROFILES)


if __name__ == "__main__":
    unittest.main()
