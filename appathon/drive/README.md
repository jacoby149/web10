# web10 Drive

A Google Drive-style home for files you own on web10: Notes, Boards, and
[ArtCraft](https://getartcraft.com) editors for spreadsheets, slides, documents,
PDFs, vector art, CAD and video. What is left to do is in [PLAN.md](PLAN.md).

## How it works

- **One editor per file.** The owner saves; everyone else can view, download or
  **Make a copy**. There is no merging and no live co-editing.
- **Every save is kept.** History opens, restores or copies any older version.
  Saving over a newer version from another tab asks first.
- **Sharing** is by username, or by link for anyone. Both can be turned off.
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

## Embeds

`?file=ID&embed=1` is a small read-only view. Drive always uses it when framed,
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

Not deployed yet, and intentionally left out of the default Appathon build so it
can't go live on `games.web10.app` by accident. `BUILD_DRIVE=1 bun run build`
includes `/drive/` together with its `manifest.json`, icons (`icon.svg`,
`icon-192.png`, `icon-512.png`), and `assistant-contract.json`.

Before connecting Drive to Cloudflare Pages:

1. **API prerequisite:** the target web10 node must run the **6.56.1**
   `read_document_by_id` revocation fix, or turning off a shared link leaves old
   viewers with access.
2. **Two separate origins:** serve `drive.web10.app` (has login) and
   `craft.web10.app` (no login) as separate origins so unmodified ArtCraft
   builds can never hold a web10 token.
3. **Cloudflare Pages build:** root directory `appathon`, build command
   `BUILD_DRIVE=1 bun run build`, output directory `dist`. `appathon/_headers`
   already includes CORS/MIME rules for `/drive/*` assets and the `/craft/*`
   Content-Security-Policy (matching `craftCsp()` in `vite-plugin.ts`).
4. **ArtCraft binaries (~1 GB, not in git):** `bun run craft` downloads and
   SHA-256 checks them into `.craft/`. Because Cloudflare Pages limits single
   files to 25 MiB, serve large ArtCraft builds from Cloudflare R2 (or another
   static host) behind `craft.web10.app` with the `/craft/*` CSP header rather
   than bundling them directly with `DRIVE_BUNDLE_CRAFT=1`.
5. **App Store registration:** on `drive.web10.app` and `drive.dev.web10.app`,
   non-embedded loads send an anonymous `POST /v3/apps/register` with public
   metadata only (skipped on localhost, other hosts, and `?embed=1` frames).
   Approve it in Hub's **App Store Approvals** queue.

Addresses can be set with `VITE_API_ORIGIN`, `VITE_AUTH_ORIGIN`,
`VITE_CRAFT_ORIGIN`, `VITE_DRIVE_ORIGIN`, and `VITE_SOCIAL_ORIGIN`.

## Social integration

- **Drive → Social:** the Share dialog's **Post to Social** turns on link
  sharing and opens `${SOCIAL_ORIGIN}/feed?compose=1&url=…`; the account menu
  includes **Open web10 Social**.
- **Social → Drive:** Social renders trusted Drive links (`drive.web10.app`,
  `drive.dev.web10.app`, and `drive.localhost` locally) as read-only
  `<DriveEmbed>` iframes. Set `VITE_DRIVE_URL` in `web10-social` (for example
  `https://drive.web10.app/drive/` once live, or
  `http://drive.localhost:4174/drive/` locally) to expose the **Drive** link in
  Social's desktop and mobile **More** menus; it stays hidden by default so
  Social never links to an undeployed host.
