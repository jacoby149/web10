# Video Player — one shared surface for every video

The pipeline docs (`../media/transcoding.md`, `../media/streaming.md`) and the experience spec (`../media/video-experience.md`) decide what a video *is* on the wire: the ratio policy, the HLS renditions, the player's behavior (ABR, quality, speed, muted autoplay). This doc decides the one thing they do not: **how the web10-social client renders it.** Because that is where the slop was.

## The use case

A fan is scrolling. A video is in the stream. It should simply *be* — playing, in place, the way Reels and TikTok and Shorts do it — and it should not seize the screen and drag them out of the scroll. The creator posted a vertical clip; whether it appears in the feed, in Discover, or in a group, it should look like the same product. One video, one way of being rendered, everywhere it shows.

That is the whole goal. Everything below is in service of it.

## The problem: N copies, already drifting

The client did not have one way to render a video. It had several, copy-pasted, and they had already gone their separate ways:

| Copy | Where | Fit | Tap behavior |
|---|---|---|---|
| `MediaItem` video branch | Feed | `object-contain`, natural ratio | play/pause, **stops propagation** |
| `MediaVideo` | Discover grid | `object-cover`, uniform 16:9 | play/pause, **bubbles to the card → modal** |
| `PostMedia` | Groups | native `<controls>` | the browser's own player |

Three implementations of "an inline video you tap to play," and they disagreed on the one thing that matters: whether a tap on the video escapes to the card. Discover's did not stop propagation, so tapping the video both played it *and* opened the `PostLightbox` modal — the yank-out-of-the-scroll. The feed's copy had the fix; Discover's had drift; Groups had given up and used the browser's native controls.

The `HlsVideoPlayer` (the full control rack) was, to its credit, already shared between the feed and the lightbox. The slop was the *inline* path — the tap-to-play `<video>` — which is ninety percent of social video and which was triplicated.

## The rule

> **No surface owns a `<video>` element. Every surface composes `<VideoPlayer>`.**

That single rule is what kills the drift. A surface says *what* it wants — a source, a mode, a fit, a ratio — and does not say *how* the pixels get there. When the inline tap-to-play logic changes, it changes in one place, and every surface gets it at once.

## The component: two axes

`<VideoPlayer>` is factored along the two axes that actually vary. Not one mega-component with an `if` for everything, and not N copies — one thin component that picks a **source renderer** and a **control surface**, then delegates.

```mermaid
flowchart LR
    S["<VideoPlayer …/>"] -->|source| SRC{"source type"}
    SRC -->|hls| HR["HlsSource<br/>hls.js / native HLS"]
    SRC -->|file| FR["FileSource<br/>native &lt;video&gt;"]
    SRC -->|youtube| YR["YouTubeSource<br/>&lt;iframe&gt; — Shorts"]
    S -->|mode| MODE{"mode"}
    MODE -->|inline| IC["InlineControls<br/>muted · loop · tap-to-play"]
    MODE -->|full| FC["FullControls<br/>scrubber · quality · speed · fullscreen"]
```

**Axis 1 — `source`** (where the bytes come from), a discriminated union:

| `source` | Renderer | Notes |
|---|---|---|
| `{ type: 'hls', manifestUrl }` | `HlsSource` | hls.js first, native HLS the Safari fallback (the `video-experience.md` rule). Transcoded posts (D44). |
| `{ type: 'file', url }` | `FileSource` | a direct `<video src>`. Non-transcoded posts, the import path's MP4s. |
| `{ type: 'youtube', id }` | `YouTubeSource` | an `<iframe>`. **This is the Shorts path** — adding YouTube is a new source case, not a new component. |

**Axis 2 — `mode`** (how it presents):

| `mode` | Control surface | Behavior |
|---|---|---|
| `inline` | `InlineControls` | muted, loop, tap-to-play/pause, minimal overlay, duration badge. The feed / Discover / Groups behavior. |
| `full` | `FullControls` | the current `HlsVideoPlayer` rack: scrubber, quality, speed, volume, fullscreen. The lightbox / "watch" behavior. |

**The rack's visibility (auto-hide + pointer hold).** The `full` rack overlays the video (not a bar below it) and auto-hides ~2.5s after the video is playing + idle, so the feed stays media-forward; it returns on hover and stays up while paused. The hide must never fire while the pointer is **over the player** — the rack is held visible for as long as the pointer is in the frame, independent of the idle timer. The same auto-hide + pointer-hold governs the file path's rack (`InlineVideo`, 3.102.0): a direct-file video shows the identical rack while playing, so the hls and file paths are visually consistent.

**The rack is one designed surface, not a native `<select>`.** The speed + quality controls are a small `RackMenu` (an icon button + a popover of options), not a native `<select>` — the native select is OS-styled (a lopsided, non-token widget) and breaks the flagship bar. The rack is a single row: scrubber on top, then play/pause · mute · volume · time on the left and speed · quality · fullscreen on the right — no text labels, even spacing, token colors only. **The two menus carry distinct glyphs** (3.103.0): speed is a speedometer (`Gauge`), quality is a screen (`MonitorPlay`) — the old bug was both being `Gauge`, so a user saw two identical dials and couldn't tell "speed" from "resolution." **A mid-playback quality switch must not stall the video** (3.103.0): picking a level re-buffers the new rendition's segments, and if the current buffer drains before the new level's first segment lands the `<video>` stalls and never resumes on its own — the player nudges it (resume if it was playing + re-arm `hls.startLoad()` if `autoStartLoad` is disengaged).

Plus three layout props: `fit` (`contain` — never crops, letterboxes; `cover` — fills the frame, crops), `ratio` (or `width`/`height`), and `immersive` (default `false`). **The frame is full-bleed** (3.102.0): the player reserves the source ratio and the video fills the card width (`object-contain`) — a portrait clip is a tall full-width box, landscape is full-width 16:9. There is no phone-width column and no letterbox gutter: the black bars (for a portrait clip in a wide card) are the video's own background, not a `bg-elevated` frame. This is what makes a 9:16 clip on Discover look like the same product as one in the feed and on the marketing `/trending` page — full size, no borders.

**`maxWidth` — cap a portrait frame (3.103.0, the Discover cap 3.105.3).** Full-bleed is right for a wide, media-forward surface, but a 9:16 clip in a *bounded card* reserves a box ~1.78× the frame width tall — in the lightbox modal that's ~1.78× the viewport tall (clipped, the control rack stranded off-screen at its bottom), and in a card (the social Discover board, the marketing `/trending` wall) it dwarfs the card and buries the rack. A surface that owns a bounded frame passes `maxWidth` (e.g. `min(50vh, 100%)`) for a portrait clip (`width < height`); the player caps the frame to that width and centers it (`mx-auto`) in a full-width black letterbox, so the whole clip + the rack stay in view. The cap is width-based on purpose: for a portrait clip, capping the width is what forces the (taller) height to shrink into the frame. Landscape clips are never capped (only portrait is "too tall"). The lightbox (`PostLightbox`), the social Discover card (board + video view, 3.105.3 — "too big on desktop, make it consistent"), and the marketing `TrendingCard` all set it, so a 9:16 clip looks the same in every card surface; the following Feed leaves it unset (full-bleed). The pointer-hold handlers live on the player's outer box (not the capped frame), so reaching across the letterbox border never hides the rack mid-reach.

**`maxHeight` — the feed's portrait cap (3.34.0, restored on the hls path in 3.111.0).** The feed is a single-column stream, not a card wall — full-bleed is right, but a 9:16 clip at full card width is ~1.78× the card tall, which buries the control rack below the fold. The feed passes `maxHeight="60vh"`; for a portrait clip the player caps the frame's height and centers the shrunken frame (`mx-auto`) in the full-width black letterbox — the same shape the `maxWidth` cap produces (the feed's portrait video reads as the same product as the Discover card's). Landscape clips are unaffected: at full width they're already shorter than the cap, so the cap is a no-op. **The hls path used to drop the prop** (3.105.0's full-bleed redesign threaded `maxWidth` to `HlsVideoPlayer` but not `maxHeight`), so a transcoded portrait clip — the default for every upload — rendered as a giant full-width box while a raw (file-path) clip honored the cap. 3.111.0 threads it; the cap now holds on both source paths. **The centering is the load-bearing part, the letterbox is BLACK, and it now holds on every feed media surface, not just the hls video (3.217.1).** The cap only *bites* for a portrait frame (ratio < 1): the browser shrinks the frame's *width* to preserve the ratio under the height cap, so a left-aligned block would sit at the left edge with a gap on the right (the "not centered" look the operator flagged on a tall discover photo). The rule is therefore `heightCapped = (maxHeight set) && (ratio < 1) → mx-auto`, and it is applied in the four places a feed frame reserves its own ratio under the cap: the hls video (`HlsVideoPlayer`), the file video (`InlineVideo` — the latent twin; a raw portrait clip was left-aligned), the feed's single-image `MediaItem` (a tall photo — the "photobox"), and the shared `MediaCarousel` frame (a portrait first frame; an explicit landscape `ratio` like DiscoverCard's 16:9 is never affected). **The letterbox must be black, not the grey card (the operator: "it is not black on the sides of the photo, the photo is in a grey box"):** a capped portrait frame is centered inside a **full-width black wrapper** (`w-full bg-black`) — the same shape `HlsVideoPlayer` already has (its outer box is `bg-black` with the clip centered, so the video's bars are black). Centering the frame in the grey card alone leaves grey bars, which reads as "in a grey box," not a photobox. The black wrapper carries the `mx-auto` frame; a landscape frame (cap is a no-op) renders without the wrapper. **Feed + Discover are identical by construction:** the Discover board reuses the feed's `PostCard` (the reference renderer), which renders the same `MediaGrid → MediaItem` — so the photobox applies to both surfaces at once, no separate discover path to drift. The post lightbox is the exception by design — a detail surface whose portrait image is already `object-contain` centered in a full-width pane.

**`immersive` — the video fills the frame the surface gives it.** Off (the default), the player reserves its own box (the source's ratio, or the `ratio` prop) and the surface sizes it. On, the player takes the size of its parent frame and the `<video>` fills it (`absolute inset-0 w-full h-full object-cover`): no own aspect-ratio, no phone-width column, and — for the `hls` source — **video only, no control rack** (the scrubber/quality/speed/fullscreen rack is the `mode="full"`/lightbox surface; on an immersive slide it would collide with the overlay chrome the surface draws on top). The surface that owns the frame is `ShortsScreen` (the slide IS the 9:16 frame — see `shorts.md`); the prop is what lets the one shared player serve it without a second `<video>` implementation.

**The `muted` seam (3.111.0, the Shorts sound toggle).** Immersive is muted by default — the browser's autoplay policy requires it for the ambient loop. A surface that owns the sound choice passes `muted={false}` (the Shorts speaker icon, `shorts.md` decision #7): the `<video>` follows the prop on mount + on every flip (a toggle while paused takes effect on the next play). The non-immersive paths are untouched (the feed's mute follows play state, as before).

**The package is CSS-scanned by each app (3.111.0).** The shared package lives *outside* each app's directory (`marketing/shared/discover/` is a sibling of the two apps, reached only through the Vite alias), so Tailwind v4's automatic content detection never scans it — any class that appears *only* in the package (the rack's `inset-x-0`/`bottom-0` positioning, the gradient scrim, the `RackMenu` popover, the volume slider) is missing from a build that doesn't use it elsewhere. The symptom was surface-specific: the marketing `/trending` rack rendered unpositioned + invisible (its positioning classes were absent from that build), while the social app's rack landed (its own components happened to use the same classes) but shipped unstyled (no scrim, no hover, no popover). Each app's entry CSS carries an explicit `@source "../../shared/discover/src";` — the classes are generated in both builds, now and for every future class added to the package.

A surface is therefore a one-liner:

```
Feed:      <VideoPlayer source={hlsOrFile} mode="inline" fit="contain" />   (hls → mode="full")
Discover:  <VideoPlayer source={hlsOrFile} mode="inline" fit="contain" />   (hls → mode="full"; full-bleed, rack on both paths, 3.102.0)
Groups:    <VideoPlayer source={file}      mode="inline" fit="contain" />
Lightbox:  <VideoPlayer source={hlsOrFile} mode="full" />
Shorts:    <VideoPlayer source={hlsOrFile} mode="inline" fit="cover"  immersive />
```

## The two modalities (where, not how)

The modal question is orthogonal to the rendering question. *Where* a video is shown decides the modality; the `<VideoPlayer>` decides *how* it renders. The two compose:

```mermaid
flowchart TD
    V["a video post"] --> Ctx{"where is it shown?"}
    Ctx -->|"in a stream<br/>Feed / Discover / Groups"| Inline["INLINE modality<br/>&lt;VideoPlayer mode=inline&gt;<br/>plays in place, no modal"]
    Ctx -->|"in a gallery<br/>Profile grid / deep-link"| Modal["MODAL modality<br/>grid cell = static poster<br/>tap → lightbox, mode=full"]
```

- **Inline modality** — the surface is a *stream* (Feed, Discover, Groups). The video plays in place. No modal. Comments expand inline in the card (`CommentThread`, the feed's existing pattern), not in a lightbox.
- **Modal modality** — the surface is a *gallery* (the Profile grid, the deep-link). The grid cell is a static poster; tapping it opens the `PostLightbox`, which renders `<VideoPlayer mode="full">`. **The profile's lightbox navigates between the profile's posts** (operator, 29.09.2026: "instagram has those arrows on the side that go next next next, so on the profile should do that <> to go through posts when you are in a modal"): Instagram-style `<` `>` arrows on the backdrop (outside the panel) step through the profile's posts (wrapping), and `ArrowLeft`/`ArrowRight` do the same. The lightbox owns the modal; the profile owns the list + index (the `onPrevPost`/`onNextPost` seam swaps the `post` prop; the lightbox re-syncs its internal `currentPost` + media index on a prop change). **The post's own multi-frame media is a swipeable carousel, not just arrows** (operator, 01.10.2026: "on mobile swiping should let you go through the carousel of images on a post, not just tapping the arrows on the side"): the lightbox's media pane is a horizontal **scroll-snap strip** of the post's frames (the same native `snap-x snap-mandatory` idiom as the feed's `MediaCarousel`, no dep), so a **swipe** pages the frames on mobile, and the in-pane `<` `>` arrows + `ArrowLeft`/`ArrowRight` converge on the same `index` (the strip's `onScroll` is the source of truth; the arrows scroll the strip). With post nav present, the keyboard arrows step *posts*, not frames (the frame swipe is the touch path). A single frame is the same strip with one slide (no arrows/indicator). The Shorts lens does NOT get this (it is TikTok-style — vertical swipe only).

The deep-link (`/u/:username/p/:postId`) is the modal modality — it opens over the profile, so it stays a modal. Consistent.

The invariant that makes the inline modality feel right: **in `inline` mode, a tap on the video must never reach the card.** The card's job is navigation and comments; the video's job is playback. `stopPropagation` on the inline control surface, always. This is the bug Discover had and the feed already fixed — it becomes a property of the component, not a per-surface discipline.

## Trace: a 9:16 clip in Discover

1. The read carries the media doc's `transcoding_settings` plus a per-reader `manifest_url` (the 3.34.0 data-layer work).
2. `DiscoverCard` renders the single video through `DiscoverVideo` → `<VideoPlayer source={{type:'hls', manifestUrl}} mode="full" fit="contain">` (a direct-file clip takes `mode="inline"` instead — same rack, 3.102.0).
3. The player reserves the source ratio (9:16) and fills the card width (`object-contain`, full-bleed — no phone column, no letterbox gutter); the poster shows; the tall 9:16 box holds its place (no layout shift).
4. The fan taps: it plays muted and looping, in place; the control rack (scrubber · play/pause · mute · time · speed · quality · fullscreen) reveals on hover and auto-hides while playing + idle. Tapping again pauses. The tap never reaches the card.
5. The fan taps the comment count: `CommentThread` drops open below the media, inline. No modal, no yank. The scroll is intact.

## Surface map

| Surface | Source | Mode | Fit | Ratio | Modality |
|---|---|---|---|---|---|
| Feed | hls \| file | inline (hls = full) | contain | natural (≤60vh), full-bleed | inline |
| Discover grid | hls \| file | inline (hls = full) | contain | natural; **portrait capped** (`maxWidth`, 3.105.3) | inline |
| Discover / trending "Video" view | hls \| file | inline (hls = full) | contain | natural; **portrait capped** (`maxWidth`, 3.105.3) | inline |
| **Home wall tile (the hover preview)** | hls \| file | **hover** (poster at rest, muted autoplay on hover; **touch-dwell** on a phone — 3.203.0) | cover | **16:9** (the tile) | **hover / dwell** (the `HomeCard` thumbnail) |
| Marketing `/trending` card | hls \| file | inline (hls = full) | contain | natural; **portrait capped** (`maxWidth`, 3.103.0) | inline |
| Groups | file | inline | contain | natural | inline |
| Profile grid cell | — (static poster) | — | — | — | modal (cell → lightbox) |
| Lightbox / deep-link | hls \| file | full | contain | natural; **portrait capped** (`maxWidth`, 3.103.0) | modal |
| Shorts slide | hls \| file | inline | cover | the slide's frame (9:16, `immersive`) | immersive (the swipe surface, `shorts.md`) |

**The hover preview (the `HomeCard`'s 16:9 tile, 3.164.0; the no-gray + progress bar + audible-unmute pass, 3.165.1; the overlay + seekable-scrubber + no-new-tab pass, 3.166.3; the live time-lapse badge, 3.166.4; the touch-dwell preview, 3.203.0).** The Home wall's tile is the one surface that plays on *hover*, not tap — the YouTube home behavior (the operator, 25.09.2026: "when you hover on youtube, the video starts playing … even has that nice audio icon in the top right to toggle volume"). The shared `HoverVideo` (`@web10/discover`) renders the tile's poster at rest; when the pointer **enters** (a hover-capable device) the video starts playing **muted** (the autoplay policy), `object-cover` in the same 16:9 frame, and a **speaker icon (top-right)** toggles the sound (the user's explicit gesture, so un-muted playback is allowed). A **scrubber** (a thin track along the bottom of the tile) tracks the preview's position and is **click-to-seek** — a click anywhere on the track jumps to that position (the YouTube home behavior — the operator, 25.09.2026: "on youtube there is a progress bar in the little thing"; 25.09.2026 follow-up: "cant change the position of the video by clicking different spots on the bar"). When the pointer **leaves**, playback stops and the poster returns. **On a touch device the same preview runs on a scroll dwell** (the mobile analog of hover — the operator, 30.09.2026: "youtube mobile all the other mobile experiences have a phone version of hovering over and the video starting, then it stays played, then detects again a little later") — see the touch-dwell paragraph below. The source follows the same rule as every other surface (`sourceFromMedia`: transcoded → hls.js, else the direct file) and attaches **lazily on first preview** (hover or dwell) — a wall of cards does not mint/attach N players at rest. The frame is **inert to the pointer**: the card's `<a>` (the post's permalink) owns the click — hovering/dwelling plays, clicking navigates. A failed attach (an undecodable codec, an expired sig) degrades to the poster; the tile still works as a link. The play affordance + the duration badge are `pointer-events-none` (decorative) so they never sit over the `HoverVideo` and steal its `mouseenter`.

**The touch-dwell preview (the mobile analog of hover, 3.203.0).** A phone never fires `mouseenter`, so the pointer path is dead on touch; the YouTube mobile behavior instead is a **scroll dwell**: the preview plays when the finger **stops** over a tile, keeps playing while the tile stays in view + the finger is idle, and stops the moment the user scrolls away (and re-arms on the next dwell — "it stays played, then detects again a little later"). The mechanism (all in the shared `HoverVideo`, one preview machine, two input paths — the pointer's `mouseenter`/`mouseleave` and the touch dwell both feed the same `hovered` value, computed at render time as `pointerHover || (isTouch && inView && dwell)`, so the play/pause effect, the lazy attach, the `playing`-gated reveal, the scrubber, and the speaker toggle are shared): (1) **`isTouch`** — `matchMedia('(hover: none) and (pointer: coarse)')` (jsdom-safe: no `matchMedia` → false → the desktop path); (2) **`inView`** — an IntersectionObserver on the tile's frame, eligible at **≥60% visible** (thresholds `[0, 0.25, 0.6, 1]`); (3) **`dwell`** — a **module-level coordinator** shared by every tile on the page: each tile registers with its element + win/lose callbacks and reports its visibility ratio; a global `scroll`/`touchmove`/`resize` listener (the "the finger moved" signal) cancels the current preview **immediately** and arms a **300ms** dwell timer (the "the finger stopped" signal); on fire, the coordinator **elects the most visible eligible tile** — at most **one** preview plays at a time, so a wall of cards scrolling by does not mint N live previews; a winner scrolled below the threshold loses immediately (no dwell wait); the timer + listeners are created lazily on first registration and torn down when the last tile unmounts. **The anti-pattern it rejects:** a derived-state effect (`useEffect → setHovered`) — a state update from an effect is an extra render hop that the play/pause effect must not depend on (under fake timers the re-render lands a commit later than the effect chain expects, and the play never fires); the derived value is computed at render time instead. **Tests:** `hoverVideo.test.tsx` (the touch-dwell block: a dwell starts the muted preview; it stays live while in view + idle; scrolling away stops it + the next dwell re-arms; a <60%-visible tile never plays; one-at-a-time election hands the win to the most visible tile; a touch device at rest keeps the static thumbnail — no autoplay on load; the pointer path is untouched on a hover-capable device). The setup.ts `MockIntersectionObserver` records `observed` per instance so a test fires a specific tile's observer.

**The reveal is keyed to `playing`, not `canplay` (the no-gray fix, 3.165.1).** The video fades in only once it is actually **playing** (frames on screen) — `canplay` fires *before* the first frame renders (notably for HLS), so keying the crossfade to it left a gray/black tile (the operator, 25.09.2026: "the vid goes gray"). The poster stays as the backdrop the whole time, so the tile never flashes: at rest and while the source loads the poster is the visible face, and the video crossfades in over it the moment frames are on screen. Un-muting is **audible** (the operator: "no volume") — toggling the speaker raises `volume` to `0.8` if it was at zero, so the un-muted preview is actually heard, not just un-muted at zero volume.

**The video overlays the poster (both `absolute inset-0`) — the "audio plays but the image stays the thumbnail" fix (3.166.3).** The poster `<img>` and the `<video>` must occupy the **same box** (stacked), not flow one below the other. Both are `absolute inset-0` inside the tile: the poster is the backdrop, the video fades in over it. A flow layout (both in normal flow) pushed the video **off-screen below the poster** — the audio played but the visible image stayed the thumbnail (the operator, 25.09.2026: "the image is not greyed out anymore yay! but only hearing the audio progressing, the image is just the thumbnail"). The `playing`-gated reveal (above) is what fades the overlay in; the `absolute inset-0` is what makes the overlay land on the poster instead of below it.

**The controls cancel the card link (3.166.3).** The speaker toggle + the scrubber are **controls, not the card link**. Each carries `stopPropagation` (stops the React handler bubbling to the `<a>`) **and** `preventDefault` (cancels the browser's native anchor-follow). `stopPropagation` alone is not enough — it stops React bubbling but does **not** cancel the default navigation, so a click on the speaker opened the post in a new tab (the operator, 25.09.2026: "when i click the audio button, it activates the link opening a new tab, the controls buttons shouldnt activate new tab"). The scrubber's click also `preventDefault`s, so seeking never navigates.

**The poster is a backdrop `<img>`, and the video reveals on `playing` — the no-grey-box rule for EVERY player (3.165.1, generalized to the feed/discover/profile players in 3.199.0).** The "vid goes gray" disease is not specific to the hover preview: any `<video>` that has to fetch a source before its first frame (notably HLS — the manifest → variant → first-segment chain) paints the element's background (black) for the whole load, and the `<video poster>` attribute only covers it *after the poster image itself finishes loading*. So a poster set only as the `poster` attribute over a `bg-black` container reads as a grey/black box for ~5s. The fix is the same idiom `HoverVideo` shipped (3.165.1/3.166.3), now the rule for **every** custom-rack player (`HlsVideoPlayer`, `InlineVideo`, `ImmersiveHls`): (1) the poster is a **real `<img>` backdrop** (`absolute inset-0`, `object-contain`/`object-cover` to match the video's fit) that loads independently of the video and shows FIRST — the frame is the thumbnail, not a void; (2) the `<video>` overlays the **same box** (`absolute inset-0`, stacked — never flowed below the poster) and is revealed only once it has actually **played** (the `playing` event, NOT `canplay`, which fires before the first frame renders); (3) the reveal is a **latch** — once set it never clears, so a paused video keeps its current frame instead of snapping back to the poster. The `<video poster>` attribute is **never the visible face** on these players — the backdrop `<img>` is (the element stays opacity-0 until it has played) — but the rack players carry it too now (6.37.20): the attribute is the seam the phone's system media controls read for their artwork. The feed's Media Session takes `element.poster` as the session artwork (`music-listening.md`), so a feed video that owns the controls shows its thumbnail instead of the OS app-icon fallback (the 07.12.2026 operator symptom: the system controls showed the keys icon for a playing feed video — "in the feed, videos, should have a thumbnail on their play pause too"). A video with no thumbnail gets no artwork entry (the OS fallback), never a broken URL. `NativeVideo` (the file + `mode="full"` lightbox path, native `<controls>`) is the one exception where the attribute is ALSO the visible face: the browser manages the poster→video transition there and the native controls own the surface.

**The duration badge is a live time-lapse, not a frozen length (3.166.4).** The `HomeCard`'s bottom-right badge is the clip's **total** length at rest, but while the hover preview plays it is a **live clock** — it counts up the **elapsed** position as the preview plays, and returns to the total when the pointer leaves (the YouTube home behavior — the operator, 28.09.2026: "time lapsed in the video doesnt update, stuck at the length of the video throught the whole thing"). The mechanism: `HoverVideo` surfaces the preview's live position to its parent through two optional callbacks — `onTime(current, duration)` (fired from the `timeupdate` / `loadedmetadata` / `durationchange` listeners, reporting the element's raw values since the React state updates are async) and `onPlayingChange(playing)` (fired from the `playing` / `pause` listeners); the callbacks are kept in refs so the empty-deps listener effect always calls the latest closure. `HomeCard` lifts that into `liveCurrent` + `previewPlaying` and renders the badge as `previewPlaying ? formatDuration(liveCurrent) : formatDuration(media.duration_seconds)`.

**The control rack is on every inline video, both source paths** (3.102.0): the hls path (`HlsVideoPlayer`) and the file path (`InlineVideo`) render the same overlaid rack (scrubber · play/pause · mute · volume · time · speed · quality · fullscreen), auto-hiding while playing + idle. The file path's rack appears while playing (the tap-to-play surface reveals it); the hls path's is visible on mount + hover. This is the "both have video controls" consistency — a discover video looks and behaves the same whether it's transcoded (hls) or a direct file, and the same on web10-social and the marketing `/trending` page (one shared card).

## What this is not

- **Not a rewrite of the player.** `HlsVideoPlayer` is kept as-is and is the `hls` source renderer — `<VideoPlayer>` delegates to it for transcoded video (it is the full-rack implementation). The behavior is preserved; only *when* it's used moves (the surface says `source={{type:'hls'}}`, the component picks the player).
- **Not the immersive vertical feed.** The full-screen swipe-between-posts surface is specified in `shorts.md` — it composes the same `<VideoPlayer mode="inline">`, and the swipe container is its own thing.
- **Not a change to the node.** The ratio policy, the renditions, the manifest minting — all untouched. This is client-side only.

## Open questions

### Long-form social playback renewal

Feed/group cards, repost embeds, the profile lightbox and watch page scope nested
players through `PostMediaRenewal`: a fresh read of the original post and exact
media ID. A film-plus-image carousel uses completed HLS, not a forced direct-file
source; its HLS rack fills the reserved carousel frame and remains tap-to-play.
During active playback, the current signature's
unsigned `exp`/`iat` metadata schedules a read shortly before expiry; this metadata
grants no authority. A segment HTTP 403 (or native media error) can also trigger
one recovery, with a 30-second guard against repeatedly denied replacements.
Missing, removed, denied or unchanged media stops playback rather than borrowing
another video or extending the existing signature. Renewal reads omit the watch
delivery label, avoiding an extra labelled impression just for refreshing URLs.

Replacement preserves position and current seek/speed/quality intent. Paused videos
do not proactively renew; resuming checks expiry. Source disposal and auth-session
generation changes invalidate pending installation/restoration. Native pause
events win over auto-resume; conservatively, a browser-generated replacement pause
may require pressing Play. Native Safari continuity remains an acceptance gate.
Shorts, hover previews, ads and marketing do not receive the social renewal
provider. The node's read and manifest gates, token lifetimes and signature
verification are unchanged. Bounded evidence and remaining gates:
[`watch-hls-renewal.md`](../../../security/scans/2026-11/watch-hls-renewal.md).

Decided and built: the two modalities; the one-component / two-axes shape; the inline `stopPropagation` invariant; the Discover fix (inline video plus inline `CommentThread`, no lightbox); the Discover YouTube view (web10 video posts render inline in the 16:9 tile — the TikTok/Shorts wall, no lightbox); Groups (unified to `<VideoPlayer mode="inline">`); **multi-media posts** (the shared `MediaCarousel` — a fixed frame + scroll-snap strip of all the post's media + a `1/N` position indicator where the old dead count badge was; video slides render through `<VideoPlayer fill>`, image slides through `<img>`; composed by both the feed's `MediaGrid` and Discover's card).

Still open:

- **Real YouTube embeds (Shorts)** — the `youtube` source case (an `<iframe>`) is wired into `<VideoPlayer>` but no surface uses it yet. Landing it is a data-model question first (how a post references an external YouTube id) before a rendering one.

## Reference

- The player *spec* (ABR, quality, speed, muted autoplay, hls.js-first, the ratio policy): `../media/video-experience.md`
- The model + document shape (`transcoding_settings`, variants): `../media/transcoding-foundation.md`
- The visual bar (tokens, states, the screenshot test): `../../../strategy/design.md`
- The current full-rack implementation (becomes `FullControls`): `../../../../marketing/web10-social/src/components/Feed/HlsVideoPlayer.tsx`
- The inline comment pattern the inline modality reuses: `../../../../marketing/web10-social/src/components/Feed/CommentThread.tsx`
- The shared multi-media carousel: `../../../../marketing/web10-social/src/components/Feed/MediaCarousel.tsx`
