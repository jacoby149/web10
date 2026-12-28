# web10 Drive

A Google Drive-style home for files you own on web10: Notes, Boards, and
[ArtCraft](https://getartcraft.com) editors for spreadsheets, slides, documents,
PDFs, vector art, CAD and video. What is left to do is in [PLAN.md](PLAN.md).

## How it works

- **One editor per file.** The owner saves; everyone else can view, download or
  **Make a copy**. There is no merging and no live co-editing.
- **Every save is kept.** History opens, restores or copies any older version.
  Saving over a newer version from another tab asks first.
- **Sharing** is by **web10 people search**, **your Social groups**, or by
  link for anyone. Both can be turned off immediately (6.56.1 revocation fix).
- **Post to Social** turns the link on and opens Social's composer with it. The
  person still presses Post. Social shows the file inside the post.

## On web10

No Drive-specific API exists. Drive uses two app-named services:

| Service | Holds |
| --- | --- |
| `drive_files` | Name, folder, type, star, trash, small preview, latest version |
| `drive_versions` | One record per save: text content, or a pointer to the uploaded file |

Files live in the owner's private `web10-drive` group. Sharing a file makes one
invite-only group for it and attaches the file and its versions. Viewers get
`readAll` only. Drive ignores versions not written by the file's owner, because
any member could attach one. The node operator can technically read stored files.

Turning sharing off relies on the 6.56.1 API fix. **Do not run Drive against an
older node:** there, someone with the link keeps access after it is turned off.

## Editors

ArtCraft builds run unmodified on a **separate address that never has a web10
login**, inside `holder.html`. The holder and Drive pass files by `postMessage`
and check the sender both ways. A content policy stops the builds from calling
other servers.

`src/registry.json` lists the editors that save to Drive. `src/studio.json` lists
tools that open in a tab and **do not** save to Drive. Both pin a version and
SHA-256. The builds are not in git: `bun run craft` downloads about 1 GB and
checks each one (`bun run craft gridcraft` for one). ArtCraft's code is MIT or
Apache-2.0; its name and logo are not open source, so a modified build must drop
both.

## Routes

Files live on categorical paths on `drive.web10.app` (`/docs/<id>`, `/sheets/<id>`,
`/slides/<id>`, `/notes/<id>`, `/boards/<id>`, `/pdf/<id>`, `/vector/<id>`,
`/cad/<id>`, `/video/<id>`, `/files/<id>`). Singular aliases (`/doc/<id>`,
`/sheet/<id>`, `/slide/<id>`, `/note/<id>`, `/board/<id>`) and legacy
`/?file=<id>` / `/drive/?file=<id>` links still work and canonicalize once the
file loads. `build-sites.mjs` rewrites `drive/index.html` asset refs to
root-absolute `/drive/` and `/assets/` paths with no top-level `404.html`, so
Cloudflare Pages serves deep links directly with HTTP 200.

## Export safety & Download as PDF

ArtCraft web builds send every download (Save, Save As, Export as PDF, Export
PNG/CSV/Markdown, Print) through the same `<craft>:save` message. `holder.ts`
classifies every incoming message with `src/format.ts` (`saveAs`, extension
mismatch, and magic bytes such as `%PDF-`, `PK`, and OLE headers): exports and
Save As copies to other formats emit `holder:exported` (direct download, never
overwriting the open file or cancelling a pending save). `CraftEditor.tsx` and
`DriveStore.save()` enforce the same format guards as defense in depth.

The **Download** menu offers **Download as PDF** across Drive apps: native PDF
export commands in Docs, Sheets, Slides, Vector, and CAD; a zero-dependency
single-page PDF generator (`src/pdf.ts`) for Boards and images; and a clean,
escaped print-to-PDF sheet for Notes (plus `@media print` styling).

## Embeds

`<category>/<id>?embed=1` (and legacy `?file=ID&embed=1`) is a small read-only view. Drive always uses it when framed,
so no page can disguise the Share or Delete buttons. It never loads an ArtCraft
editor: notes are shown in full, boards as a drawing, pictures and media
directly, and other types as their saved preview. Social frames only Drive's own
addresses (`marketing/shared/discover/src/DriveEmbed.tsx`).

## Run it

```sh
docker compose -f ../e2e/docker-compose.yml up -d --build   # a local web10
bun install && bun run craft
bun run dev -- --port 4174     # http://drive.localhost:4174/drive/
bun run test                   # unit tests
bun run test:drive             # browser tests against the local web10
```

The Social test also needs web10-social running, with its address in
`DRIVE_SOCIAL` and in Drive's `VITE_SOCIAL_ORIGIN`.

## Hosting (Cloudflare Pages & App Store)

Live on **Cloudflare Pages** as two strictly separate projects so unmodified
ArtCraft builds can never run on the origin that holds a web10 login:

| Project | Domain | Contents |
| --- | --- | --- |
| `web10-drive` | `https://drive.web10.app` | Drive itself (`/drive/` + `302` redirect from `/` preserving `?file=…`), icons, manifest, assistant contract, `wapi.js`, Excalidraw fonts. No `holder.html` or `/craft/`. |
| `web10-craft` | `https://craft.web10.app` | `drive/holder.html`, all 16 pinned ArtCraft builds, and `_worker.js` + `_routes.json` to reassemble the 11 `.wasm` files that exceed Cloudflare Pages' 25 MiB per-file limit (brotli-compressed parts under `/parts/`). No Drive login page. |

`drive/` stays excluded from the default `games.web10.app` build (`BUILD_DRIVE=1`
includes it). To rebuild and deploy both split sites:

```sh
bun run craft            # downloads + SHA-256 checks all 16 builds into .craft/
bun run drive:sites      # sharing OFF (safe before API 6.56.1 is on prod)
# DRIVE_SHARING=1 bun run drive:sites   # ONLY after API 6.56.1 is live on prod!
wrangler pages deploy dist-sites/drive --project-name web10-drive --branch main
wrangler pages deploy dist-sites/craft --project-name web10-craft --branch main
```

Key guardrails:

1. **Sharing safety switch (`VITE_DRIVE_SHARING`):** `build-sites.mjs` still
   defaults to **sharing OFF** (`VITE_DRIVE_SHARING=0`) so a fresh node without
   the **6.56.1** `read_document_by_id` revocation fix stays safe. Production
   `api.web10.app` received the targeted 6.56.1 backport on 27.12.2026, and
   `https://drive.web10.app` is deployed with **`DRIVE_SHARING=1`**. When off,
   Drive hides Share buttons and refuses `setLink` / `shareWith` calls.
2. **25 MiB Pages limit:** `build-sites.mjs` brotli-compresses and splits every
   ArtCraft file >25 MiB into 20 MiB chunks; `craft-worker.js` streams them back
   with `Content-Type: application/wasm`, `Content-Encoding: br`, `ETag`/304,
   and the `/craft/*` Content-Security-Policy (no R2 bucket required).
3. **App Store registration:** on `drive.web10.app` and `drive.dev.web10.app`,
   non-embedded loads send an anonymous `POST /v3/apps/register` with public
   metadata only (skipped on localhost, other hosts, and `?embed=1` frames).
   Approve it in Hub's **App Store Approvals** queue.

Addresses can be set with `VITE_API_ORIGIN`, `VITE_AUTH_ORIGIN`,
`VITE_CRAFT_ORIGIN`, `VITE_DRIVE_ORIGIN`, and `VITE_SOCIAL_ORIGIN`.

## Social integration

- **Drive → Social:** the Share dialog's **Post to Social** turns on link
  sharing (once `DRIVE_SHARING=1` is live) and opens
  `${SOCIAL_ORIGIN}/feed?compose=1&url=…`; the account menu includes
  **Open web10 Social**.
- **Social → Drive:** Social renders trusted Drive links (`drive.web10.app`,
  `drive.dev.web10.app`, and `drive.localhost` locally) as read-only
  `<DriveEmbed>` iframes. Set `DRIVE_URL` in `ubuntu-deployment` (passed as
  `VITE_DRIVE_URL` in `docker-compose.ecosystem.yml` and
  `marketing/web10-social/Dockerfile`) to show **Drive** in Social's desktop
  and mobile **More** menus; empty/unset hides it.
