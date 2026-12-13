# Appathon!

**Static prototype lab for AI-friendly web10 apps.** These demos explore apps
that an assistant can use for a person—not apps that the assistant has to
generate on demand.

## Demos

- **ChessHub** — a chess home spanning Lichess/Chess.com identities, grounded
  in a person's web10 Social identity.
- **MusicHub** — a later generality test for connecting music services to the
  existing web10 Social experience.
- **GamesHub** — a Steam-style game library and the games and streamers the
  person explicitly chooses to follow or share.
- **StreamHub** — a privacy-first way to keep or share selected viewing
  interests, with tact and explicit audience review.

## Run locally

No build or install step is required. From the repository root:

```sh
python3 -m http.server 4173 --directory "appathon!"
```

Then open `http://localhost:4173/`.

## Prototype boundaries

- All provider rows, games, tracks, and titles are labeled demo fixtures.
- No provider sign-in, account linking, API calls, web10 API calls, persistent
  user/provider data storage, or Social publishing is implemented. A theme
  preference may be stored locally; provider links open public homepages only.
- Each app's `assistant-contract.json` is an illustrative capability contract,
  not a live API, MCP server, or agreed web10 standard.
- StreamHub keeps the demo audience private by default. It does not infer
  viewing history or publish anything, and its review state is a local demo.

The goal of Appathon! is to test the human/assistant interaction and the
permission boundaries before choosing a real connector or assistant interface.
