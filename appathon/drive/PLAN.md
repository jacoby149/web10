# web10 Drive: the plan

**Status, 25 December 2026: plan only.** Nothing here is built. The operator
locked in the product and simplified the collaboration model: **web10 Drive** is
a Google Drive-style home for all ArtCraft web apps (plus lightweight Notes and
Board). **One editor per file** to start — anyone with view access can
**Duplicate** their own copy. No merge screens, no revision DAGs, no parallel
draft conflicts.

## The idea

One **web10 Drive** with folders, search, sharing, Trash, and a **New** button
for every file type.

- **One editor per file.** Only the current editor can save changes to that
  file. Everyone else you share it with can **view, download, or Duplicate**.
- **Duplicate anytime.** Click **Make a copy** on any file (or any older
  version) to get your own editable copy, with a small `"Copied from ..."` note.
  You never overwrite someone else's work, and they never overwrite yours.
- **Hand off editing when needed.** The current editor can transfer editing to
  someone else (one click). There is still only ever one editor at a time.
- **Simple version history.** Every save keeps the previous version. Open
  **History** to preview an older save, **Restore** it as the latest, or
  **Make a copy** of it. No branches, no merge UI.
- **Trash.** Delete moves a file to Trash (soft delete) where it can be
  restored.

Opening Drive loads only the tiny Drive shell. Each editor downloads lazily
the first time you open a file of that type and stays cached after that.

## Why this beats complex collaboration for v1

- **Works for every file type identically** — Notes, Board, Sheets, Slides,
  PDFs, Photoshop-style images, 3D textures, CAD. You don't need a custom merge
  tool per app.
- **Fits web10 naturally** — sharing only needs viewer (`readAll`) access on a
  group; the single editor keeps write authority. Zero API changes.
- **No silent overwrites, no convoluted UX** — Drive + Edit + Share (view) +
  Duplicate + History + Trash. Everyone already understands that in 5 seconds.
- **Two tabs, same person:** warn politely if the file was saved in another tab
  after you opened it (offer **Save as copy** or **Replace**).

Multi-editor merging (like [Nothing Notes](https://github.com/jacoby149/note-taking-app))
and live co-editing (Yjs + WebRTC) stay parked in **Later** until real users
ask for them.

## Drive shell

- **Sidebar:** **New** (create any supported file type, New folder, Upload),
  **My Drive**, **Shared with me**, **Groups**, **Recent**, **Starred**, and
  **Trash**.
- **Main area:** breadcrumbs, folders, **List / Grid (Tiles)** toggle with real
  previews/thumbnails, search, type & group filter chips, sort (Recently
  updated, Name, Group A–Z), and URL-backed view state.
- **Details / History drawer:** opens beside any file — owner/editor, shared
  group, `"Copied from ..."` link if duplicated, simple linear list of saved
  versions, **Preview**, **Restore**, and **Make a copy**.
- **One shared editor bridge:** every ArtCraft web app plugs into the exact
  same separate-origin holder page (`?host=parent` messages: `:ready`, `:open`,
  `:save`, `:dirty`, `:failed`), so adding another Craft app is config + testing,
  not a rewrite of Drive.

## All apps in web10 Drive

Wave order keeps us shipping fast instead of trying to verify 16 alpha wasm
builds at once. Only the four apps in Wave 2 have been boot-tested locally so
far; Waves 3–4 are listed from `getartcraft.com` and still need individual
license, bridge, size, and real-file checks before turning on.

| App | Engine | License | Role / Wave | Stored format |
| --- | --- | --- | --- | --- |
| **Notes** | Markdown editor (MIT) | MIT | **Wave 1** — lightweight docs, instant open | Plain Markdown JSON |
| **Board** | Excalidraw | MIT | **Wave 1** (step 3) — diagrams & whiteboards | Excalidraw JSON |
| **Sheets** | GridCraft | MIT or Apache-2.0 | **Wave 2** (boot-tested) — spreadsheets | `.xlsx` asset |
| **Slides** | DeckCraft | MIT or Apache-2.0 | **Wave 2** (boot-tested) — presentations | `.deckcraft` / `.pptx` asset |
| **Docs** | WordCraft | MIT or Apache-2.0 | **Wave 2** (boot-tested) — Word docs | `.docx` asset |
| **PDF** | PdfCraft | MIT or Apache-2.0 | **Wave 2** (boot-tested) — PDF workbench | `.pdf` asset |
| **Images** | PhotoCraft | Verify per repo | **Wave 3** — raster image editor | Native / PNG / PSD asset |
| **Vectors** | VectorCraft | Verify per repo | **Wave 3** — vector illustration | Native / SVG asset |
| **Interface** | FigCraft | Verify per repo | **Wave 3** — UI design & prototyping | Native asset |
| **Layout** | DesignCraft | Verify per repo | **Wave 3** — page layout & publishing | Native asset |
| **Photos / RAW** | LightCraft | Verify per repo | **Wave 3** — photo library & RAW | Native / image asset |
| **Audio** | SoundCraft | Verify per repo | **Wave 4** — DAW / audio sessions | Native / audio asset |
| **Motion / VFX** | EffectCraft | Verify per repo | **Wave 4** — motion graphics | Native asset |
| **2D Animation** | AniCraft | Verify per repo | **Wave 4** — vector animation | Native asset |
| **3D Textures** | TextureCraft | Verify per repo | **Wave 4** — 3D texture painting | Native asset |
| **Materials** | MaterialCraft | Verify per repo | **Wave 4** — procedural materials | Native asset |
| **CAD** | CADCraft | Verify per repo | **Wave 4** — drafting & CAD | Native / DXF asset |
| **Craft Anything** | Craft Anything | Verify per repo | **Wave 4** — software exploration | Native asset |
| *Desktop-only* | FilmCraft, StencilCraft | Verify per repo | Upload/store/version + open in desktop launcher | No web build listed on `getartcraft.com` today |

## How files live on web10

Each file belongs to its single editor (`author_key`). Sharing attaches the
file (or its assets) to a web10 group whose members have **read-only** access
(`readAll`). Nobody else can edit your file unless you explicitly hand it off
(which creates a new copy owned by them or transfers via a group — start with
**Copy to them** or **Hand off** once step 2 confirms the cleanest flow).

| Service | Holds | Access |
| --- | --- | --- |
| `drive-files` | Title, folder, app type, starred, trashed, `copied_from`, latest version id | Editor writes; shared group reads |
| `drive-versions` | One immutable snapshot per save (light content JSON or pointer to asset) | Editor creates; shared group reads |
| `drive-assets` | One record per image or ArtCraft binary (`.xlsx`, `.deckcraft`, `.docx`, `.pdf`, etc.) | Editor creates; shared group reads |
| `drive-folders` | Folder name, parent folder, trashed | Editor writes; shared group reads |

A version record is tiny:

```json
{
  "format": "web10-drive-version",
  "version": 1,
  "file_id": "<stable file uuid>",
  "app": "note",
  "title": "Launch plan",
  "content": { "markdown": "..." },
  "asset_ref": null,
  "saved_at": "2026-12-25T12:00:00Z"
}
```

- **Duplicating** creates a brand-new `file_id` owned by whoever clicked
  **Make a copy**, sets `copied_from: { file_id, version_id, title }`, and
  copies the content (or references/re-uploads the asset under the new owner's
  media namespace — **important:** web10 only signs media URLs for the uploader).
- **Restoring** an older version saves a new `drive-versions` record with that
  content and points `drive-files` to it — nothing is deleted.
- **Drafts stay in the browser** until you hit Save (or leave with an explicit
  unsaved warning), so History stays clean instead of saving every keystroke.

## What we checked on ArtCraft's web builds

ArtCraft's official web builds, served from a plain static server on
25 December 2026 and opened in headless Chromium with WebGL:

| Build | Starts | Compressed wasm | Save reaches our page |
| --- | --- | --- | --- |
| GridCraft 0.20.0 | Yes | 14.4 MB | `.xlsx` bytes |
| DeckCraft 0.20.0 | Yes | 14.1 MB | `.deckcraft` bytes |
| WordCraft 0.22.0 | Yes | 45.8 MB | `.docx` bytes |
| PdfCraft 0.23.2 | Yes | 36.9 MB | Not tested |

- None logged an error or called another server while starting.
- GridCraft, DeckCraft, and WordCraft accept commands from the page (such as
  `text.insert`, `slide.new`, and `file.save`) and send saved bytes via
  `?host=parent` postMessage.
- At 375px they squeeze the desktop layout. DeckCraft's slide shrinks to a
  thumbnail. **They are not phone editors today.**
- WordCraft's hosting notes claim ~5 MB compressed; the actual file is 45.8 MB.
- Not tested yet: opening 20 real Office files each, Safari, Firefox, real
  phones, memory use.

## Keeping it safe

- **Editor builds never see a login.** ArtCraft's `?host=parent` hook only
  works from the same web address, where the editor could read a token. Put the
  editor and a tiny holder page on a separate origin with no login; the holder
  passes files to Drive and checks the sender of every message.
- Pin each ArtCraft build by version and SHA-256, host it ourselves, and block
  it from calling other servers. Do not commit the builds to git; a fetch script
  downloads and verifies them.
- Ship ArtCraft builds unmodified at first (their name and logo are not open
  source; any modified build must drop both). Keep license notices.
- Files are private until shared. State plainly that the node operator can read
  them (web10 is terms-controlled, D41, not end-to-end encrypted).
- Markdown rendering keeps HTML disabled and does not auto-load remote images.
- Limit file size, image size, and paste size. Treat every imported file as
  hostile.

## Build order

Each step is its own PR and must work before the next starts.

### 1. Drive shell + Notes, in this browser

- `appathon/office/core/` — simple file, folder, version, duplicate, trash, and
  restore store in browser storage; JSON export/import.
- `appathon/office/drive/` (and `office/index.html`) — Google Drive-style UI:
  sidebar (New, My Drive, Shared with me, Recent, Starred, Trash), breadcrumbs,
  folders, List/Tiles toggle, search, type filter chips, sort, URL-backed state.
- `appathon/office/notes/` — Markdown editor, simple linear History drawer
  (Preview, Restore, Make a copy), and Duplicate on any file.
- Include a one-click **Seed sample Drive** button so you can click around
  folders, shared read-only files, Duplicate, History, and Trash immediately.
- **Done when:** refresh keeps everything; Duplicate makes an independent copy
  with `"Copied from ..."`; History previews and restores older versions; Trash
  and Restore work; same-user two-tab save warns cleanly; unit/browser tests
  pass; desktop and 375px screenshots look great.

### 2. web10 backend

- Login, personal Drive + shared read-only groups, save/read `drive-files`,
  `drive-versions`, `drive-assets`, `drive-folders`.
- Duplicate copies bytes into the copier's own media namespace (or keeps JSON
  content directly) so they truly own their copy.
- **Done when:** a viewer can view, download, and Duplicate a shared file but
  is refused edits by the server; a stranger is refused reads; removed members
  lose access.
- **Needs the operator's yes:** the Appathon lane does not allow live web10
  reads or writes today.

### 3. Board (Excalidraw)

- Plug Excalidraw (MIT) into the same Drive shell, History, and Duplicate flow.
- Mermaid paste to editable shapes, PNG/SVG/JSON export, JSON import.
- **Done when:** Board creates, saves, duplicates, restores history, and shares
  read-only just like Notes.

### 4. Core ArtCraft office apps (GridCraft, DeckCraft, WordCraft, PdfCraft)

- One reusable separate-origin holder page and app-registry manifest (add an app
  by entry, version, SHA-256, file extensions, and MIME types).
- Fetch script downloads and SHA-256-verifies each pinned build without
  committing wasm files to git.
- Test first with 20 real files each for Sheets, Slides, and Docs. **If more
  than 2 lose data or look badly wrong, stop and rethink that editor.**
- Every save stores a new `drive-assets` record and `drive-versions` entry;
  Duplicate works identically.
- Phone view shows a clean summary/download/Duplicate card first and offers the
  full editor on larger screens.

### 5. Remaining ArtCraft web apps (Waves 3–4)

- Wave 3 (creative): PhotoCraft, VectorCraft, FigCraft, DesignCraft, LightCraft.
- Wave 4 (specialist): SoundCraft, EffectCraft, AniCraft, TextureCraft,
  MaterialCraft, CADCraft, Craft Anything.
- FilmCraft and StencilCraft stay upload/store/version + desktop-open links
  unless ArtCraft publishes web builds.
- **Gate per app before enabling its launcher:** verify its license files,
  confirm its `?host=parent` save/open bridge works with our holder page, record
  its compressed wasm size, and test opening + saving a real file.

### 6. Social and assistants

- Post a file card + picture to Social after preview and confirm.
- `assistant-contract.json` per app: an assistant reads files or creates a
  **duplicate draft** for the human to review (never silently overwrites).

### Later (only if users ask)

- **Multi-editor sharing & merges** (explicit compare/merge inspired by Nothing
  Notes) for teams that outgrow one editor + Duplicate.
- **Live co-editing (Yjs + WebRTC)** for Notes and Board.
- **Handoff / ownership transfer** polish (beyond Duplicate + archive).
- **TURN relay** for strict networks.

## Tests to have from the start

- **Store:** create, rename, move to folder, star, save version, restore old
  version, duplicate (with `copied_from` intact and independent edits), trash
  and restore, two-tab stale-save warning, bad import refused politely.
- **Access (step 2):** owner/editor, read-only viewer, stranger, removed member
  against a real local API.
- **Browser:** 375px and desktop, light and dark, URL state surviving refresh,
  sample Drive flow.
- **Weight:** opening Drive or Notes must never download Excalidraw or any
  ArtCraft wasm file.

## Known risks

| Risk | What we do |
| --- | --- |
| ArtCraft is alpha and changes fast | Pin builds, test 20 real files each, keep originals |
| ArtCraft is cramped on phones | Viewer/download/Duplicate card on 375px; full editor on larger screens |
| Duplicating big media files copies storage | Warn on size; deduplicate only if storage actually hurts |
| Same user edits in two tabs | Check last-saved version id before saving; offer Save as copy or Replace |
| A viewer already downloaded/duplicated a copy | Removing access stops future reads; say so when sharing |

## Questions for the operator

1. OK to let step 2 read and write real web10 data on a local node?
2. Should step 1 start with **Drive + Notes** and add **Board** in step 3, or
   start with **Drive + Board**?

Step 1 needs neither answered to start a browser-only prototype.
