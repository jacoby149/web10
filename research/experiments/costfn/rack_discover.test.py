"""Offline controls for the rack Discover runner; no Docker, engine or network."""
import asyncio
import copy
import math
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx
import rack_discover as rack


def board():
    posts = {f"d{n}": {"doc_id": f"d{n}", "author_key": "a", "ms": str(3000 - n * 1000), "likes": 5 - n,
                       "comments": 1, "score": 0.5 - n / 10} for n in range(3)}
    rows = [{"doc_id": f"d{n}", "author_key": "a", "created_at": f"1970-01-01T00:00:0{3 - n}Z"} for n in range(3)]
    return rows, posts


class DiscoverTests(unittest.TestCase):
    def test_board_order_and_content_are_checked(self):
        rows, posts = board()
        for order, ranked in (("newest", [3000, 2000, 1000]), ("balanced", [0.5, 0.4, 0.3])):
            want = {"posts": posts, "ranked": ranked}
            rack.check_board(rows, want, order)
            changes = {
                "order": lambda r: r.reverse(), "missing": lambda r: r.pop(),
                "repeat": lambda r: r.__setitem__(2, r[1]), "foreign": lambda r: r[2].update(doc_id="other"),
                "author": lambda r: r[0].update(author_key="b"),
                "time": lambda r: r[0].update(created_at="1970-01-01T00:00:09Z"),
            }
            for name, change in changes.items():
                changed = copy.deepcopy(rows)
                change(changed)
                with self.subTest(order=order, change=name), self.assertRaises(ValueError):
                    rack.check_board(changed, want, order)

    def test_tied_posts_may_swap(self):
        rows, posts = board()
        posts["d1"]["score"] = posts["d0"]["score"]
        rack.check_board([rows[1], rows[0], rows[2]], {"posts": posts, "ranked": [0.5, 0.5, 0.3]}, "balanced")

    def test_displayed_counts_are_compared_with_the_totals(self):
        rows, posts = board()
        answers = {"reactions": [{"ref_value": "d0", "body": {"type": "like"}}] * 5 + [{"ref_value": "d1", "body": {"type": "dislike"}}],
                   "comments": [{"body": '{"post_id":"d0"}'}, {"body": {"post_id": "d2"}}]}
        self.assertEqual(rack.shown_counts(rows, answers, {"posts": posts}), {
            "posts": 3, "posts_with_wrong_counts": 2, "likes_shown": 5, "likes_true": 12,
            "comments_shown": 2, "comments_true": 3})

    def test_score_floors_old_posts_and_rises_with_engagement(self):
        old = 60 * 86400000
        self.assertEqual(rack.score(old, 10, 2), rack.score(2 * old, 10, 2))
        self.assertGreater(rack.score(old, 11, 2), rack.score(old, 10, 2))
        self.assertGreater(rack.score(0, 0, 0), rack.score(old, 0, 0))
        self.assertTrue(math.isclose(rack.score(old, 0, 0), 0.05))

    def test_directory_pages_must_match_exactly(self):
        people = {"users": [{"username": "a", "follower_count": 3}]}
        rack.check_directory("people", people, [("a", 3)])
        groups = {"groups": [{"group_id": "g", "member_count": 2}]}
        rack.check_directory("groups", groups, [("g", 2)])
        for kind, answer, want in (("people", people, [("a", 4)]), ("groups", groups, [])):
            with self.assertRaises(ValueError):
                rack.check_directory(kind, answer, want)

    def test_requests_follow_the_app(self):
        method, path, body = rack.first_request("board-balanced", "t")
        self.assertEqual((method, path, body["limit"], body["surface"]), ("POST", "/v3/read", 50, "discover"))
        self.assertEqual(body["sort"], {"recency": 2, "likes": 0.6, "comments": 0.4, "half_life_ms": 86400000, "character": 0})
        self.assertNotIn("sort", rack.first_request("board-newest", "t")[2])
        self.assertIn("sort=popular", rack.first_request("groups-popular", "t")[1])
        rows, _ = board()
        self.assertEqual(set(rack.board_followups(rows, "r", "t")),
                         {"reactions", "comments", "reposts", "own_posts", "views", "faces"})
        # The app source these requests were read from; a change here means re-reading it.
        source = (Path(rack.__file__).resolve().parents[3] / "marketing/web10-social/src/components/Discover/DiscoverScreen.tsx").read_text()
        for line in ("w.read('reactions', { groups: [discoverId], limit: 2000 })",
                     "w.read('comments', { groups: [discoverId], limit: 2000 })", "readDiscoverFeed(sort, 50, undefined, 0,"):
            self.assertIn(line, source)

    def run_load(self, surface, respond):
        async def go():
            async with httpx.AsyncClient(transport=httpx.MockTransport(respond), base_url="http://127.0.0.1") as client:
                return await rack.load(client, "o", surface, "r", "t", 0, 0)
        return asyncio.run(go())

    def test_hidden_followup_failures_are_reported(self):
        rows, _ = board()

        def respond(request):
            if b'"service":"reactions"' in request.content:
                return httpx.Response(500)
            if b"FROM profile" in request.content:
                return httpx.Response(403)
            return httpx.Response(200, json=rows if b'"surface"' in request.content else {})

        record, page, answers = self.run_load("board-newest", respond)
        self.assertEqual((record["ok"], record["failure"], record["followup_failures"]), (False, "followup", {"reactions": "http_500"}))
        self.assertTrue(record["faces_denied"])
        self.assertIsNotNone(record["page_ms"])
        self.assertEqual(len(page), 3)
        self.assertIsNone(answers["reactions"])

    def test_people_load_reads_each_shown_persons_members(self):
        paths = []

        def respond(request):
            paths.append(request.url.path)
            if request.url.path.endswith("/directory"):
                return httpx.Response(200, json={"users": [{"username": "a"}, {"username": "b"}]})
            return httpx.Response(200, json=[{"group_id": "g"}])

        record, _, _ = self.run_load("people-popular", respond)
        self.assertTrue(record["ok"])
        self.assertEqual(paths, ["/v3/users/directory", "/v3/groups/list"] + ["/v3/groups/members/list"] * 2)

    def test_failed_first_request_is_a_failed_load(self):
        record, page, _ = self.run_load("groups-popular", lambda request: httpx.Response(500))
        self.assertEqual((record["ok"], record["failure"], page), (False, "http_500", None))

    def test_expected_order_refuses_engagement_outside_the_board(self):
        class Fake:
            def sql(self, text):
                if "max(" in text:
                    return [{"ms": "0"}]
                if "WITH TIES" in text:
                    return [{"doc_id": "d", "author_key": "a", "ms": "0", "likes": "5", "comments": "1"}]
                return [{"ref_value": "d", "likes": "4", "comments": "1"}]

        with self.assertRaisesRegex(ValueError, "outside the board"):
            rack.board_facts(Fake(), "balanced", 90 * 86400000)
        with self.assertRaisesRegex(ValueError, "too recent"):
            rack.board_facts(Fake(), "balanced", 86400000)

    def test_other_machines_are_refused(self):
        with patch.object(rack.rack_host, "require", side_effect=ValueError("restricted")), self.assertRaises(ValueError):
            asyncio.run(rack.measure(None))


if __name__ == "__main__":
    unittest.main()
