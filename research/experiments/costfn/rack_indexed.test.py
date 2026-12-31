"""Offline controls for the indexed-load runner; no Docker, engine or network."""
import copy
import json
import unittest

import rack_discover as discover
import rack_indexed as rack

WIRE = json.loads(rack.WIRE.read_bytes())
ROWS = [{"doc_id": "d1", "author_key": "ann"}, {"doc_id": "d2", "author_key": "bob"}]


def replay(kind, answers):
    out = []
    for request in WIRE[kind][1:]:
        path, body = rack.fill(request, "r", "t", ["g/followers"], ROWS)
        found = next((value for key, value in answers.items() if key in body.get("sql", path)), {"rows": []})
        out.append((path, body, found))
    return out


class IndexedTests(unittest.TestCase):
    def test_recorded_requests_are_filled_completely(self):
        for kind, size in (("feed", 5), ("discover", 8)):
            self.assertEqual(len(WIRE[kind]), size)
            for request in WIRE[kind]:
                _, body = rack.fill(request, "reader", "token", ["g1/followers", "g2/followers"], ROWS)
                text = json.dumps(body)
                self.assertNotIn("__", text)
                self.assertEqual(body["token"], "token")
        path, body = rack.fill(WIRE["feed"][1], "r", "t", ["g1/followers"], ROWS)
        self.assertIn("'ann','bob'", body["sql"])
        self.assertEqual(body["groups"], [discover.followers("ann"), discover.followers("bob")])
        self.assertEqual(rack.fill(WIRE["feed"][0], "r", "t", ["g1", "g2"], [])[1]["groups"], ["g1", "g2"])

    def test_the_new_path_is_what_is_measured(self):
        text = json.dumps(WIRE)
        for table in ("posts.newest", "reactions.by_target_totals", "comments.by_post_totals", "posts.by_repost"):
            self.assertIn(table, text)
        declared = {f"{service}.{name}" for service, names in rack.INDEXES.items() for name in names}
        self.assertEqual(declared, {"reactions.by_target", "comments.by_post", "posts.by_repost"})

    def test_feed_answers_are_checked(self):
        rows = [{**row, "body": {"n": 1}, "created_at": "1970-01-01T00:00:01Z", "group_id": "g/followers"} for row in ROWS]
        facts = {"groups": {"r": ["g/followers"]}, "pages": {"r": ["d1", "d2"]},
                 "posts": {row["doc_id"]: {"author_key": row["author_key"], "body": '{"n":1}', "ms": "1000"} for row in ROWS},
                 "profiles": {"ann": {"a": 1}, "bob": {"a": 2}},
                 "engagement": {"d1": [{"kind": "like", "groups": [discover.DISCOVER], "n": "3"},
                                       {"kind": "like", "groups": ["private"], "n": "9"}]}}
        good = {"FROM profile": {"rows": [{"author_key": "ann", "body": {"a": 1}}, {"author_key": "bob", "body": {"a": 2}}]},
                "by_target_totals": {"rows": [{"ref_value": "d1", "type": "like", "n": 3}]}, "contentViews": {}}
        rack.check_feed("r", rows, replay("feed", good), facts)
        for change in (lambda a, r: a["by_target_totals"]["rows"][0].update(n=2), lambda a, r: a["FROM profile"]["rows"].pop(),
                       lambda a, r: r.reverse(), lambda a, r: r[0].update(body={}), lambda a, r: r[0].update(group_id="private")):
            answers, changed = copy.deepcopy(good), copy.deepcopy(rows)
            change(answers, changed)
            with self.assertRaises(ValueError):
                rack.check_feed("r", changed, replay("feed", answers), facts)

    def test_zero_likes_on_a_popular_post_is_a_failure(self):
        rows = [{**ROWS[0], "created_at": "1970-01-01T00:00:01Z"}]
        want = {"posts": {"d1": {"author_key": "ann", "ms": "1000", "score": 0.5, "likes": 5000, "comments": 0}}, "ranked": [0.5]}
        answers = {"by_target_totals": {"rows": [{"ref_value": "d1", "type": "like", "n": 5000}]}}
        rack.check_board(rows, replay("discover", answers), want)
        with self.assertRaisesRegex(ValueError, "wrong counts"):
            rack.check_board(rows, replay("discover", {}), want)

    def test_views_must_stay_in_the_observed_range(self):
        answers = [("/v3/contentViews", {}, {"d1": {"impressions": 5, "reach": 2}})]
        low, high = {"d1": {"impressions": "5", "reach": "2"}}, {"d1": {"impressions": "6", "reach": "2"}}
        rack.check_views(answers, low, high)
        with self.assertRaises(ValueError):
            rack.check_views(answers, high, high)


if __name__ == "__main__":
    unittest.main()
