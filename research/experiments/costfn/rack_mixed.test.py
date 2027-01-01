"""Offline controls for the mixed-load runner; no Docker, engine or network."""
import unittest

import rack_mixed as rack


class MixedTests(unittest.TestCase):
    def test_every_kind_arrives_at_its_own_rate(self):
        schedule = rack.plan({"feed": 2, "discover": 0.5, "like": 4, "post": 0}, 10)
        self.assertEqual(schedule, sorted(schedule))
        counts = {kind: sum(k == kind for _, k in schedule) for kind in ("feed", "discover", "like", "post")}
        self.assertEqual(counts, {"feed": 20, "discover": 5, "like": 40, "post": 0})
        self.assertLess(schedule[-1][0], 10)

    def test_a_board_is_checked_without_this_runs_own_posts(self):
        rows = [{"doc_id": d} for d in ("new", "a", "b")]
        kept, want = rack.without_new(rows, {"posts": {}, "ranked": [3, 2, 1]}, {"new": "token"})
        self.assertEqual([row["doc_id"] for row in kept], ["a", "b"])
        self.assertEqual(want["ranked"], [3, 2])

    def test_late_and_wrong_answers_are_not_counted_as_done(self):
        good = {"kind": "feed", "ok": True, "failure": None, "done_s": 1, "ms": 100}
        out = rack.summarize([good, {**good, "done_s": 61}, {**good, "done_s": 70},
                              {**good, "ok": False, "failure": "http_500"}], 60)["feed"]
        self.assertEqual((out["offered"], out["correct"], out["correct_in_window"], out["unfinished_at_drain_check"]), (4, 3, 1, 1))
        self.assertEqual(out["failures"], {"http_500": 1})


if __name__ == "__main__":
    unittest.main()
