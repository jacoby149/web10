# Video Experience

The pipeline docs (`transcoding.md`, `streaming.md`) spec the plumbing: upload → ffmpeg → HLS → signed segments → hls.js. This doc specs the **experience** — the part the plumbing doesn't decide on its own: what ratio a video gets, what the player does, and what the creator controls. The bar is the Reels/TikTok/Shorts bar, because web10-social is instagram-shaped.

## Aspect-Ratio Policy (the node)

The phone is the camera. Vertical is the default, not the edge case — and the node must not care which ratio arrives. The policy:

- **Target by height.** Renditions are named by height (360p / 720p / 1080p). The `HLS_RENDITIONS` spec (`640x360@1M,1280x720@3M,1920x1080@6M`) is **nominal** — the height is the target, the width is derived from the source ratio.
- **Preserve the source ratio.** A 1080x1920 (9:16) upload plans to 360x640 / 720x1280 / 1080x1920. A 1920x1080 (16:9) upload plans to 640x360 / 1280x720 / 1920x1080. A 1080x1350 (4:5) upload plans to 288x360 / 576x720 / 1080x1350. Forcing a fixed width (`scale=1280:720`) squashes a phone video into 16:9 — that is the bug this policy exists to forbid.
- **Never upscale.** A rendition taller than the source is dropped (upscaling is pure waste — a 720p source gets 360p + 720p, not a fake 1080p). A source smaller than every target gets **one rendition at its own resolution**.
- **Even dimensions.** H.264 needs even width/height; derived widths are rounded to even.
- **Phone rotation is part of the source ratio.** Probe named JSON stream fields plus display-matrix rotation, never a fixed-width CSV row: FFprobe can append side-data columns to rotated phone recordings. Swap width/height for quarter turns before planning renditions and thumbnails, matching FFmpeg's default autorotation before scaling. Otherwise the worker either fails before encoding or stretches a portrait recording into its encoded landscape dimensions. Regression: `api/tests/test_transcode_probe.py` includes a real rotated HEVC → H.264/AAC HLS worker replay (requires FFmpeg/FFprobe with libx265).
- **Thumbnails fit, they don't squash.** The thumbnail is a ratio-preserving fit in a 640x360 box (a 9:16 video gets a ~202x360 thumb, not a squashed 640x360). Upscaling is allowed here — thumbnails are small, and soft beats cropped.

The node is **ratio-agnostic**: whatever ratio arrives (9:16, 4:5, 1:1, 16:9) gets correct renditions automatically. The ratio decision is made client-side, before upload (below) — the node just does the math right.

## Recovery of the phone-probe failure

A fixed encoder does not repair yesterday's failed uploads. Recovery is a **one-time
operator script**, `ubuntu-deployment/scripts/heal-phone-videos.py`, executed in a
separate process inside the configured API container. No new endpoint, startup hook,
periodic sweep, environment switch, app deployment or restart is required. The
installed converter must already contain the JSON/rotation probe repair.

Default execution is a read-only dry-run that exclusively writes a private local
plan file, pinned to the expected provider and storage configuration. The bounded
latest-before-filter query selects only the exact old parser error. Candidates must
be live local-human media documents with matching original references in their own
namespace. `--apply` reads that exact plan (never a fresh sweep), revalidates each
source and runs one conversion at a time, then exits. It never saves a user token.

Private conditional per-source claims in `RESUMABLE_STATE_BUCKET` prevent duplicate
attempts across invocations; state policy/ACL checks occur only on apply. The script
uses the installed converter with scoped canonical-read/status-write adapters in its
own process, preserving body and non-body metadata at each phase. Serving workers,
posts, groups, permissions and TTLs are untouched. Deleted/replaced/completed media
is skipped. Claims are consumed before work: crashes or uncertain outcomes require
manual review, not an automatic retry loop. Serialize against manual transcodes;
ClickHouse check/write is not transactional. Live repair/playback and model-diverse
assurance remain separate from script tests. See the ops scripts README for commands.

**Production receipt, 12 November 2026 (5.28.1):** the explicitly approved plan's
five matching uploads complete sequentially with exit 0 and three HLS variants each.
Original object sizes/ETags, non-transcode body/columns, existing thumbnails and the
reported post/group hashes are unchanged; all attempt claims remain. Each first HLS
segment decodes real H.264 portrait frames, and zero exact-known-error failures remain.
The original public post and Shorts now show advancing decoded frames and passing
pause/seek/resume in actual Chromium at 1440/375px. The serving API container was not
restarted; no app deployment or environment switch was needed. Safe receipts and
screenshots are in .context/healing-live/ and durable private outcome records are in
the server run directory recorded in `ubuntu-deployment/OPS-LOG.md`. This closes the
bounded production recovery receipt, not physical-phone or full-duration acceptance.

## Upload Styles (the client)

The killer apps keep aspect ratio to **a few fixed presets, not arbitrary** — the feed layout demands consistency. The presets:

| Style | Ratio | What it is |
|---|---|---|
| Original | source | YouTube-style — whatever the source is (long-form) |
| Square | 1:1 | Instagram classic |
| Portrait | 4:5 | Instagram feed (the tall feed post) |
| Vertical | 9:16 | TikTok / Reels / Shorts — the full-screen feed |
| Landscape | 16:9 | Classic video |

Two crop flavors, matching what the incumbents do:

- **Feed-style posts** (Instagram) get **freeform crop + resize** — drag the frame, pick the ratio.
- **Short-video** (Reels/TikTok) doesn't give a crop tool — it gives **reframe**: a fixed 9:16 frame, and you zoom + drag the source inside it. The frame is the product (the full-screen feed), so the ratio is fixed and only the window moves.

Plus **trim** — cut start/end before posting. Instagram, TikTok, YouTube all do it; YouTube even trims after publishing.

**All of it happens client-side, before upload.** The node never sees the original — it gets the finished file. That is the architectural point that makes this cheap:

- Trim / reframe / ratio-pick = browser work (ffmpeg.wasm — `client-side-transcoding.md`)
- The node's contract doesn't change at all — with the aspect-ratio policy, whatever ratio arrives gets correct renditions automatically
- The upload story: **client edits (trim / reframe / preset) → upload finished file → node transcodes to AR-correct HLS**

**The default edit is a no-op fast path.** "Original" (source ratio, full duration) is the default preset. When the user posts a video they never ran through the editor, that default edit is a **no-op** — no trim, no crop — so the browser skips the re-encode entirely and uploads the original file directly; the node's ffmpeg transcodes it to HLS (the deterministic path). This also keeps the common (unedited) upload from ever paying for the ~32MB client engine. **Only a real edit (trim / crop, from the editor) runs the re-encode** — that is when the browser must produce the finished file.

**The re-encode is ffmpeg.wasm, not a real-time capture.** The edit path runs the full FFmpeg binary in a Web Worker as a **deterministic file-to-file op** (`src/lib/ffmpegEngine.ts`): no playback, no `canvas.captureStream` + `MediaRecorder` real-time capture. This kills two bugs the real-time path had — (1) the audio capture dropped/mis-timed samples when the main thread stuttered (the "Darth Vader" pitch distortion), and (2) the audio ran on a clean Web Audio clock while the video was captured via rAF, so dropped frames drifted the A/V. The ffmpeg trim is frame-accurate (`-ss` before `-i` + re-encode), the ratio reframe is a `crop` filter, and the audio is `-c:a aac -ar 48000` (clean, standard sample rate) — guaranteed A/V sync. The ~32MB core is **self-hosted** (Vite emits it as an asset from our origin, not unpkg) and **lazy-loaded on editor open** (the intent signal — it downloads in the background while the user adjusts trim/crop, cached afterward). The single-threaded core needs no COOP/COEP headers. The node still re-transcodes to HLS, so the client's output just needs to be valid + trimmed + cropped — the preset is `veryfast` (fast, good enough for social; the node's ffmpeg is the final-quality path).

The document records which style was used (`body.style`) so the feed can lay the card out the way the post was meant to be seen.

## Player Spec

- **ABR by default.** hls.js watches bandwidth and switches quality on its own (the `LEVEL_SWITCHED` event is the log seam). That's what YouTube does by default.
- **Manual quality selection.** The YouTube gear menu: Auto / 1080p / 720p / 360p. hls.js exposes `hls.levels` (the rendition list) and `hls.currentLevel` (set it to switch; `-1` = auto). ~30 lines of player UI on top of ABR.
- **One video sound state (operator correction, 27.11.2026).** Start muted on a fresh visit or reload, shared across inline/native/HLS video, hover previews and Shorts. An explicit unmute follows navigation within this loaded app only; no local/session storage, account preference or cross-tab sync. Music has independent audio settings. After unmute, autoplay may be denied by the browser: show a real play action, never silently switch to muted playback to bypass the gate. Muting must not restart paused media or reattach transport; existing one-player/visibility budgets remain.
  This governs the app's own video renderers, not cross-origin provider iframes
  or intentionally silent editor/thumbnail probes. Those retain their own controls.
- **Fullscreen immersive.** Vertical fullscreen, tap to reveal controls, swipe between posts (the social app's job, not the player's).
- **Speed control.** 1x / 1.5x / 2x — `video.playbackRate`, trivial.
- **hls.js first, native fallback.** Chromium on macOS reports `canPlayType('...mpegurl')` as supported (via AVFoundation) but headless Chromium can't actually play it — hls.js is the deterministic path everywhere; native HLS is the fallback for older Safari only.

## Creator Controls (the differentiator)

`transcoding_settings` is **user-owned data on the creator's node** — same shape as "your algorithm is your prompt." The killer move is letting the creator edit it:

- **Cover frame pick — shipped in the social composer (5.20.0).** The creator
  chooses the poster instead of the auto-extracted one, at upload time: the
  tray's "Thumbnail" chip opens the picker sheet, which captures a few
  candidate frames client-side (the quarter frame capped at 5s — the
  auto-poster's exact seek, so "keep the default" is candidate 0 — the half,
  the three-quarter; `thumbnailCandidateTimes`) or takes the creator's own
  image (downscaled through the album-art idiom). The pick rides the
  existing `thumbnail_object_key` seam (`uploadMedia`'s `thumbnailFile`) —
  the media doc stays the source of truth and the transcode worker's
  auto-thumbnails only fill the key when it is absent, so every read
  surface (feed cards, the watch page, hover previews, share cards) shows
  the pick through the normal presigned thumbnail read. Zero node surface
  (D60). A trim/crop edit drops a frame pick (the re-encode moved the
  frames — the tray falls back to the auto capture of the finished file);
  the creator's own image survives the edit. A draft whose video carries a
  pick is NOT eligible for the resumable-queue transport (the multipart
  `confirm` does not carry the pick yet — follow-up: extend `confirm` to
  carry a pre-uploaded `thumbnail_object_key`, then the queue honors it);
  such drafts take the standard upload path instead, so the pick is never
  silently dropped.
- **Encoding settings as an owned record** — default quality, max resolution, "don't upscale my 4K." The settings live in the document; the node honors them on (re)transcode.

This is the feature that turns the architecture into a product claim: the delivery proof (real view + watch-time numbers, "reached 100% of your followers — here's the ledger") and the owned settings both read from data the creator already owns.

## What v3 Does Not Do

- No live streaming (real-time RTMP ingest).
- No AR effects / filters (that's a camera pipeline, not a node feature).
- No audio library / music licensing.
- No per-title encoding (standard bitrates until scale matters — `transcoding.md`).
- No P2P delivery (v4 — `../../web10-v4/media/peertube-p2p-stack.md`, D44).

## Reference

- The model + document shape: `transcoding-foundation.md` (in this folder)
- The ffmpeg pipeline + queue: `transcoding.md` (in this folder)
- The auth split (presigned vs JWT segments): `minio-auth-bifurcated.md` (in this folder)
- The streaming layers: `streaming.md` (in this folder)
- Client-side pre-encode (ffmpeg.wasm): `client-side-transcoding.md` (in this folder)
- Decision record: D44 (HLS is v3, P2P stays v4) in `../../../strategy/decisions.md`
## Standard composer transfer recovery

At the Social -> object-storage boundary, a visible HTTP rejection, explicit browser abort, idle transfer and unreadable network response are different outcomes. An unreadable response does not establish that the file was too large, that the device was offline, or that storage did not receive the bytes. The progress path stops a transfer after two minutes without byte progress or a response; slow transfers that keep moving are not subject to that two-minute total limit. A failed transfer never proceeds to metadata confirmation. The open composer keeps the draft and supports a deliberate retry (new signed form); it does not resend silently or claim to resume. A visible storage 401/403 is not a Social app-permission prompt. The file cap and default-off multipart policy remain unchanged.

| When the creator… | Expected behavior and evidence |
| --- | --- |
| Posts a short video with Music checked | Chromium drives the real picker, poster capture and cross-origin transfer. A failed upload creates no post. A successful explicit retry preserves the title, caption, file and Music mark. |
| Has a working poster upload but blocked video preflight | Chromium observes a poster POST and a video OPTIONS, but no video POST. The error does not blame file size. |
| Hits a proxy size limit, loses the connection mid-body, or storage's reply is unreadable | Chromium tests a visible 413, a socket reset after partial bytes, and a CORS-blocked response after the full body. Only a visible 413 gets size-specific guidance. The app issues one transfer per file per tap; the browser may replay an interrupted connection below the app. |
| Has a slow or stalled uplink | Timer controls cover progress without a known total, repeated byte counts, explicit abort and a stuck response after the last byte. No metadata confirmation on failed transfer. |
| Taps twice, cannot obtain a form, loses the poster upload, or hits a metadata or post error | Local controls cover single-flight submission, no original transfer after poster failure, no implicit resend after confirmation failure, and reuse of a fully confirmed upload after a post permission denial. An ambiguous confirmation/post response still does not guarantee idempotent manual retry. |

The poster's small, non-progress transfer has its own two-minute deadline; it must not leave the composer waiting indefinitely before the original even starts. After metadata confirmation, bound the best-effort transcode enqueue wait to 15 seconds. Timing out does not undo the confirmed upload, prove the node discarded the enqueue or imply the video is already transcoded. Neither deadline is a total-time limit on the original file transfer.

If a metadata confirmation gets an ambiguous response, Social tries one read of recent media for the same account, requiring one exact match by storage key and metadata. It never automatically issues a second confirm and does not assume absence from that bounded read means the write failed.

For a standard composer post with media, an ambiguous final create reply is
checked against a random attempt marker in a bounded read of the intended
audience, scoped to the original author and signed-in account. One matching
post confirms it exists. If the result is unknown, the open draft offers
**Check post status** instead of another write. This does not persist across
reload, guarantee all delivery side effects, or provide node-level idempotence.

The app-level New Post sheet owns a draft session. Closing or replacing it
ends that session synchronously, aborts active browser storage transfer, and
prevents an unsent create from starting. A create already sent to the node
may still commit; its late reply must not clear or close the next draft.
An accepted resumable-queue handoff is separately owned and stays durable.

Follow-up source audit: the standard `create` generates a new document ID and
inserts the document before separate group attachment/moderation steps. A
bounded read-back cannot prove a retry is safe after a tab reload, nor certify
that every intended group attachment or delivery side effect happened. Track
durable retry separately from closing the in-memory draft; a server-owned
receipt would need to distinguish document insertion from attachment completion.
The existing default-off generic deferred-create operation already captures a
stable result ID and waits for playable HLS dependencies; it is the candidate
for this follow-up, not the path the standard two-video composer uses today.

Codec control: isolated desktop Chromium played a synthetic H.264 MP4 but
rejected an actual `hvc1` HEVC MP4 (`NotSupportedError`, media code 4). A
best-effort transcode enqueue plus raw fallback is therefore not a playable
publication guarantee. This is not live-node enqueue, mobile Safari, or
physical Android evidence. A compatibility/transcode retry gate remains open.

Open: same-node and reverse-proxy verification, HTTPS/presign expiry and near-cap files, physical Android/iOS lock and network handoff, stalled form/confirmation API steps, and fully idempotent confirmation/publication. The standard confirm endpoint generates a document ID each time it is called; a failed read-back leaves the outcome unknown. The isolated Chromium fixture does not identify which failure affected the reported phone upload.
