# web10 Learning

Small-step sheets to print, or to write on by hand on screen.

- [`math/`](math/README.md): numbers, adding and taking away
- [`reading/`](reading/README.md): letters, sounds and first sentences
- `sheets/`: what both use. `coach.ts` draws the front of the app, `record.ts` keeps results,
  `plan.ts` sets each one- or two-week plan, `stats.ts` works out progress, `cloud.ts` saves to web10,
  `cover.ts` draws the packet and answer book covers, and `app.ts` handles writing, checking and printing

The method, every level, decisions and roadmap are in the
[knowledge base](../../knowledge-base/learning/README.md). To add a level, follow
[this guide](../../knowledge-base/learning/adding-a-level.md).

```sh
bun run dev                    # http://127.0.0.1:5173/learning/
bunx vitest run learning
bunx playwright test e2e/learning.pw.ts e2e/math.pw.ts e2e/reading.pw.ts
WEB10_PORT=80 bun run test:stateful -g Learning # needs a local web10 node
BUILD_LEARNING=1 bun run build # not part of the default games.web10.app site
bun run learning:site          # standalone dist-sites/learning for learning.web10.app
```

Deploy to Cloudflare Pages (`web10-learning`, custom domain `learning.web10.app`):

```sh
wrangler pages deploy dist-sites/learning --project-name web10-learning --branch dev
```
