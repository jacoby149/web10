#!/usr/bin/env python3
"""Reclassify TorahAnytime demo posts (Part 1) and backdate timestamps/hashtags (Part 3).

Why ClickHouse directly instead of PATCH/POST /v3/update?
  api/app/v3/services/clickhouse.py:update_document() always preserves the
  original `created_at` column. Updating `created_at` on existing demo posts
  must insert a new document version (higher `updated_at`) directly into the
  demo node's ClickHouse `documents` table.

Safety guarantees:
  - Dry-run by default: pass --apply to write.
  - Scope lock: refuses non-demo author keys unless targeting the demo account
    or group slugs new-group / new-group-2 .. new-group-10.
  - Export-first: writes a reversible JSON backup before any write (required).
  - Supports --restore <export.json> to revert every modified document.
  - Preserves all unrelated fields in `body` and skips/reports missing rows.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
DEFAULT_SCHEDULE_PATH = HERE / "lecture-schedule.json"
DEFAULT_DEMO_SLUGS = frozenset({"new-group", *(f"new-group-{n}" for n in range(2, 11))})
ISO_MS_FMT = "%Y-%m-%dT%H:%M:%S.%f"


def normalize_title(value: str) -> str:
    """Normalize titles for tolerant exact matching across line wraps / punctuation."""
    cleaned = value.replace("\\", " ").replace("—", " ").replace("–", " ").replace("--", " ")
    cleaned = re.sub(r"\s+", " ", cleaned).strip().lower()
    return cleaned


def _loose_title(value: str) -> str:
    """Stricter normalization for fallback matching (parshat/parashat, leading 'the ', punctuation)."""
    cleaned = normalize_title(value)
    cleaned = cleaned.replace("parashat", "parshat")
    cleaned = re.sub(r"[^\w\s]", " ", cleaned)
    cleaned = re.sub(r"\bthe\b", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def parse_utc(value: str) -> dt.datetime:
    """Parse an ISO-8601 UTC timestamp string into an aware UTC datetime."""
    text = value.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    parsed = dt.datetime.fromisoformat(text)
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=dt.timezone.utc)
    return parsed.astimezone(dt.timezone.utc)


def format_ch_utc(value: dt.datetime) -> str:
    """Format an aware UTC datetime for ClickHouse DateTime64(3)."""
    utc = value.astimezone(dt.timezone.utc)
    return utc.strftime("%Y-%m-%d %H:%M:%S.") + f"{utc.microsecond // 1000:03d}"


def format_iso_utc(value: dt.datetime) -> str:
    utc = value.astimezone(dt.timezone.utc)
    return utc.strftime("%Y-%m-%dT%H:%M:%S.") + f"{utc.microsecond // 1000:03d}Z"


def is_demo_author(author_key: str, demo_username: str = "demo") -> bool:
    """True when author_key is the demo account or one of the ten rabbi groups."""
    if author_key == demo_username or author_key.endswith(f"/users/{demo_username}"):
        return True
    if "/groups/" in author_key:
        slug = author_key.rsplit("/", 1)[-1]
        return slug in DEFAULT_DEMO_SLUGS
    return False


@dataclass(frozen=True)
class PostSnapshot:
    doc_id: str
    author_key: str
    collection_name: str
    body: dict[str, Any]
    ref_value: str
    tags: list[str]
    created_at: str
    updated_at: str
    posted_by: str
    ad_mode: str
    ad_target: str
    author_label: str = ""
    media_kind: str = "text"  # "audio" | "video" | "text"


@dataclass(frozen=True)
class PlannedChange:
    snapshot: PostSnapshot
    new_created_at: dt.datetime
    new_body: dict[str, Any]
    new_tags: list[str]
    reason: str


def load_schedule(path: Path = DEFAULT_SCHEDULE_PATH) -> list[dict[str, Any]]:
    rows = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(rows, list):
        raise ValueError("lecture schedule must be a JSON array")
    return rows


def _group_shiur_dates(schedule: list[dict[str, Any]]) -> dict[str, list[dt.datetime]]:
    """Return ordered shiur dates per rabbi author (used for each group's 2 text posts)."""
    by_author: dict[str, list[dt.datetime]] = defaultdict(list)
    for row in schedule:
        if row["kind"] == "shiur" and row["author"] != "demo":
            if len(by_author[row["author"]]) < 2:
                by_author[row["author"]].append(parse_utc(row["date_utc"]))
    return by_author


def plan_updates(
    posts: list[PostSnapshot],
    schedule: list[dict[str, Any]],
    *,
    now: dt.datetime | None = None,
    demo_username: str = "demo",
) -> tuple[list[PlannedChange], list[dict[str, Any]], list[str]]:
    """Compute exact Part 1 + Part 3 updates without mutating anything.

    Returns:
      (changes, skipped_rows, warnings)
    """
    current_time = (now or dt.datetime.now(dt.timezone.utc)).astimezone(dt.timezone.utc)
    eligible = [p for p in posts if is_demo_author(p.author_key, demo_username)]
    skipped_rows: list[dict[str, Any]] = []
    warnings: list[str] = []

    by_title: dict[str, list[PostSnapshot]] = defaultdict(list)
    by_loose: dict[str, list[PostSnapshot]] = defaultdict(list)
    for post in eligible:
        title = str(post.body.get("title") or "")
        if title:
            by_title[normalize_title(title)].append(post)
            by_loose[_loose_title(title)].append(post)

    # Index text posts per author for Rule 4 (2 text posts per rabbi group).
    text_by_author: dict[str, list[PostSnapshot]] = defaultdict(list)
    for post in eligible:
        if post.media_kind == "text":
            text_by_author[post.author_label or post.author_key].append(post)
    for author_posts in text_by_author.values():
        author_posts.sort(key=lambda p: (parse_utc(p.created_at), p.doc_id))

    changes: list[PlannedChange] = []
    matched_doc_ids: set[str] = set()
    shiur_dates = _group_shiur_dates(schedule)

    for row in schedule:
        norm = normalize_title(row["title"])
        loose = _loose_title(row["title"])
        seen_cands: dict[str, PostSnapshot] = {}
        for p in (*(by_title.get(norm) or ()), *(by_loose.get(loose) or ())):
            if p.doc_id not in matched_doc_ids:
                seen_cands[p.doc_id] = p
        if len(loose) >= 12:
            # Also collect paired audio/video twins with subtitles or shortened live titles
            # (e.g. "Shovavim Class One — Listen At Your Own Risk: ..." or "On the Table — Ep #2: ...").
            for p in eligible:
                if p.doc_id in matched_doc_ids or p.doc_id in seen_cands or p.media_kind == "text":
                    continue
                if p.author_label != row["author"] and row["author"] != "demo":
                    continue
                p_loose = _loose_title(str(p.body.get("title") or ""))
                if p_loose.startswith(loose) or (len(p_loose) >= 12 and loose.startswith(p_loose)):
                    seen_cands[p.doc_id] = p
        candidates = list(seen_cands.values())
        if not candidates:
            skipped_rows.append(row)
            continue

        base_dt = parse_utc(row["date_utc"])
        if base_dt > current_time:
            raise ValueError(f"refusing future timestamp {row['date_utc']} for lecture {row['lecture_id']}")

        preserve_kind = row["kind"] == "music"
        content_kind = None if preserve_kind else ("general" if row["kind"] == "general" else "shiur")
        base_hashtags = [h.lstrip("#").lower() for h in row.get("hashtags", []) if h]
        has_audio = any(c.media_kind == "audio" for c in candidates)
        has_video = any(c.media_kind == "video" for c in candidates)

        for post in candidates:
            if post.doc_id in matched_doc_ids:
                continue
            matched_doc_ids.add(post.doc_id)
            if has_audio and has_video and post.media_kind == "video":
                new_dt = base_dt + dt.timedelta(hours=2)
                reason = f"lecture {row['lecture_id']} video (+2h after audio)"
            else:
                new_dt = base_dt
                reason = f"lecture {row['lecture_id']} ({post.media_kind})"

            if new_dt > current_time:
                raise ValueError(f"computed future timestamp {format_iso_utc(new_dt)} for doc {post.doc_id}")

            new_body = dict(post.body)
            if preserve_kind:
                # Preserve composer-assigned kind and tags (music posts already carry content_kind="music" and "music" tag).
                new_tags = list(post.tags)
                reason = f"{reason}, kind preserved"
            else:
                # Machine tags: replace legacy `music` on reclassified shiurim with `shiur`; keep non-kind tags (e.g. `short`).
                new_tags = [t for t in post.tags if t not in {"music", "shiur"}]
                if content_kind == "shiur" and "shiur" not in new_tags:
                    new_tags.append("shiur")
                new_body["content_kind"] = content_kind
                new_body["tags"] = list(new_tags)
            # Keep body.hashtags equal to the row's hashtags (no kind tag mixed into prose hashtags unless separate).
            new_body["hashtags"] = list(base_hashtags)

            changes.append(
                PlannedChange(
                    snapshot=post,
                    new_created_at=new_dt,
                    new_body=new_body,
                    new_tags=new_tags,
                    reason=reason,
                )
            )

    # Rule 4: each rabbi group's two text posts take shiur 1 +4h and shiur 2 +4h.
    for author_label, dates in shiur_dates.items():
        group_texts = text_by_author.get(author_label, [])
        for idx, post in enumerate(group_texts[:2]):
            if idx >= len(dates):
                warnings.append(f"{author_label}: missing shiur {idx + 1} date for text post {post.doc_id}")
                continue
            new_dt = dates[idx] + dt.timedelta(hours=4)
            if new_dt > current_time:
                raise ValueError(f"computed future timestamp {format_iso_utc(new_dt)} for text post {post.doc_id}")
            matched_doc_ids.add(post.doc_id)
            changes.append(
                PlannedChange(
                    snapshot=post,
                    new_created_at=new_dt,
                    new_body=dict(post.body),
                    new_tags=list(post.tags),
                    reason=f"{author_label} text post {idx + 1} (shiur {idx + 1} +4h)",
                )
            )

    return changes, skipped_rows, warnings


def build_comment_adjustments(
    comments: list[PostSnapshot],
    post_new_times: dict[str, dt.datetime],
    *,
    now: dt.datetime | None = None,
) -> list[PlannedChange]:
    """Ensure any existing comment keeps a timestamp strictly after the post it comments on."""
    current_time = (now or dt.datetime.now(dt.timezone.utc)).astimezone(dt.timezone.utc)
    adjustments: list[PlannedChange] = []
    for comment in comments:
        target_post_dt = post_new_times.get(comment.ref_value)
        if not target_post_dt:
            continue
        comment_dt = parse_utc(comment.created_at)
        if comment_dt <= target_post_dt:
            bumped = min(target_post_dt + dt.timedelta(minutes=5), current_time)
            adjustments.append(
                PlannedChange(
                    snapshot=comment,
                    new_created_at=bumped,
                    new_body=dict(comment.body),
                    new_tags=list(comment.tags),
                    reason=f"comment kept after post {comment.ref_value}",
                )
            )
    return adjustments


def export_snapshots(path: Path, snapshots: list[PostSnapshot], *, mode: str) -> None:
    """Write a reversible JSON export before modifying any document."""
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "exported_at": format_iso_utc(dt.datetime.now(dt.timezone.utc)),
        "mode": mode,
        "count": len(snapshots),
        "documents": [
            {
                "doc_id": s.doc_id,
                "author_key": s.author_key,
                "collection_name": s.collection_name,
                "title": s.body.get("title"),
                "created_at": s.created_at,
                "updated_at": s.updated_at,
                "tags": s.tags,
                "ref_value": s.ref_value,
                "posted_by": s.posted_by,
                "ad_mode": s.ad_mode,
                "ad_target": s.ad_target,
                "body": s.body,
            }
            for s in snapshots
        ],
    }
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def _ch_query(url: str, user: str, password: str, database: str, sql: str) -> str:
    params = urllib.parse.urlencode({"user": user, "password": password, "database": database})
    endpoint = f"{url.rstrip('/')}/?{params}"
    req = urllib.request.Request(endpoint, data=sql.encode("utf-8"), method="POST")
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return resp.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"ClickHouse HTTP {exc.code}: {body}") from exc


def _ch_fetch_rows(url: str, user: str, password: str, database: str, sql: str) -> list[dict[str, Any]]:
    raw = _ch_query(url, user, password, database, f"{sql}\nFORMAT JSONEachRow")
    return [json.loads(line) for line in raw.splitlines() if line.strip()]


def _sql_str(value: str) -> str:
    escaped = value.replace("\\", "\\\\").replace("'", "\\'")
    return f"'{escaped}'"


def _sql_tags(tags: list[str]) -> str:
    return "[" + ", ".join(_sql_str(t) for t in tags) + "]"


def _classify_media_kind(doc: dict[str, Any], media_mimes: dict[str, str]) -> str:
    refs = doc.get("body", {}).get("media_refs") or []
    mimes = []
    for ref in refs:
        if isinstance(ref, str) and ref in media_mimes:
            mimes.append(media_mimes[ref])
        elif isinstance(ref, dict) and ref.get("mime_type"):
            mimes.append(str(ref["mime_type"]))
    if any(m.startswith("audio/") for m in mimes):
        return "audio"
    if any(m.startswith("video/") for m in mimes):
        return "video"
    return "text"


def fetch_demo_state(
    ch_url: str,
    ch_user: str,
    ch_password: str,
    demo_username: str,
    ch_database: str = "web10",
) -> tuple[list[PostSnapshot], list[PostSnapshot]]:
    """Fetch current latest non-deleted demo posts and comments plus media MIME types."""
    group_rows = _ch_fetch_rows(
        ch_url,
        ch_user,
        ch_password,
        ch_database,
        """
        SELECT dg.group_id AS group_id, d.body AS body
        FROM (
          SELECT doc_id, author_key, body, updated_at, deleted,
                 row_number() OVER (PARTITION BY doc_id, author_key ORDER BY updated_at DESC) AS rn
          FROM documents
          WHERE collection_name = 'web10-social-group-identity'
        ) d
        JOIN (
          SELECT doc_id, group_id, deleted,
                 row_number() OVER (PARTITION BY doc_id, group_id ORDER BY updated_at DESC) AS rn
          FROM doc_groups
        ) dg ON dg.doc_id = d.doc_id AND dg.rn = 1 AND dg.deleted = 0
        WHERE d.rn = 1 AND d.deleted = 0
        ORDER BY d.updated_at ASC
        """,
    )
    author_names: dict[str, str] = {}
    for row in group_rows:
        body = json.loads(row["body"]) if isinstance(row["body"], str) else row["body"]
        if isinstance(body, dict) and body.get("name"):
            author_names[row["group_id"]] = str(body["name"])

    media_rows = _ch_fetch_rows(
        ch_url,
        ch_user,
        ch_password,
        ch_database,
        """
        SELECT doc_id, body
        FROM (
          SELECT doc_id, body, deleted,
                 row_number() OVER (PARTITION BY doc_id, author_key ORDER BY updated_at DESC) AS rn
          FROM documents
          WHERE collection_name IN ('media_metadata', 'media', 'public_media')
        )
        WHERE rn = 1 AND deleted = 0
        """,
    )
    media_mimes: dict[str, str] = {}
    for row in media_rows:
        body = json.loads(row["body"]) if isinstance(row["body"], str) else row["body"]
        if isinstance(body, dict) and body.get("mime_type"):
            media_mimes[row["doc_id"]] = str(body["mime_type"])

    doc_rows = _ch_fetch_rows(
        ch_url,
        ch_user,
        ch_password,
        ch_database,
        """
        SELECT doc_id, author_key, collection_name, body, ref_value, tags,
               created_at, updated_at, posted_by, ad_mode, ad_target
        FROM (
          SELECT doc_id, author_key, collection_name, body, ref_value, tags,
                 created_at, updated_at, posted_by, ad_mode, ad_target, deleted,
                 row_number() OVER (PARTITION BY doc_id, author_key ORDER BY updated_at DESC) AS rn
          FROM documents
          WHERE collection_name IN ('posts', 'comments')
        )
        WHERE rn = 1 AND deleted = 0
        """,
    )

    posts: list[PostSnapshot] = []
    comments: list[PostSnapshot] = []
    for row in doc_rows:
        body = json.loads(row["body"]) if isinstance(row["body"], str) else row["body"]
        if not isinstance(body, dict):
            continue
        snap = PostSnapshot(
            doc_id=str(row["doc_id"]),
            author_key=str(row["author_key"]),
            collection_name=str(row["collection_name"]),
            body=body,
            ref_value=str(row.get("ref_value") or ""),
            tags=list(row.get("tags") or []),
            created_at=str(row["created_at"]),
            updated_at=str(row["updated_at"]),
            posted_by=str(row.get("posted_by") or ""),
            ad_mode=str(row.get("ad_mode") or ""),
            ad_target=str(row.get("ad_target") or ""),
            author_label=author_names.get(str(row["author_key"]), demo_username if is_demo_author(str(row["author_key"]), demo_username) and "/groups/" not in str(row["author_key"]) else str(row["author_key"])),
            media_kind=_classify_media_kind({"body": body}, media_mimes),
        )
        if snap.collection_name == "posts":
            posts.append(snap)
        else:
            comments.append(snap)
    return posts, comments


def apply_changes(ch_url: str, ch_user: str, ch_password: str, ch_database: str, changes: list[PlannedChange]) -> None:
    """Insert newer ReplacingMergeTree versions carrying the updated fields and created_at."""
    now = dt.datetime.now(dt.timezone.utc)
    for idx, change in enumerate(changes):
        s = change.snapshot
        bump_updated = max(now, parse_utc(s.updated_at) + dt.timedelta(milliseconds=100)) + dt.timedelta(milliseconds=idx)
        body_json = json.dumps(change.new_body, ensure_ascii=False)
        sql = (
            "INSERT INTO documents "
            "(doc_id, author_key, collection_name, body, ref_value, tags, created_at, updated_at, deleted, posted_by, ad_mode, ad_target) "
            f"VALUES ({_sql_str(s.doc_id)}, {_sql_str(s.author_key)}, {_sql_str(s.collection_name)}, "
            f"{_sql_str(body_json)}, {_sql_str(s.ref_value)}, {_sql_tags(change.new_tags)}, "
            f"{_sql_str(format_ch_utc(change.new_created_at))}, {_sql_str(format_ch_utc(bump_updated))}, "
            f"0, {_sql_str(s.posted_by)}, {_sql_str(s.ad_mode)}, {_sql_str(s.ad_target)})"
        )
        _ch_query(ch_url, ch_user, ch_password, ch_database, sql)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ch-url", default=os.environ.get("CLICKHOUSE_URL", "http://127.0.0.1:8123"))
    parser.add_argument("--ch-user", default=os.environ.get("CLICKHOUSE_USER", "web10"))
    parser.add_argument("--ch-password", default=os.environ.get("CLICKHOUSE_PASSWORD", ""))
    parser.add_argument("--ch-database", default=os.environ.get("CLICKHOUSE_DATABASE", "web10"))
    parser.add_argument("--demo-username", default="demo")
    parser.add_argument("--schedule", type=Path, default=DEFAULT_SCHEDULE_PATH)
    parser.add_argument("--export-file", type=Path, help="Where to save reversible pre-change export JSON")
    parser.add_argument("--restore", type=Path, help="Restore documents from a previous export JSON")
    parser.add_argument("--apply", action="store_true", help="Write changes (default is dry-run)")
    args = parser.parse_args(argv)

    if args.restore:
        data = json.loads(args.restore.read_text(encoding="utf-8"))
        restores = [
            PlannedChange(
                snapshot=PostSnapshot(
                    doc_id=d["doc_id"],
                    author_key=d["author_key"],
                    collection_name=d["collection_name"],
                    body=d["body"],
                    ref_value=d["ref_value"],
                    tags=list(d["tags"]),
                    created_at=d["created_at"],
                    updated_at=d["updated_at"],
                    posted_by=d["posted_by"],
                    ad_mode=d["ad_mode"],
                    ad_target=d["ad_target"],
                ),
                new_created_at=parse_utc(d["created_at"]),
                new_body=d["body"],
                new_tags=list(d["tags"]),
                reason="restore from export",
            )
            for d in data["documents"]
        ]
        print(f"Restore plan: {len(restores)} documents from {args.restore}")
        if not args.apply:
            print("Dry-run only. Re-run with --apply to restore.")
            return 0
        apply_changes(args.ch_url, args.ch_user, args.ch_password, args.ch_database, restores)
        print(f"Restored {len(restores)} documents.")
        return 0

    schedule = load_schedule(args.schedule)
    posts, comments = fetch_demo_state(args.ch_url, args.ch_user, args.ch_password, args.demo_username, args.ch_database)
    changes, skipped, warnings = plan_updates(posts, schedule, demo_username=args.demo_username)
    post_new_times = {c.snapshot.doc_id: c.new_created_at for c in changes}
    comment_changes = build_comment_adjustments(comments, post_new_times)
    all_changes = [*changes, *comment_changes]

    ts = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    export_path = args.export_file or (HERE.parent / ".private" / f"demo-posts-export-{ts}.json")
    export_snapshots(export_path, [c.snapshot for c in all_changes], mode="apply" if args.apply else "dry-run")

    print(f"Export saved: {export_path}")
    print(f"Posts planned: {len(changes)} | Comments adjusted: {len(comment_changes)} | Rows skipped (not landed): {len(skipped)}")
    for warning in warnings:
        print(f"WARN: {warning}")
    for row in skipped:
        print(f"SKIPPED: lecture {row['lecture_id']} ({row['author']}) — {row['title']}")
    for change in changes[:10]:
        print(
            f"  {change.snapshot.doc_id} [{change.snapshot.media_kind}] "
            f"{change.snapshot.created_at} -> {format_iso_utc(change.new_created_at)} "
            f"kind={change.new_body.get('content_kind')} tags={change.new_tags} "
            f"hashtags={change.new_body.get('hashtags')} ({change.reason})"
        )
    if not args.apply:
        print("Dry-run complete. Re-run with --apply to write changes.")
        return 0
    apply_changes(args.ch_url, args.ch_user, args.ch_password, args.ch_database, all_changes)
    print(f"Applied {len(all_changes)} updates.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
