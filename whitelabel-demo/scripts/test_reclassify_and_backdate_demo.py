"""Offline unit tests for reclassify_and_backdate_demo.py (Part 1 + Part 3 rules)."""

from __future__ import annotations

import datetime as dt
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import reclassify_and_backdate_demo as mod  # noqa: E402


NOW = dt.datetime(2026, 12, 27, 20, 0, 0, tzinfo=dt.timezone.utc)


def make_post(
    doc_id: str,
    author_key: str,
    title: str,
    *,
    media_kind: str = "video",
    tags: list[str] | None = None,
    created_at: str = "2026-12-26T00:00:00.000Z",
    author_label: str = "Rabbi YY Jacobson",
) -> mod.PostSnapshot:
    return mod.PostSnapshot(
        doc_id=doc_id,
        author_key=author_key,
        collection_name="posts",
        body={"title": title, "text": "body text", "extra_keep": "untouched"},
        ref_value="",
        tags=list(tags or []),
        created_at=created_at,
        updated_at=created_at,
        posted_by="demo",
        ad_mode="",
        ad_target="",
        author_label=author_label,
        media_kind=media_kind,
    )


class ReclassifyAndBackdateTests(unittest.TestCase):
    def test_schedule_has_105_valid_past_rows(self) -> None:
        schedule = mod.load_schedule()
        self.assertEqual(len(schedule), 105)
        self.assertEqual(sum(1 for r in schedule if r["kind"] == "general"), 5)
        self.assertEqual(sum(1 for r in schedule if r["kind"] == "shiur"), 70)
        self.assertEqual(sum(1 for r in schedule if r["kind"] == "clip"), 30)
        for row in schedule:
            self.assertLessEqual(mod.parse_utc(row["date_utc"]), NOW)
            for tag in row["hashtags"]:
                self.assertTrue(tag and not tag.startswith("#"))

    def test_audio_and_video_pair_offset_by_two_hours_and_reclassified(self) -> None:
        title = "Parshat Vayechi: The Transformation That Occures When You're Not Afraid to Feel Your Pain -- The Seven Times Yosef Cried"
        posts = [
            make_post("p-audio", "api.torah.web10.app/groups/users/demo/new-group", title, media_kind="audio", tags=["music"]),
            make_post("p-video", "api.torah.web10.app/groups/users/demo/new-group", title, media_kind="video", tags=["short"]),
            make_post("p-text-1", "api.torah.web10.app/groups/users/demo/new-group", "Intro note", media_kind="text", created_at="2026-12-25T01:00:00.000Z"),
        ]
        schedule = mod.load_schedule()
        changes, skipped, warnings = mod.plan_updates(posts, schedule, now=NOW)
        self.assertEqual(warnings, [])
        self.assertEqual(len(skipped), 104)
        by_id = {c.snapshot.doc_id: c for c in changes}
        self.assertEqual(mod.format_iso_utc(by_id["p-audio"].new_created_at), "2025-01-28T11:00:05.000Z")
        self.assertEqual(mod.format_iso_utc(by_id["p-video"].new_created_at), "2025-01-28T13:00:05.000Z")
        self.assertEqual(mod.format_iso_utc(by_id["p-text-1"].new_created_at), "2025-01-28T15:00:05.000Z")
        self.assertEqual(by_id["p-audio"].new_body["content_kind"], "shiur")
        self.assertEqual(by_id["p-audio"].new_body["hashtags"], ["parasha", "vayechi"])
        self.assertEqual(by_id["p-audio"].new_body["extra_keep"], "untouched")
        self.assertEqual(by_id["p-audio"].new_tags, ["shiur"])
        self.assertIn("short", by_id["p-video"].new_tags)
        self.assertIn("shiur", by_id["p-video"].new_tags)

    def test_kids_post_gets_general_kind_and_kids_hashtag(self) -> None:
        posts = [
            make_post("p-kids", "demo", "Saved By the Golden Coin", media_kind="video", tags=["short"], author_label="demo"),
            make_post("p-non-demo", "alice", "Saved By the Golden Coin", media_kind="video", tags=["short"], author_label="alice"),
        ]
        changes, _skipped, _warnings = mod.plan_updates(posts, mod.load_schedule(), now=NOW)
        self.assertEqual([c.snapshot.doc_id for c in changes], ["p-kids"])
        self.assertEqual(changes[0].new_body["content_kind"], "general")
        self.assertEqual(changes[0].new_body["hashtags"], ["kids"])
        self.assertEqual(changes[0].new_tags, ["short"])

    def test_export_round_trip_and_comment_adjustment(self) -> None:
        post = make_post("p-1", "api.torah.web10.app/groups/new-group-2", "Elevate Your Relationships: Unveiling The Secrets of Pesach")
        comment = mod.PostSnapshot(
            doc_id="c-1",
            author_key="demo",
            collection_name="comments",
            body={"text": "Great shiur"},
            ref_value="p-1",
            tags=[],
            created_at="2020-01-01T00:00:00.000Z",
            updated_at="2020-01-01T00:00:00.000Z",
            posted_by="demo",
            ad_mode="",
            ad_target="",
        )
        new_time = dt.datetime(2024, 4, 1, 23, 45, 9, tzinfo=dt.timezone.utc)
        adj = mod.build_comment_adjustments([comment], {"p-1": new_time}, now=NOW)
        self.assertEqual(len(adj), 1)
        self.assertGreater(adj[0].new_created_at, new_time)

        with tempfile.TemporaryDirectory() as tmp:
            export_path = Path(tmp) / "export.json"
            mod.export_snapshots(export_path, [post, comment], mode="dry-run")
            loaded = json.loads(export_path.read_text(encoding="utf-8"))
            self.assertEqual(loaded["count"], 2)
            self.assertEqual(loaded["documents"][0]["created_at"], post.created_at)


if __name__ == "__main__":
    unittest.main()
