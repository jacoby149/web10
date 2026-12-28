# web10 Ink

Medium-style long-form writing and publishing powered by your own web10 node (`https://ink.web10.app`). Zero `api/` changes (D60).

## How it works

- **Generic service:** articles live in `web10_ink_articles` (underscores, matching the node's ref parser).
- **Private drafts:** stored in the author's invite-only `{provider}/groups/users/{username}/web10-ink` group (created lazily on first save).
- **Publishing:** updates `status: 'published'` and attaches the article to `{provider}/groups/web10/discover`. Unpublishing detaches it from Discover (immediate revocation on API `6.56.1+`) and keeps the draft private.
- **Public reads & avatars:** Discover, Author mini-publications (`/?u=<username>`), and Story reader pages (`/?story=<docId>`) work signed out using token-free `POST /v3/query` calls, with a separate token-free `profile` + `prepare.face` read for Social display names and avatars.
- **URL state:** every view and filter lives in the query string (`?tab=discover|following|stories`, `?status=draft|published`, `?tag=`, `?q=`, `?story=`, `?u=`, `?write=new|<id>`).
- **Safe Markdown rendering:** both writer and reader use Tiptap/ProseMirror with `http`/`https`/`mailto` link filtering and zero `dangerouslySetInnerHTML`.

## Development

From `appathon/`:

```sh
bun install
bun run dev                  # open http://127.0.0.1:5173/ink/
bun run test                 # includes ink/src/model.test.ts + store.test.ts
APPATHON_E2E_PORT=4199 npx playwright test e2e/ink.pw.ts
```

## Build & deploy (`ink.web10.app`)

`ink/` stays excluded from the default `games.web10.app` build (`BUILD_INK=1 bun run build` includes it). To build and deploy the standalone Cloudflare Pages site:

```sh
bun run ink:site             # builds dist-sites/ink (~2 MB)
wrangler pages deploy dist-sites/ink --project-name web10-ink --branch dev
```

Create the `web10-ink` Cloudflare Pages project and attach `ink.web10.app` as its custom domain (following `ubuntu-deployment/CLOUDFLARE.md`).
