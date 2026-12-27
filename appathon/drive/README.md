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

## Hosting

Not deployed, and left out of the normal Appathon build so it can't go live on
`games.web10.app` by accident. `BUILD_DRIVE=1 bun run build` includes it. It needs `drive.` and `craft.` addresses serving the same build,
the ArtCraft files (`DRIVE_BUNDLE_CRAFT=1` copies them into the build), and the
`/craft/` content policy from `vite-plugin.ts`. Addresses can be set with
`VITE_API_ORIGIN`, `VITE_AUTH_ORIGIN`, `VITE_CRAFT_ORIGIN`, `VITE_DRIVE_ORIGIN`
and `VITE_SOCIAL_ORIGIN`.
