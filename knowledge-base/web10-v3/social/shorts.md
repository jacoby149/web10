# Shorts — the vertical short-form feed

**Sound policy correction (operator, 13.11.2026):** the historical muted-default
and Shorts-only session flag described below are superseded. Video starts with
sound on; mute/unmute is one in-memory choice shared with Posts/Video/native/HLS
and hover previews, independent of Music and never saved to storage. Reload
starts sound-on again. Browser autoplay denial requires a play gesture, never
a silent muted fallback. Only the active visible slide owns playback; a sound
change does not resume a paused clip. The still tile play badge hides whenever
preview controls are visible, including touch-dwell, so it cannot overlap mute.

The `video-player.md` doc settled *how* a video renders (one `<VideoPlayer>`, two axes). This doc settles the *surface* it deferred: the full-screen, vertical, swipe-between-posts feed — the TikTok / Reels / YouTube-Shorts shape. It also settles the two questions that decide whether the feature is bulletproof: **how does a post become a short, and can someone fake it?**

## The use case

A fan opens Shorts. They land on **the wall** — a responsive grid of 9:16 vertical video tiles that fills the screen (the "before you pick a short" surface, like Instagram's explore / the TikTok discover grid). They tap a tile and drop into **the lens** — the full-screen, vertical, swipe-up feed of short clips. Swipe up for the next one. No card chrome, no feed list, no yank. The lens is the one surface where the video *is* the screen.

That is the whole goal. Everything below is in service of it.

## Optional Shorts cut

For a single landscape or square upload, **Post video as** offers three choices:
**Original video** (default, Posts and Video, optional 16:9 crop), **Video + Short**
(original in Posts/Video/Watch, linked 9:16 crop in Shorts) and **Short only**
(upload only the 9:16 crop to Posts/Shorts). Both Shorts choices for a landscape
source require an applied crop before submission. A portrait source defaults
to **Short only**, which uploads the original without a crop. **Video only**
requires a 16:9 crop and uploads only that version to Posts/Video/Watch.
**Video + Short** requires the same landscape crop but also retains the
original portrait file for Shorts. **Mark as music** remains independent.

One post, two media records, one caption, audience and
engagement thread. Keep normal post rendering from treating the cut as an
extra carousel slide. Publish only after both media records are confirmed;
retry keeps any completed half pinned to the exact draft and never silently
publishes a half-finished pair. Recheck the variant's resolved video type and
portrait dimensions; fail closed on a missing variant or audience mismatch.
No new node collection or automatic fallback to multipart is implied.

Duration/encoding: there is no Shorts-specific time limit. A creator can crop
the full duration or optionally trim it. The browser worker mounts the original
file without copying it wholesale into its memory filesystem; the encoded
output still uses memory. Both files remain subject to the ordinary attachment
limits. The standard composer path owns the pair; the default-off resumable
queue does not yet carry two media files for one post.

Local Chromium exercised real browser encoding and storage requests at desktop
and 375px, including a lightweight 10:01 fixture at 375px. A forced `503` for
the cut leaves zero posts; retry reuses the confirmed original and sends only
the cut again. The original upload is byte-for-byte unchanged. Read controls
cover missing, unresolved, non-video and wrong-ratio variants. Live-node
Video/Watch/Shorts, Android/iOS memory and lock-screen behavior, near-cap files,
foreign sources and full publication idempotence remain acceptance work.

The signed-in and anonymous Shorts readers use the same variant-selection
rules. Prepared foreign rows split the primary and Shorts variant before
Video/Shorts classification; both URLs pass through the same source-owned
normalization. Escape in the crop editor cancels that edit and closes the
editor first; it never discards the parent post draft.

The crop editor can cancel active work independently of the parent draft. A
worker that stops responding for two minutes is terminated and discarded;
positive encoder progress resets the idle timer. There is no new cap on
total crop duration. Retry uses a new worker after timeout or cancellation.
The composer probes the encoded file before accepting the edit; empty,
unreadable, or wrongly-sized output cannot be applied. Playback duration
comes from the encoded file, not an estimate from the trim controls.
After an edit the used worker is discarded even on success, releasing its
WebAssembly heap instead of holding its largest allocation for the next edit.

## A short is a post, not a new thing

The load-bearing fact: **in web10, a post appears in a feed because it is attached to a group the reader can read.** One `posts` collection; groups define access (D30/D58). A short is *already* a public post, so it is *already* attached to the discover group. **The Shorts feed is a *view* over the discover group, filtered to shorts — not a new place, not a new group, not a new collection.**

This kills three of the four "how do we do this" questions at once:

| Question | Answer |
|---|---|
| New `shorts` collection? | **No.** A short is a `posts` doc. A separate collection would fork the read/engagement/discovery/moderation machinery and break the one-collection invariant. |
| New "shorts group"? | **No.** A public short is already on the discover group. The feed reads that group and filters. |
| Auto-detect or user-elects? | **Auto-detect, opt-out.** A post with exactly one 9:16 video *is* a short. The creator already signaled it by shooting/cropping vertical. No "post as short" toggle for the common case. |
| How does it get in the feed? | It's a public post → already on discover → the Shorts feed reads discover and keeps the shorts. |

**Why 9:16, not "under N minutes"?** The upload duration cap (`MAX_VIDEO_DURATION = 10800`, three hours, `mediaProcessing.ts`) accommodates feature films within the unchanged 500 MiB size cap, so duration alone is a non-discriminator: it would make *many* videos shorts, including 16:9 landscape clips that aren't. The signal that actually makes something a short is **aspect ratio: 9:16 vertical** (`width < height`). That is what TikTok/Shorts are.

## The mechanism

### Write (one line)

`createPost`'s body (`posts.ts`) writes `tags` — a first-class column the read side already maps (`fromV3DocToPost`, `types.ts:83`) that the create path previously never populated. The composer sets `tags: ['short']` when the attached video is 9:16 (`PostComposer.tsx` — `mediaItems.length === 1 && isVideo && width < height`).

`short` sits alongside the existing post tags — `ad` / `ad_album` (`ads.ts:34-37`) and `video` (Discover already checks `post.tags?.includes('video')`, `DiscoverScreen.tsx:649`). It is the same established mechanism, not a new one.

### Read (the new part)

`ShortsScreen` (`/shorts`) reads the discover group and keeps the shorts. The filter is **two-layered** (defense in depth):

- **Server-side (the inclusion rule):** `w.read('posts', { groups: [discoverGroup], limit, tags: ['short'] })` — the generic `tags` param on the `read` endpoint threads into `read_documents_in_groups` → `_board_base_sql`, which appends `has(p.tags, %(tagN)s)` (the idiom the node-ad read already uses, `clickhouse.py:2419`, generalized to N tags). The node pulls *only* tagged shorts instead of the whole board — cheap + indexable. **The tag filter is a platform primitive, not a social concept:** `tags` is a first-class column on the universal `documents` table (every service carries it), so any app can filter its own reads by its own tags with zero new infra. The `feed` endpoint (the following feed) was left unchanged — it has no tag-filter consumer.
- **Render-time (the backstop that drops fakes):** the feed re-derives 9:16 from the *resolved* media — a post is a short only if its single media is `video/*` **and** `width < height`. The `short` tag is client-asserted and can be faked by a direct API caller, so a doc tagged `short` whose media is an image, or a lying ratio, simply does not render as a short. No server-side file decoding required.

The two layers divide the job: **the tag is the server-side filter (cheap, indexable); the aspect-ratio + mime check is the render-time gate (drops the fakes).** v1 shipped client-side only (zero API change); v1.5 added the server-side `tags` filter (option (a) above).

### The wall (the "before you pick a short" surface)

`/shorts` (no `:postId`) is **the wall** — a responsive grid of 9:16 vertical video tiles that fills the whole screen. It is the discover / explore surface: you see the shorts at a glance, tap one, and drop into the lens. The same shape as the profile's content wall (the two surfaces share the visual language — a wall of vertical video, the new-Instagram / TikTok shape).

- **The tiles (the "best of both worlds", 3.220.0):** each tile is a 9:16 vertical frame (`aspect-[9/16]`) that is the shared **`HoverVideo`** — the exact component the Video wall's `HomeCard` uses (`discover-card.md` "The wall's loading model"), so both walls are the same surface and can't drift. The **poster (thumbnail) is the resting face** (the instant feel — the wall paints its thumbnails on the one read, no grey window); the clip **plays muted on hover** (desktop) / on a **scroll-dwell** (touch, the 3.203.0 mobile analog) with a top-right speaker toggle + a bottom scrubber, and **at most one tile plays at a time** (the module-level coordinator). The source follows the same transcoded-HLS rule as every other video surface (`sourceFromMedia`): a transcoded short plays through hls.js, anything else the direct file — so the raw-file greyed-out-tile (HEVC/AV1 in mobile Chrome) is gone. The play badge (the at-rest video affordance, top-right) recedes while the preview plays. Tapping a tile navigates to `/shorts/:postId` (the lens, opened on that short) — the tile's `<button>` owns the click (hover plays, click navigates).
- **The grid is responsive, capped at 4 columns.** `grid-template-columns: repeat(auto-fill, minmax(max(160px, 25%), 1fr))` — each column is at least 25% of the container wide (so never more than 4 columns) and never narrower than 160px (so fewer columns as the width shrinks: ~2 on a phone, 3 on a laptop, 4 on a wide monitor). The operator's call (29.09.2026, a 7-column wide-screen screenshot): "should be 4 posts wide to match insta … and responsive, so if smaller, then less columns, way too many columns here" — the Instagram-explore shape, not an un-capped fill.
- **The data is the same `readShortsFeed`** the lens uses (the two-layered read above), so the wall and the lens show the same shorts — the wall is a *view* over the same filtered discover read, just rendered as tiles instead of slides.
- **The wall keeps the normal chrome** (top bar + bottom nav + `pb-16`) — it is a normal scrollable surface, not the immersive lens. Only the lens (`/shorts/:postId`) is full-bleed (decision #8 below).
- **The wall paginates (infinite scroll, 3.179.0)** — it is NOT a one-shot 50. A sentinel at the bottom of the grid (an `IntersectionObserver`, `rootMargin: 200px`) triggers `loadMore`, which appends the next board page via `readShortsPage(limit, offset)` and dedupes by post id (offset paging can surface a post twice if the board shifts between page reads). `hasMore` keys off the **board page size** (a full page of tagged shorts means there may be another — the 9:16 gate can drop some of a full page, so keying off the filtered count would stop paging early on a page of fakes). The offset advances by the board page size, not the filtered count. The sentinel only renders for the plain wall browse (no active `?q=`) — with a query the wall is a filtered view over the loaded shorts, and a short filtered grid would rapidly page the whole board (loading non-matching pages that get filtered out). The lens + the search use the one-shot `readShortsFeed` (a thin wrapper over `readShortsPage` returning `.shorts`).

### The surface (the lens)

**Expandable description:** tapping the title/caption or its More affordance
opens a scrollable description sheet over the same video. The full title,
canonical author, current likes/views/date and complete post body are readable;
the body uses the existing full `PostBody` renderer, including safe clickable
links, headings, lists and inline formatting. The collapsed teaser is plain
readable text, not markdown syntax or nested links inside a button.
`/shorts/:postId?description=1` identifies the expanded state; opening preserves
other query parameters, refresh restores it and browser back/forward work.
Close, Escape and backdrop dismissal remove only the description parameter.
Keyboard focus stays in the sheet and returns to the trigger; its own scrolling
and arrow keys do not swipe the underlying feed. Opening neither reloads nor
replaces the video, and adds no new data read or content write. Empty-body and
title-only posts remain readable without inventing content.

Both the wall and lens show the readable author's display name: the group's
identity name for group posts, the profile display name for people, and a
handle/slug fallback when no readable name exists. Group slugs are not personal
`@handles`. The lens author links to the exact group ID or personal profile,
never to the human uploader of a group post. Shorts loads personal profile
names/faces in one batched author-scoped query per page; optional missing or
failed profile reads must not remove playable shorts. Search matches displayed
names as well as handles, titles and captions.

A full-screen vertical swipe container. Each slide composes the existing player — the one-liner `video-player.md:70` already anticipated:

```
Shorts:  <VideoPlayer source={hlsOrFile} mode="inline" fit="cover" immersive />
```

The genuinely new code is the **swipe container** (scroll-snap / full-page vertical), which `video-player.md:113` explicitly called "a separate, later surface" — this is that surface.

**The frame (the video IS the screen):** a slide is the full viewport height (`h-full` of the snap container), and the video **fills the slide** — `fit="cover"`, no card chrome, no control rack. The 9:16 phone-width column the feed uses (`HlsVideoPlayer`'s `max-w-[280px]`) is a *feed* layout, not a Shorts one: on the Shorts surface the video must occupy the whole slide, or the surface reads as "a small video on a black page" instead of "the screen is a video." Concretely:

- **Mobile (a 9:16 viewport):** the slide is already ~9:16, so the video is full-bleed — edge to edge, top to bottom. The author/caption overlay + the like/comment/share rail sit on top of the video (the TikTok shape). The overlay's text is the post's two bodies (D82): the **title** is the lead line (the headline), the **caption** (`text`) is the expanded line under it — a short with only a caption shows the caption, a short with a title shows the title first.
- **Desktop (a wide viewport):** the slide is a **centered 9:16 column that fills the viewport height** (`aspect-[9/16] h-full mx-auto`), the rest of the slide black. That is the designed letterbox — the same shape YouTube Shorts uses. The video fills the column (`object-cover`); it never renders as a small box floating in a void.

The `immersive` prop is what makes the player fill the frame instead of reserving its own ratio box: the `<video>` is `absolute inset-0 w-full h-full object-cover` inside the slide, and — for the `hls` source — the player renders the **video only** (hls.js attached, muted, autoplay, loop) with **no control rack** (no scrubber/quality/speed/fullscreen: those belong to the lightbox's `mode="full"`, and on Shorts they would collide with the author/caption overlay + action rail). The full-rack `HlsVideoPlayer` stays exactly as-is for feed/lightbox; `immersive` is a layout axis on `<VideoPlayer>`, not a rewrite of the player.

**Playback (the ambient loop):** the **active slide autoplays** (muted — the browser's autoplay policy + the feed's ambient idiom); **off-screen slides pause** (the IntersectionObserver the deep-link sync already uses is the source of truth for "active"; a slide that drops below the ~60% threshold pauses its video and resets to the poster). Tap the video = play/pause in place (the `InlineVideo` invariant: the tap never escapes the slide). **Muted by default, with an escape hatch (decision #7):** the lens opens muted (autoplay policy), but the user must be able to *hear* the video — the action rail carries a speaker icon (top item, above the heart — the TikTok position) that toggles a **screen-level** mute state: one tap un-mutes every short for the session (the choice is a module-level flag — it survives leaving + returning to Shorts within the session; a page reload is a fresh lens, back to muted), the icon flips `VolumeX` ↔ `Volume2`, and the tap `stopPropagation`s (a sound tap never toggles play/pause). The player side is the `muted` seam on `<VideoPlayer immersive>` (default `true`; the surface passes its state) — the `<video>` follows the prop on mount + on every flip. The operator's "keep sound" rule (3.90.1) is about *uploads not shipping silent files*, not about this surface playing with sound by default.

**The lens's engagement state — the exact per-post read, not a capped sample (operator, 22.11.2026):** the lens's heart/comment tallies and the reader's own like load through the feed's exact ref pattern — the safe-query counts over the loaded shorts' `ref_value`s (the heart shows likes only, the 3.101.0 doctrine) + the paged ref read of the reader's own reactions — NOT a capped 500-document sample of the discover group's reactions/comments that the lens used to count client-side. That sample dropped the reader's own like on a busy board: the heart rendered EMPTY on a short the reader had already liked, and the next tap toggled the REAL like off in the backend (`toggleReactionKind`'s data-layer read was always exact — the display state was the lie). View metrics stay `readViewCounts` over the discover group.

**The swipe (TikTok-style):** native CSS scroll-snap (`snap-y snap-mandatory`, one slide per viewport) — the decision already made (operator sign-off #5: "Swipe container = native CSS scroll-snap, no dep"). The container is the **only** scroller on the screen: the slide fills it exactly, so a swipe always lands on the next short. Keyboard: `ArrowUp` / `ArrowDown` (and `PageUp` / `PageDown`) scroll one slide — the desktop equivalent of the swipe.

**The mobile lens is full-bleed — the bottom tab bar is hidden on it (decision #8):** on a phone the lens is an immersive surface, and the app's mobile bottom tab bar (Feed/Discover/Messages/Profile/More, `fixed bottom-0 z-20`) would paint over the action rail (like/comment/share, `absolute bottom-6 right-3`) and the comment sheet (`absolute inset-x-0 bottom-0 z-10`) — both anchored to the slide's bottom edge, which on a real device (mobile browser chrome, `100vh` vs the visual viewport) lands inside the nav band. The fix is the TikTok model, not a toggle: `Layout` hides the bottom bar when `pathname.startsWith('/shorts')` **and** drops the wrapper's `pb-16` reserve, so the video runs edge-to-edge (the lens is truly full-bleed, no dead band under the bar). The mobile top header stays (account actions remain reachable). **The exit is a back arrow the lens renders itself** — top-left over the video (`sticky top-4 left-4 z-30`, a `ChevronLeft` pill that stays pinned while you swipe), `aria-label="Back to feed"`, → `navigate('/feed')` (the home base; the operator's call — feed, not discover). No manual show/hide toggle: the bar is simply absent on the lens, and you leave by the arrow (or the system back gesture). **The `slideEls()` invariant:** the back arrow is a child of the swipe container, so anything that addresses a slide by position must filter to the slides, not index `container.children` raw (the button would shift every index by one and break the keyboard swipe + the active-slide observer + the deep-link scroll). `ShortsScreen`'s `slideEls()` returns the container's `[data-testid^="short-slide-"]` children in order, and the keyboard handler, the `IntersectionObserver`, and the deep-link scroll all use it.

**Deep link (the address-bar rule):** `/shorts` for the wall (the explore grid), `/shorts/:postId` for the lens opened on a specific short. The URL is the state: a bare `/shorts` is the wall, a `/shorts/:postId` is the lens. Refresh restores the position; the link is shareable (shorts are public).

## The security questions, answered with code

The operator's concern: *can someone hack the system — put an image in, or a wrong-ratio file, and have it show up as a short?* The checks differ across the app -> API upload, uploader -> object-storage and API -> app/UI media-rendering exchanges described below.

### Q1 — Can the API filter to require the `short` tag present?

**Yes — the `read` endpoint takes a `tags` param (3.97.0).** `tags` is a first-class `Array(String)` column on the `documents` table (`clickhouse.py:565,590,719`), and the node-ad read already filtered on it server-side: `WHERE collection_name = 'posts' AND has(tags, 'node_ad') AND deleted = 0` (`clickhouse.py:2419`). The `read` endpoint now exposes that idiom as a generic platform primitive — `w.read('posts', { groups, tags: ['short'] })` threads `tags` into `read_documents_in_groups` → `_board_base_sql`, which appends `has(p.tags, %(tagN)s)` (the node-ad idiom, generalized to N tags, ANDed). The filter keeps only docs carrying **every** given tag. It is a platform primitive, not a social concept: `tags` is a column on the universal `documents` table (every service carries it), so any app can filter its own reads by its own tags with zero new infra — Shorts is just the first consumer. The flexible read (`w.query`) reaches the same `has(tags, …)` clause for the unbounded case; the `read` param is the ergonomic path.

### Q2 — Will MinIO "securely tell us it is 9:16 video"? Can someone smuggle an image in?

**No — and this is the one to understand.** MinIO/S3 is a *byte store*. It stores the object and returns the `Content-Type` the **uploader declared**. It does not decode the file, measure its dimensions, or verify it is really video. It is not an oracle for "is this 9:16 video."

What the node actually enforces, and what it doesn't:

| Layer | Enforced? | By what |
|---|---|---|
| Declared `Content-Type` on upload | **Yes** | the presigned POST bakes in `Conditions=[{"Content-Type": mime_type}]` (`media.py:50-52`) — S3 rejects an upload whose declared type differs. |
| Real file is video / real dimensions | **No** | `confirm_media_upload` (`clickhouse.py:3336-3362`) stores the client-asserted `width`/`height`/`duration_seconds`/`mime_type` **as-is**. The node never opens the file. |
| Duration ≤ 10800s | **No (server)** | enforced **client-side only** (`validateVideoDuration` in `mediaProcessing.ts`). A direct API caller can assert a longer duration. |

So the honest answer to "can someone put an image in?": **yes, at the metadata level.** A direct API caller (bypassing the composer) can create a `posts` doc tagged `short` whose `media_refs` point at an image, or a video with a lying `width`/`height`. The node will store and serve it. **The `short` tag and the 9:16 dimensions are client-asserted, not server-verified.**

### Q3 — So is it "bulletproof"? What's the actual threat model?

The honest framing, in line with D41 (the node is readable by design; trust is *legal*, not cryptographic):

- **Faking Shorts metadata is not itself a permission grant.** The resulting post remains subject to moderation and block/sharing/hidden filters at the API -> ClickHouse boundary, like any other post. The render-quality risk described below is separate from content authorization.
- **The real risk is *quality*, not security.** A lying `width`/`height` (or an image tagged `short`) makes the immersive feed render a broken slide — a letterboxed image, a non-playing "video," a layout jump. That is a UX-integrity problem, not a breach.
- **The defense that actually matters is *defense in depth at render*, not server verification.** The Shorts feed should **re-derive 9:16 from the resolved media at read time** (`mime_type` starts with `video/` **and** `width < height`) rather than trusting the `short` tag alone. The tag is the *server-side filter* (cheap, indexable); the aspect-ratio + mime check is the *render-time gate* (drops the fakes). A post that is tagged `short` but whose media isn't actually a vertical video simply doesn't render as a short. No server-side file decoding required.

**The optional hardening (if the operator wants server-side truth):** the transcode worker already runs ffmpeg over every uploaded video (`/v3/media/transcode`, `media.py:110-131`). ffmpeg *does* read the real container — real dimensions, real duration, real codec. We could have the worker **write the verified `width`/`height`/`duration_seconds` back onto the media doc** (overriding the client's assertion) and set a `verified` flag. Then "is this a real 9:16 video" becomes a server-stamped fact. This is the only way to make it truly bulletproof against a lying client, and it is a small addition to a worker that already decodes the file. **Recommendation: ship v1 with the render-time gate (cheap, correct, no new infra); add the worker verification as a follow-up if the operator wants the server-stamped guarantee.**

### Who asserts data across app -> API, uploader -> storage and API -> app/UI exchanges

| Claim | Who asserts it | Verified by |
|---|---|---|
| `short` tag present | client (composer) | server stores it; the `read` endpoint filters on it (`has(tags,'short')`, the inclusion rule) |
| media is `video/*` | client (declared Content-Type) | S3 enforces the *declared* type on upload; render re-checks the stored `mime_type` |
| media is 9:16 | client (asserted `width`/`height`) | **not** server-verified → render-time gate re-derives `width < height`; optional worker verification stamps the truth |
| duration ≤ 10800s | client | **not** server-verified → optional worker verification |

## What this is not

- **Not a new collection or group.** A short is a `posts` doc on the discover group. The feed is a filtered view.
- **Not the YouTube-embed "Shorts."** `video-player.md` uses "Shorts" for the *external* YouTube `<iframe>` source case (a post referencing a YouTube id). That is a different, still-open data-model question. This doc's Shorts are **native** 9:16 video posts. (The name collision is a known wart — see Open questions.)
- **Not a server-side content-verification system.** The node is a readable broker (D41). We do not decode files to police content; we gate at render and rely on the existing moderation for the rest.

## Decisions (operator sign-off, 14.09.2026)

1. **Auto-detect** (one 9:16 video ⇒ short), no toggle. Shipped.
2. **Two-layered read.** v1 shipped the client-side render-time gate (zero API change). v1.5 (shipped) added the **server-side `tags` filter** on the `read` endpoint (the generic `has(tags, …)` primitive — the tag is the inclusion rule, the gate stays the backstop that drops fakes). The `feed` endpoint is unchanged (no consumer).
3. **Worker verification** of dimensions/duration is a follow-up — the render-time gate is the backstop today.
4. **The "Shorts" name collision** with `video-player.md`'s YouTube-embed "Shorts" is accepted as a known wart — this doc's Shorts are the native vertical feed; the YouTube-embed path stays a separate, still-open data-model question.
5. **Swipe container** = native CSS scroll-snap (no dep).
6. **The video fills the slide** (operator, 14.09.2026: "definitely some work to be done how shorts are being displayed, if video component needs some special treatment for these cases, + allowing the tik tok swiping to happen too") — the `immersive` layout prop on `<VideoPlayer>` (the video is `absolute inset-0 object-cover`, the `hls` source renders video-only with no control rack, no phone-width column); the desktop slide is a centered 9:16 column that fills the viewport height (the designed letterbox, the YouTube-Shorts shape); the active slide autoplays muted, off-screen slides pause; the swipe is the native scroll-snap + `ArrowUp`/`ArrowDown`/`PageUp`/`PageDown` keyboard nav.
7. **The sound toggle** (operator, 17.09.2026: "tik tok view looks great but muted default, should he a mute unmute speaker icon, no way to hear the video") — muted-by-default stays (the autoplay policy), but the lens gets the TikTok escape hatch: a speaker icon on the action rail (top item, above the heart) toggles a **screen-level** mute state (one tap un-mutes every short for the session — a module-level flag, not per-video, not persisted past the session); the `muted` seam on `<VideoPlayer immersive>` (default `true`) is the player side.
8. **The mobile lens is full-bleed — the bottom tab bar is hidden on it, and a back arrow is the exit** (operator, 18.09.2026: "on mobile, the bottom bar is blocking both adding a comment and share button … when you open comments it should hide the shorts bar always" + "an arrow that gets you out … brings you to feed"). The TikTok model, not a show/hide toggle: `Layout` hides the mobile bottom bar on the **lens** (`/shorts/:postId`) and drops the wrapper's `pb-16` (the video runs edge-to-edge); the lens renders a back arrow top-left over the video (`sticky top-4 left-4 z-30`, `ChevronLeft`, `aria-label="Back to feed"`) → `navigate('/feed')` (feed, not discover — the operator's call). The back arrow is a child of the swipe container, so slides are addressed by `slideEls()` (the `[data-testid^="short-slide-"]` children), never by raw `container.children` position (the button would shift every index by one and break the keyboard swipe + the active-slide observer + the deep-link scroll). **The wall (`/shorts`, no `:postId`) is NOT full-bleed** — it keeps the normal chrome (top bar + bottom nav + `pb-16`); only the lens is the immersive surface.
9. **The wall — `/shorts` opens on a responsive 9:16 video wall, not the lens** (operator, 29.09.2026: "the moment you visit though it looks like that [the wall], similar to how the video view works, you see the wall of video, click a video get into that youtube whats next view" + "4 tik tok dimension things across the whole screen" + "it responsively fills the space … doesnt have to be 4 rows"). The explore surface: a responsive grid of 9:16 vertical tiles (`repeat(auto-fill, minmax(max(160px, 25%), 1fr))` — capped at 4 columns, fewer as the width shrinks; the operator's 29.09.2026 follow-up on a 7-column wide-screen render: "should be 4 posts wide to match insta … and responsive, so if smaller, then less columns, way too many columns here") that shows the shorts at a glance; tapping a tile navigates to `/shorts/:postId` (the lens). The wall + the profile's content wall share the shape (a wall of vertical video, the new-Instagram / TikTok shape). The data is the same `readShortsFeed` (the wall is a view over the same filtered read, rendered as tiles).

## Reference

- The player it composes (one `<VideoPlayer>`, the 9:16 column, the deferred "immersive feed" note this fulfills): `video-player.md`
- The video experience spec (ratio policy, muted autoplay, hls.js-first): `../media/video-experience.md`
- The transcode worker (the optional verification hook): `../media/transcoding.md`, `../../../../api/app/v3/endpoints/media.py`
- The tag-filter idiom this reuses (`has(tags, …)`): `../../../../api/app/v3/services/clickhouse.py` (node-ad read)
- The flexible read (server-side tag filter, I3-safe): `../../sdk/api.md` (`w.query`)
- The visual bar (tokens, states, the screenshot test): `../../../strategy/design.md`
