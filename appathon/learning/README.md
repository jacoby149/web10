# web10 Learning

Small-step sheets to print, or to write on by hand on screen.

- [`math/`](math/README.md): numbers, adding and taking away
- [`reading/`](reading/README.md): letters, sounds and first sentences
- `sheets/`: the engine both use for choosing, writing, checking, printing and saving

The method, every level, decisions and roadmap are in the
[knowledge base](../../knowledge-base/learning/README.md). To add a level, follow
[this guide](../../knowledge-base/learning/adding-a-level.md).

```sh
bun run dev                    # http://127.0.0.1:5173/learning/
bunx vitest run learning
bunx playwright test e2e/learning.pw.ts e2e/math.pw.ts e2e/reading.pw.ts
BUILD_LEARNING=1 bun run build # not part of the default games.web10.app site
```
