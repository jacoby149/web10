# White-label demo ops log

Append dated execution entries here. Record revision, exact owned scope,
action, sanitized result, rollback receipt location and remaining gates.
Never include secrets, private addresses, signed URLs or credential screenshots.
Failed/inconclusive checks stay in the record. Host-specific authoritative
ops logs must also be updated when required.

## 01.01.2027 — 6.110.1 on VM 103

- **Change:** `api`, `ui`, `social`, `mcp` and `rtc` now run `5d1dd0c1a`, the same commit as production. The database, media storage and password gate were not recreated; the front proxy was restarted.
- **Local edits dropped:** the three uncommitted social files. `main` already has the 2,000 read limit and signed-out counts, or a newer version of them.
- **Setting:** `stack.env` now has `CLICKHOUSE_PASSWORD`, copied from `DEMO_DB_PASSWORD`.
- **Data:** row counts are unchanged: 1,529 documents, 1,401 group links, 280 memberships, 6,350 view events, 45 users.
- **Checked:** Video, Feed, Shiurim, Shorts, Music and Speakers all show content at desktop and 375px, signed out, over an SSH tunnel that skips the gate. The gate still answers `302`/`401`. Not checked: signing in, or playing media.
- **Fast lists:** the node's four are ready. Social's six start when `demo` or `jacoby149` opens Social; until then pages use the slower path.
- **Direct database edits:** rows written with old timestamps can now be missed by the lists. Keep this in mind before running another backdating script.
- **Rollback:** images tagged `pre-6.110.1`; `stack.env.bak-pre-6.110.1`; `backups/source-pre-6.110.1.{sha,patch}`; database backup `nightly-20270101T174046Z.zip`.

## 29.12.2026 — siyum date/hashtag, full Shorts/Music/text vibrancy, `demo` profile, and 2,000 engagement read cap on VM 103

- **Drive/Ink (Item 6):** dropped from the demo by operator direction.
- **Siyum (`98656`, `01a2c0bb-1b59-7eb7-9170-b97c8260faf0`):** re-dated from upload timestamp `2026-12-29 07:36:57Z` to its real TorahAnytime date `2020-01-02 17:36:04Z` and set `body.hashtags=["dafyomi"]` (matching `lecture-schedule.json`); HLS transcode finished (`status: done`).
- **Engagement seeded (`+134` reactions, `+39` comments):**
  - All 22 portrait shorts went from `0` likes / `0` comments to `3–6` likes (avg `4.50`) and `1–2` topic-specific comments (avg `1.23`).
  - Siyum (`98656`): `9` likes and `3` comments.
  - All 8 rabbi text posts that had `0` reactions received `2–4` likes, plus comments on the top 3 (`joey-haber` Dec 23, `daniel-glatstein` Dec 15, `ephraim-shapiro` May 27).
  - Music Anytime: `6` more tracks received comments (`7/10` now commented).
  - Recent 2026 Video/Shiurim: `5` additional comments added.
  - Added the missing `demo` profile document (`TorahAnytime`).
- **Final verified totals (live ClickHouse):** `190` posts (`103` Video, `22` Shorts, `23` Audio, `10` Music, `32` Text), `130` comments, `587` reactions, `27` profiles; **`0` posts with `0` reactions across every surface**; `0` duplicate comment texts, `0` comments/reactions dated `<=` their post, `0` NY Shabbos comments, `0` future timestamps.
- **Social rebuild:** bumped Discover & Watch reaction/comment reads from `limit: 500` to `limit: 2000` (`DiscoverScreen.tsx`, `WatchScreen.tsx`) so all `587` reactions render without truncation; rebuilt/recreated `web10-torah-demo-social-1` (`index-Dng2Xb81.js`) and restarted `web10-torah-demo-front`. External gate unchanged (`torah/` `302`, `api/theme` `401`, `api/mcp` `405`).
- **Shorts speaker attribution:** created `15` real rabbi person accounts (`eli-stefansky`, `mordechai-lebhar`, `yoni-ash`, `sholom-ahron-ehrenfeld`, `eitiel-goldwicht`, `heshy-weisz`, `sinai-yakobian`, `baruch-bodenheim`, `avrohom-zeidman`, `sruly-shain`, `bentzion-shafier`, `don-jarashow`, `shlomo-horwitz`, `aryeh-kerzner`, `aharon-pessin`) matching the real TorahAnytime lecture pages, with public `followers` groups, `3–5` fan followers each, MinIO-copied speaker avatars (`15/15` `prepare.face` `avatar_url` verified), and transferred all `20` `demo`-authored shorts (`author_key` → rabbi, `posted_by='demo'`, old `demo` row tombstoned). Now **`22/22` portrait shorts** are attributed to real rabbi accounts (`0` left on `demo`). Total active accounts: `43`. Rollback: `/opt/torah-anytime/backups/pre-short-speakers-20261229.json` (`0600`).
- **Views / engagement timelines (`content_events`):** appended `4,856` realistic `delivery` + `viewport` events (total `6,195`; prior `1,339` preserved intact) across matching surfaces (`shorts`, `video`, `watch`, `discover`, `feed`, `profile`). Every post now satisfies `views > reach >= likes` (`0` violations): Video avg `27.1` views / `10.8` reach, Shorts avg `34.5` / `13.4`, Audio avg `20.6` / `9.7`, Music avg `21.8` / `10.1`, Text avg `16.1` / `8.4`, Siyum `68` views / `22` reach / `9` likes / `3` comments. **`341/341` (100%)** of 2026 likes/comments have a `delivery` view by that reader strictly before the action; `0` NY Shabbos events, `0` future timestamps, `0` rows before `post.created_at`. All seeded `seen_at` values stay inside `content_events`'s 1-year ClickHouse TTL (`>= 2026-01-02`; pre-2026 archive posts reflect 2026 re-watches). Backup metadata: `/opt/torah-anytime/backups/pre-content-events-20261229.json` (`0600`).
- **Signed-out engagement:** removed the `if (!token)` early returns around public `contentViews`, `reactions`, `comments`, and `repost_of` counts in `DiscoverScreen.tsx` and `ShortsScreen.tsx` (keeping only reader-specific state gated on `token`). Rebuilt and redeployed `web10-torah-demo-social-1` + restarted `web10-torah-demo-front`.
- **Rollback:** data from `/opt/torah-anytime/backups/pre-vibrancy-20261229.json` (`0600`); social image `web10-torah-demo-social:pre-vibrancy-limit`.

## 28.12.2026 — real dates and category hashtags for the 22 shorts on VM 103

- Matched each short by the lecture id in its stored filename, plus title and author. Every date and category in the request agreed with TorahAnytime's own lecture record. Only `created_at` and `body.hashtags` changed.
- **Hashtags already in use:** 102 `#jewishunderstanding`, 23 `#parasha`, 104 `#mussar`, 18 `#dafyomi`, 8 `#holidays`, 253 `#responsetotragicevents`.
- **New hashtags:** 99 Dating and Marriage `#datingandmarriage`, 106 Middot `#middot`, 130 Pirkei Avot `#pirkeiavot`, 280 Short Clips `#shortclips`.
- **Checked as `demo`:** Shorts opens with `499472` and `499540` (both 16.12.2026). "Torah Will Change You" is dated 12.07.2026 02:05 UTC, which shows as July 11 in New York, and appears under `#mussar`.
- **Rollback:** previous values in `/opt/torah-anytime/backups/pre-shorts-dates-20261228.json`.

## 28.12.2026 — artist photo, 4-hour video limit and public follower lists on VM 103

- **Music posts:** stored TorahAnytime's 800×800 Music Anytime photo in the demo's own media and added it as the second attachment on the 10 music posts. Nothing else on those posts changed. All 10 rows on Music, the post page for "Vayechi: One Heart" and the player show it.
- **Video limit:** 4 hours, live in the social app. It is one constant for every node, not a demo setting. The siyum upload (lecture `98656`) is still to be posted. The transcoder allows at most six hours of work per rendition, so that file must encode at about two-thirds of real time or faster.
- **Follower lists:** the app now makes them public for new accounts; the 27 existing ones were set in the data.
- **Surfaces after the run:** Video 102, Shorts 22 (all portrait, all tagged `#short`), Shiurim 142, Music 10. Shorts and Shiurim grew by the 22 shorts posted that evening.
- **Named check:** Haber's "Parashat Chayei Sarah: Acceptance" exists (12.11.2025) and carries Rachel Friedman's comment, now dated 13.11.2025.
- **Rollback:** app image `pre-identity-grant`; music posts by removing the second media reference.

## 28.12.2026 — operator identity grant live on VM 103

**The standing model (older entries describe the group structure, now gone):**

- The ten rabbis are person accounts: `yy-jacobson`, `paysach-krohn`, `zecharia-wallerstein`, `joey-haber`, `daniel-glatstein`, `david-ashear`, `dovid-goldwasser`, `ephraim-shapiro`, `meir-simcha-sperling`, `duvi-bensoussan`. Each authors his own posts. The rabbi groups are removed and are not recreated.
- `demo` is the node's operator account. The fan accounts are ordinary accounts.
- New rabbi content is authored by the rabbi's account. The operator reaches it from `demo` through the identity switcher, not a separate sign-in and not a group.

**Change:** deployed `api` and `social` from `c75889c42`, then gave `demo` the grant for `posts`, `comments`, `reactions` and following. No other account holds it. Database backup `pre-identity-grant-20261228.zip`; images tagged `pre-identity-grant`.

**Checked in a browser over an SSH tunnel, with signed session tokens rather than the gate and passwords:**

- `demo` sees 27 accounts in the admin list, including `yy-jacobson` and `moshe-b`.
- As `yy-jacobson`: a post showed as Rabbi YY Jacobson with `posted_by` `demo`. Edited, then deleted.
- As `moshe-b`: a like was recorded under `moshe-b` with `posted_by` `demo`; a follow of Haber was recorded for `moshe-b` only. Both undone.
- Signed in as `moshe-b`: no admin list and no create action.
- Grant removed: the admin list disappeared. Restored: it came back.
- Created a test account with a photo. It appeared in the directory and admin list, posted with `posted_by` `demo`, and signed in with its real password. Post and account deleted.
- Counts before and after: 189 posts, 91 comments, 453 reactions, 28 accounts. The 22 posts above the last entry's 167 are shorts posted separately that evening.

**Profile and playback checks:** profile pages, speaker cards and "View more people" all worked. Follower counts were missing because all 27 followers groups had hidden member lists; set to public. Video, shiur audio, music and a portrait short all played, so the earlier playback failure was that session, not the author transfer.

## 28.12.2026 — seeded interaction, re-dated fan posts and portrait-only Shorts on VM 103

Follows the rabbi conversion and fan-layer run (PR #1888). All fan accounts, comments and reactions on this node are seeded demo content, not real users.

- **Before:** 27 comments on 26 posts; 84 reactions on 61 posts; the 12 fan posts all dated 28.12 23:45 – 29.12 00:29 UTC.
- **Data (149 documents re-versioned, 433 inserted):** fan posts spread over 15–28.12, at most two a day, each author's pair at least two days apart. Existing comments kept word for word and re-dated; 64 comments and 369 reactions added. After: 91 comments on 75 posts, 453 reactions on 159 posts. Every item is dated after its post and no later than 28.12 23:59 UTC; comments avoid Shabbos.
- **Reaction counts:** derived from a SHA-256 of the post id. Wallerstein, Jacobson, Sperling and Daily Dose posts get 3–9, other rabbi media 2–3, `demo` media 2–3, fan posts 1–4; twelve Dec 17–28 posts have fixed values so the default Balanced feed interleaves.
- **Stay under 500 reactions:** Discover, Video and Watch count likes from one read capped at 500, so older posts would undercount past that.
- **File audit:** `ffprobe` on all 102 video files found 0 mismatches with stored width, height or duration, and no portrait or square video. The four lectures reported missing from Video (`126375`, `134905`, `286841`, `120824`) had correct data. Removed the stale `short` tag from 26 landscape posts; no other rabbi post field changed.
- **Deploy:** social only, from `86e2115b3`. Front proxy restarted. Gate still `302`/`401`; production `200`.
- **Checked as `demo`** through `/v3/read` and a browser over an SSH tunnel, not through the Authelia login: Video 102, Shorts 0, Shiurim 120, Music 10. First 20 feed items have at most two fan posts in a row under both Balanced and Most recent.
- **Open:** signed-out visitors see `0` for likes and comments on Discover and Video cards, because those counts load only when signed in. `/video?q=` searches only the posts already loaded, so older lectures are missed.
- **Rollback:** data from `/opt/torah-anytime/backups/pre-interaction-20261228.json` (tombstone the inserted ids in `interaction-plan-20261228.json`); app by retagging `web10-torah-demo-social:pre-portrait-shorts-backup` as `latest`, recreating `social` and restarting the front proxy.

## 28.12.2026 — converted the 10 rabbi groups to person accounts and ran the fan layer on VM 103

- Saved reversible pre-change export at `/opt/torah-anytime/backups/pre-rabbi-conversion-20261228.json` (`0600`, 547 KB, all six ClickHouse tables) and post-run fan-layer receipt at `/opt/torah-anytime/backups/fan-layer-receipt-20261228.json` (`0600`). No containers restarted; no production changes; external gate remains sealed (`302` / `401`).
- **Part 1 — 10 rabbi person accounts (`yy-jacobson`, `paysach-krohn`, `zecharia-wallerstein`, `joey-haber`, `daniel-glatstein`, `david-ashear`, `dovid-goldwasser`, `ephraim-shapiro`, `meir-simcha-sperling`, `duvi-bensoussan`):**
  - Created via `get_password_hash` + `ch.create_user` (auto-enrolled in `discover`), with matching `app_contracts` (`https://torah.web10.app`) and `followers` group contracts (owner + `anyone` reader).
  - Copied display name, bio, and avatar verbatim from each group's latest `web10-social-group-identity` doc. Note: `new-group-5` stored `'Rabbi Joey Haber'`, copied verbatim rather than `'R\' Joey Haber'`. Copied each avatar JPEG in MinIO (`web10-media`) into `<rabbi>/<new_uuid>/<filename>` with byte-exact size checks and fresh `<rabbi>`-owned `media_metadata` + `profile` docs so `prepare.face` resolves author-scoped URLs.
  - Transferred all **113** rabbi posts (`author_key` → `<rabbi>`, preserving `doc_id`, `body`, `tags`, `hashtags`, `created_at`, `posted_by='demo'`, `ad_mode`, `ad_target`, and `discover` attachments; attached to `<rabbi>/followers`). Left `demo`'s **42** posts untouched.
  - Verified pre==post counts per rabbi (`9, 11, 22, 15, 10, 8, 9, 8, 12, 9`), total **155**, real `/v3/read` signing on video/short/audio transferred posts, and `prepare.face` **10/10** `avatar_url` resolution before removing the 10 `new-group*` groups and tombstoning all 88 `web10-social-group-identity` docs.
- **Part 2 — follows:** Inserted **64** follow memberships (10 audience accounts × 4 + 6 poster accounts × 4): `yy-jacobson` 8, `paysach-krohn` 7, `joey-haber` 7, `meir-simcha-sperling` 7, `zecharia-wallerstein` 6, `daniel-glatstein` 6, `dovid-goldwasser` 6, `ephraim-shapiro` 6, `duvi-bensoussan` 6, `david-ashear` 5.
- **Part 3 — reactions & audience comments:** Inserted **84** likes (60 across 10 audience accounts, 24 across 6 poster accounts; every account covers `audio`, `video`, `short`, and `text` across followed rabbis in `discover`) and **20** audience comments (6 verbatim + 14 composed, all unique, all on followed rabbis' posts).
- **Part 4 — poster posts & answers:** Published **12** public `general` text posts (2 per poster, current timestamps, in `<poster>/followers` + `discover`) and **7** unique answer comments covering all 6 question posts (no self-answers).
- **Post-run verified totals (real `/v3/query` + `/v3/read`):** **167** posts total (**165** in `discover`, 2 Sperling text posts only in `meir-simcha-sperling/followers`); `discover` surfaces: **Video 46, Shorts 56, Shiurim 120, Music 10, TextOnly 30** (pre-run was `46 / 56 / 120 / 10 / 18`; `+12` general text posts from Part 4). `comments=27`, `reactions=84`. Leftover `new-group*` contracts/posts/group-identity docs: `0 / 0 / 0`.
- **Speakers surface:** `/people` (relabeled `Speakers` via `brand_nav_labels.people`) already defaults to **Profiles** (user accounts), not Groups (`?section=groups`), so no code change was required. It now displays the 10 rabbi person accounts alongside `demo`, `jacoby149`, and the 16 fan accounts (filtering exclusively to rabbis would require a code change).
- **Remaining:** siyum lecture `98656` (awaits video duration cap raise), Shorts vertical-only rule / music thumbnails (separate blocks), and optional authenticated browser walk-through behind the Authelia gate.

## 28.12.2026 — deployed `d935bc5` (`6.83.1`, PR #1842 + #1868) social-only on VM 103

- Backed up prior image tag `web10-torah-demo-social:pre-1868-backup` and git branch `pre-1868-backup` (`0445024`).
- Updated `/opt/torah-anytime/source` (detached HEAD) from `0445024` to `d935bc5` (merged `origin/dev`, bringing PR #1842 full-screen mobile Shorts lens and PR #1868 TopicFilter pill cloud/fades, uniform `9:16` Shorts wall tiles, safe-area insets, and hidden/redirected Podcasts tab under `CONTENT_PROFILE=torah`). Verified `VITE_CONTENT_PROFILE` wiring in compose/Dockerfile and `CONTENT_PROFILE=torah` in `stack.env`.
- Rebuilt and recreated only `web10-torah-demo-social-1` (`api`, `ui`, `clickhouse`, `minio`, `rtc`, `authelia` untouched) and restarted `web10-torah-demo-front` to refresh the nginx upstream IP. Out-of-git `ta-logo.svg` and `ta-logo-dark.svg` remain bind-mounted read-only via `compose.private.yml`.
- Verified live:
  - Internal HTTP: `/`, `/shiurim`, `/shorts`, `/ta-logo.svg`, `/ta-logo-dark.svg` all return `200`.
  - Bundle `index-BdpKXZRW.js`: contains `shiurim-screen`, `Clear topic search`, `safe-area-inset-top`, `max-h-[26rem]`, `aspect-[9/16]`, and `from-black/85`.
  - External gate remains sealed (`torah.web10.app/` `302`, `api.torah.web10.app/theme` `401`); public prod `web10.app/` and `api.web10.app/ready` return `200`.
- Rollback: `docker tag web10-torah-demo-social:pre-1868-backup web10-torah-demo-social:latest`, recreate `social`, and restart `web10-torah-demo-front`.
- Remaining: authenticated browser verification behind the Authelia gate as `demo`, optional `@demo` avatar / cover thumbnails for the 10 Music Anytime tracks, Muse's fan placeholder accounts, and Jacob's decision on the 3-hour duration cap for siyum lecture `98656`.

## 28.12.2026 — second migration run on VM 103 (harvest + 10 music posts)

- Patched `whitelabel-demo/scripts/reclassify_and_backdate_demo.py` so `kind == "music"` rows update only `created_at` and `body.hashtags` and leave `body.content_kind`, `body.tags`, and ClickHouse `tags` untouched (unit-tested in `test_reclassify_and_backdate_demo.py`, 5/5 passing locally and on VM 103).
- Updated `whitelabel-demo/scripts/lecture-schedule.json` from 105 → 115 rows: added the 10 Music Anytime personal posts (`500824`, `499088`, `497367`, `495609`, `493849`, `492150`, `490616`, `488439`, `486786`, `485338`) with `kind: "music"`, real TorahAnytime UTC dates, and `#parasha` + parsha hashtags, and added `"chanukah"` to Glatstein's `"Zos Chanukah - Completing the Crown"` (lecture `341846`). Left Krohn's lecture `291476` untouched (`["mussar"]`).
- Ran dry-run and apply from `/opt/torah-anytime/scripts-run2/` against VM 103 ClickHouse (reversible pre-change export saved at `/opt/torah-anytime/demo-posts-export-20261228.json`, dry-run export at `/opt/torah-anytime/demo-posts-export-dryrun-20261228.json`).
  - Dry run: **155 planned, 0 comments adjusted, 0 warnings, 1 skipped** — lecture `98656` (`"13th Global Agudah Siyum Hashas"`, not landed due to 3-hour duration cap).
  - Apply: **155 updates applied** (all 91 original posts rewritten cleanly, 54 harvest posts backdated/reclassified/hashtagged, 10 music posts backdated/hashtagged with `content_kind="music"` and `tags=["music"]` preserved).
- Verified against VM 103 ClickHouse + internal `POST /v3/query` (discover scope):
  - Totals: **155 posts** (`153` in `discover`, `2` pre-existing untagged text posts in `new-group`); **Video (`duration_seconds >= 600s` or unknown) = 46**, **Shorts (`0 < duration_seconds < 600s`) = 56** (zero missing durations, 30 short clips classified by duration without a `short` tag), **Shiurim (`content_kind='shiur'` / `tags` includes `'shiur'`) = 120**, **Music (`content_kind='music'` / `tags` includes `'music'`) = 10**.
  - Spot checks: Wallerstein `"Parashat Shemot: Bury the Yetzer Hara in the Sand"` = `2021-12-23T17:39:44Z`, `shiur`, `['parasha', 'shemot']`; Haber `"Chanukah: Internal Decay"` = `2026-12-02T22:28:02Z`, `shiur`, `['holidays', 'chanukah']`; demo `"Saved By the Golden Coin"` = `2026-12-23T17:43:48Z`, `general`, `tags=['short']`, `['kids']` (not on Shiurim); demo `"Vayechi: One Heart"` = `2026-12-22T00:21:36Z`, `music`, `tags=['music']`, `['parasha', 'vayechi']` (still on Music).
  - `#chanukah` filter via `/v3/query`: **7 rows** — all 5 Chanukah harvest posts plus Glatstein's `"Zos Chanukah - Completing the Crown"` audio + video pair.
- Limits: verified via ClickHouse and internal token-free `POST /v3/query` on VM 103, not an authenticated browser session behind the Authelia gate as the `demo` account. Siyum (`98656`), fan placeholder accounts, and edge proxy `client_max_body_size` remain outside this run.
- Rollback: run `reclassify_and_backdate_demo.py --restore /opt/torah-anytime/demo-posts-export-20261228.json --apply` on VM 103.

## 27.12.2026 — backported the API security fixes to VM 103

- The demo API still ran the 6.39.3 versions of all seven affected files. Applied the 6.56.1 revocation fix and 6.63.1–6.63.6 to `/opt/torah-anytime/source` (`0d76562` on `torah-deploy-6.60.0`), after the full API suite passed on that exact source.
- Took a database backup, tagged the old image `web10-torah-demo-api:pre-security-6636`, confirmed no setting would change, and recreated only the API container. Running files match the tested hashes; 2 users, 308 documents and the TorahAnytime theme are unchanged; a `javascript:` preview URL returns 400; the public gate still answers 302/401.
- Rollback: retag `pre-security-6636` as `latest` and recreate `api`.
- Added a nightly database backup (14 days, on the VM). The demo still runs its own branch; its Layer 2 branding is in open PR #1810, not `dev`.

## 27.12.2026 — deployed 6.56.0 + 6.60.0 (`VITE_CONTENT_PROFILE=torah`) and ran Part 1 + Part 3 on VM 103

- Backed up `stack.env` (`stack.env.bak-20261227`), `node_config` (`node_config-bak-20261227.json`), git HEAD (`pre-6.60.0-backup` at `f6939d8`), and prior social image (`web10-torah-demo-social:pre-6.60.0-backup`).
- Preserved all seven live Layer 2 whitelabel commits on VM 103 (`/opt/torah-anytime/source` branch `torah-deploy-6.60.0`) by cherry-picking `d512e9720` (`6.56.0` 500 MB audio limit) and `5e0e30678` (`6.60.0` PR #1832) onto `f6939d8` (one conflict in `Layout.tsx` resolved keeping both `activeBottomNavItems` and `displayNavLabel`), plus adding optional `VITE_CONTENT_PROFILE` / `CONTENT_PROFILE` build-arg wiring and setting `CONTENT_PROFILE=torah` in VM 103 `stack.env`.
- Rebuilt and recreated only `web10-torah-demo-social-1`; restored `ta-logo.svg` and `ta-logo-dark.svg` (`0644`). Verified bundle includes `shiurim-screen`, `content_kind`, `Short videos (under 10 minutes)`, dynamic `Max is ... MB.`, and Layer 2 announcement banner; internal `/`, `/shiurim`, `/ta-logo.svg`, `/ta-logo-dark.svg` return `200`; external gate stays sealed (`torah.web10.app` `302`, `api.torah.web10.app/theme` `401`).
- Updated `node_config` `brand_nav_labels` from `{"video":"Shiurim","shorts":"Clips","music":"Audio"}` to `{"people":"Speakers","posts":"Feed","video":"Video","shorts":"Shorts","music":"Music"}` so the sidebar reads `Speakers · Feed · Video · Shorts · Shiurim · Music` without a duplicate `Shiurim` label (`/theme` etag `"8bcc4cfb5bb6c89d"`).
- Ran `whitelabel-demo/scripts/reclassify_and_backdate_demo.py` (fixed `is_demo_author` slug parse, `media_metadata` lookup, `doc_groups` group-name join, `body.tags` update, and twin/em-dash title matching). Saved reversible export at `/opt/torah-anytime/demo-posts-export-20261227.json`. Applied all **91** landed posts (55 new category/kids rows skipped as not yet landed): `Video = 18`, `Shorts = 30`, `Shiurim = 71`, `Music = 0` (`audio=23, video_full=18, shorts=30, text=20`). Spot-checks verified exact dates/offsets/hashtags for Haber `"Don't Compare Me"`, Sperling `"Shovavim Class One"`, and Sperling `"Daily Dose #2,766"`.
- Verified VM 103 nginx `client_max_body_size`: gate front `550m` on `api.` and `minio.`, edge `0` (unlimited). No production VM 102 changes.

## 25.12.2026 — DEMO2 password gate live + DEMO1 theme endpoints deployed on VM 103

- Rebuilt and recreated `api`, `ui`, and `social` on VM 103 from merged
  `dev` (`a12b56fc6f1a`, PR #1808) with `GATE_CREDENTIALS=true` and
  `GATE_MEDIA_ORIGIN=https://minio.torah.web10.app` (no volumes, database, or
  VM 102 prod/dev services touched).
- Backed up prior `stack.env` and `edge/default.conf` on VM 103 before cutover;
  kept the superseded `web10-torah-demo-edge` container stopped for instant
  rollback.
- Provisioned Authelia `v4.39.12` (`web10-torah-demo-authelia`) and gated front
  nginx (`web10-torah-demo-front`) on `web10-torah-demo-proxy` protecting all
  five `*.torah.web10.app` hostnames (plus redirecting `www.torah` and
  `social.torah` aliases to canonical `torah.web10.app`). Fixed two live
  Authelia `v4.39.12` template mismatches (`/gate` alphanumeric subpath instead
  of `/_gate`, and `--password` instead of nonexistent `--stdin`).
- Verified live from the internet:
  - Unauthenticated denials: social `/` + `/feed` + auth UI `302` to `/gate/`,
    `/preview/unfurl` + API `/docs`, `/ready`, `/v3/query`, HLS manifest +
    MinIO `/` + RTC `/` all `401`; wrong password `401`; CORS preflight echoes
    exact allowed `Origin` + `Allow-Credentials: true` and omits disallowed.
  - Authenticated round-trip: login `200`, social `/` + `/feed` + auth `200`,
    API `/ready` + `/theme` + `/theme.css` `200` with exact credentialed CORS
    headers, MinIO `/` passes gate to SigV4 `403`, logout `200`, post-logout
    social `302` and API `401`.
  - Public production `https://web10.app/` and `https://api.web10.app/ready`
    remain `200`.
- Password set per operator instruction (not recorded here); recommend moving
  to a 12+ character password before broader sharing.
- **25.12.2026 — TorahAnytime SVG logo deployed behind the gate:** fetched
  `https://torahanytime.com/logos/Logo.svg` (55×32 crisp vector), stored
  out-of-git on VM 103 at `/opt/torah-anytime/brand/logo.svg` (`0644`), copied
  into `web10-torah-demo-social-1:/usr/share/nginx/html/ta-logo.svg` (behind
  `auth_request`: unauth `302`, authed `200 image/svg+xml`), and set both
  `logo_light` and `logo_dark` to `https://torah.web10.app/ta-logo.svg` via
  `/config/update`. Verified `complete:true, naturalWidth:55` and inspected
  live desktop + 375px Light/Dark screenshots on both `torah.web10.app` and
  `auth.torah.web10.app`. (If `social` is recreated, re-copy from
  `/opt/torah-anytime/brand/logo.svg` or mount it in `compose.private.yml`.)
- **25.12.2026 — TorahAnytime full visual match (`6.49.2`, `68b0252d6`):**
  rebuilt `api`, `ui`, and `social` on VM 103 with generic
  `--color-brand-secondary`/`--color-brand-secondary-muted`/`--color-brand-secondary-text`
  accents, self-hosted `@fontsource-variable/manrope`, and proportional custom
  logo sizing. Restarted `web10-torah-demo-front` so nginx refreshed container
  IPs after rebuild. Added bright dark-mode SVG logo variant (`logo-dark.svg`,
  `#5D9DEE` outline + `#FF9B26` hands) out-of-git behind the gate; updated
  `logo_dark` and `theme_fonts` (`manrope`/`manrope`) via `/config/update`.
  Verified live `Manrope Variable` loaded, `55×32` logo box, `#F48204` /
  `#FEF2E6` light and `#F48204` / `#3A2816` dark secondary accents, and
  inspected desktop + 375px Light/Dark screenshots on both `torah.web10.app` and
  `auth.torah.web10.app`.
- **25.12.2026 — Layer 2 white-label chrome live (`6.50.0`, `f6939d82f`):**
  rebuilt `api`, `ui`, and `social` on VM 103 with validated `brand_favicon`,
  `brand_tagline`, `brand_banner`/`brand_banner_link`/`brand_banner_cta`, and
  `brand_nav_labels` (`Speakers`/`Feed`/`Shiurim`/`Clips`/`Audio`), plus
  branded Authelia gate logo via `server.asset_path: '/config/assets'`
  (`assets/logo.png`, out-of-git). Verified live: branded gate login screen,
  dynamic favicon (`ta-logo.svg`), warm announcement banner, custom tagline,
  and custom nav labels on desktop sidebar + mobile dock + More sheet;
  desktop + 375px Light/Dark screenshots inspected on both `torah.web10.app`
  and `auth.torah.web10.app`.
- Still open: content seeding (`DEMO3`), adding Docker DNS `resolver` +
  variable upstreams to `nginx-demo-front.conf.template` so container rebuilds
  never require restarting the front proxy, and passing opt-in credentials in
  `@web10/telemetry/runtime` if PostHog is later enabled behind the gate.
- **25.12.2026 — live theme applied (`DEMO1`):** created admin `jacoby149`
  (password not recorded here; avoided `/setup/configure`'s dummy MinIO config
  write so container env credentials remain authoritative) and applied
  `presets/torah-anytime.json` via `/config/update`. Verified live
  `https://api.torah.web10.app/ready` (`configured:true`), `/theme`, and
  `/theme.css` (`#1873E7` / `#F48204` / `#FCFDFD` light, `#5D9DEE` / `#0B111A`
  dark). Inspected live Chromium screenshots behind the gate at 1440px and
  375px in Light and Dark (`TorahAnytime` wordmark/title, colors, auth UI).
  Logos remain empty pending asset/rehosting confirmation (default keys mark
  renders cleanly).

## 24–25.12.2026 — demo is public on its five torah hostnames

- DNS: seven `*.torah.web10.app` A records (DNS-only) point at the public IP
  via a session-scoped zone token per the Cloudflare standard
  (`ubuntu-deployment/CLOUDFLARE.md`); no token was stored on the rack.
- Ingress: the demo front on VM 103 (LAN-only) routes the five hostnames to
  the demo containers and rejects unknown hosts. Public TLS terminates on the
  web10 node's edge with its own Let's Encrypt certificate (HTTP-01,
  auto-renewal hook wired); the edge also fixed an nginx pitfall where a
  server-level `return` runs before location matching (ACME 308 loop).
- Verified end to end from the internet: all five hostnames 200, the social
  app loads with zero failed requests at 1440px and 375px, and the API
  reports the fresh node (`configured:false` — expected pre-seeding).
- Fixed the owner-only static-file mode bug in the demo's social and auth
  images (same class as the marketing 403s): byte-identical images with
  normalized modes; the source fix (chmod in the build stage of the social
  and ui Dockerfiles) is committed alongside this record.
- Rotated the demo's three secrets (signing key, MinIO, DB) after they were
  exposed in a chat transcript; the demo had zero users, docs and objects.

Still open before the partner sees it: DEMO2 password gate (the demo is
currently **publicly reachable and open to signup**), DEMO1 branding/logo,
CONTENT seeding, and browser playback with real seeded media.

## 23.12.2026 — enabled demo VM network isolation

- Enabled the firewall on VM 103 and its NIC, with the same ordered outbound
  policy as VM 102 and MAC filtering. Source-IP pinning awaits the stable lease.
- Guest and API container checks deny fresh router and Proxmox management
  connections while preserving DNS and public HTTPS. Local application health
  checks still pass; no public demo endpoint is open. See the
  [rack receipt](../knowledge-base/security/scans/2026-12/rack-network-isolation.md)
  for the test scope and remaining limits.

## 23.12.2026 — matched the web10 guest's resources

- Resized VM 103 to 8 vCPUs, 16 GiB RAM and a 1 TiB thin disk. Expanded
  its Debian root filesystem online, then gracefully power-cycled only VM 103
  to apply CPU and RAM. No storage layout, router, or existing guest changes.
- Proxmox sees four 2 TB SSDs, but `local-lvm` lives on one drive and is
  about 1.67 TiB total. Provisioned thin volumes exceed the pool's physical
  capacity; the two 1 TiB guest disks cannot both fill on this pool as-is.
  Other drives were not reassigned or touched.
- Built and started the six-service demo stack from `0ee68a8db84d` with
  fresh demo-only signing and storage credentials and no published app ports.
  After the power cycle, the guest reported 8 CPUs and a 1008 GiB root
  filesystem. Internal readiness, Social, authenticator and MinIO health
  all returned HTTP 200 after API startup. This is the unbranded base stack,
  not partner/browser acceptance.

## 23.12.2026 — dedicated rack guest provisioned

- Created and started `torah-anytime` (Proxmox VM 103): fresh Debian 13
  cloud image, 4 vCPUs, 8 GiB RAM and a 128 GiB thin disk. Verified Debian
  13.8 and key-only SSH. The guest has a temporary DHCP lease; the proposed
  stable lease still needs a router reservation. No cloned guest, passthrough
  devices or transferred web10/partner data.
- Installed Docker and Compose 2.26.1 on the guest. Independently checked the
  SSH host key via the Proxmox guest agent. Both proposed demo hostnames
  returned NXDOMAIN; no DNS change was made.
- [PR #1789](https://github.com/jacoby149/web10/pull/1789) is an open
  branding-plan PR, not application or deployment source. DEMO1, the theme
  work, DEMO2 and DEMO3 remain open.
- The canonical Compose file does not pass a per-node signing secret to the
  API. Use the API's existing `PRIVATE_KEY` environment override in a
  demo-only overlay with a fresh secret. Verify per-node credentials and gated
  HTTPS for the app, API, authenticator and media before enabling browser
  access or seeding.
- No public DNS, web forwarding, or existing web10 guest changes. Rollback
  for this host-only step is to shut down VM 103, retaining its disk.

## 11.11.2026 — planning kit only

- Operator chose social `torah.web10.app` and API `api.torah.web10.app`.
- Created README, bring-up runbook and bounded content-seeding procedure.
- DNS target/server access, supporting service routes, gate implementation,
  logo assets and exact sample/limits remain pending.
- No live DNS/TLS/proxy/server change, credential provisioning, download,
  upload or deployment was performed. No availability/security acceptance claim.
