# AI-Friendly Web10 Apps — an exploratory concept

**Status — 12 December 2026:** The working hypothesis has shifted from Muse
generating apps to web10 apps being designed for AI assistants to use on a
person's behalf. ChessHub, MusicHub, StreamHub, and GamesHub are Appathon
examples. This is not a settled product decision, implementation plan, authorization for an assistant to access
provider accounts or act as a user, or approval to host, deploy, or publish apps.

## The human goal

Someone plays chess across more than one service and wants one little chess
home that brings those identities and games together. They want an AI assistant
to use that app for them—within clear permissions—and want it to feel like
their web10 identity, not a new anonymous chess silo. They can share selected
games into their web10 community.

For example: “Muse, use ChessHub to connect my Lichess and Chess.com accounts,
use my web10 Social profile picture, gather my games, and prepare a game for me
to post to Social.” The operator's phrase
“multiple Chess.com apps” is interpreted here as multiple Chess.com accounts
or handles; confirm that before implementation.

The app is the instrument, not the vault. An app can change or go away; the
person's records remain in their own web10 data and can be read by another
authorized web10 app.

## The product hypothesis

The primary hypothesis is that **web10 apps should be built to work well for
AI assistants as users**. An assistant such as Muse can understand an app's
documented capabilities, act for a person through that app's supported
interfaces, and use only the authority the person approved. **ChessHub** is the
worked example: a small chess home that connects permitted external identities
and game data with the person's web10 Social identity and can prepare a selected
game for sharing.

Web10 supplies generic identity, permission, and data primitives; app
developers build assistant-friendly products on top; Muse is one of the users
of those products; and Social supplies community and distribution. The
interoperability value is the bridge among them—not just an imported PGN or a
Chess.com link in a post. ChessHub is not a new chess server: playing and
accounts remain with their providers, while the person's web10 identity and
selected chess data can meet in one replaceable app.

## The larger ambition: assistants become capable users

The exciting claim is not that every user must learn software engineering or
have an AI generate a new codebase. It is that the apps on a social platform
can be intentionally understandable and operable by both humans and AI
assistants. A person asks Muse to do something useful inside ChessHub,
MusicHub, StreamHub, or GamesHub; the app provides a reliable path for the
assistant to act as that person.

That would make web10 more than a social platform with a fixed menu of
features. People and organizations could choose apps that fit their data and
communities, while assistants help them use those apps across service
boundaries. The user's identity and data stay with web10; apps remain
replaceable. App generation may still be a useful developer tool, but it is
not the core product hypothesis in this revision.

“AI-friendly” must mean more than adding a chatbot or exposing a generic CRUD
endpoint. The app must document what an assistant can do, present structured
capabilities and errors, keep actions attributable to the person, and make
consequential writes and public posts reviewable. The org-to-org strategy
remains the current GTM; assistants using apps do not decide who the first
customer is.

## One end-to-end example

1. **Choose the app.** ChessHub is an app built and maintained for people and
   assistants. Muse doesn't need to generate its code; it needs to understand
   the app's supported actions and how to use them.
2. **Read the assistant contract.** Muse reads human- and machine-readable
   guidance describing account linking, available data, permissions, expected
   results, and failure states. The exact contract (SDK/API, tool interface,
   browser interaction, or a combination) remains open.
3. **Plan and authorize.** The user asks Muse to connect one Lichess identity
   and potentially multiple Chess.com accounts. Muse distinguishes selecting a
   public profile from proving account control, explains what data is
   available, and gets authorization before acting. Use documented APIs or
   user-provided exports; do not scrape around provider restrictions. The
   [Lichess API](https://lichess.org/api) and Chess.com's
   [Published-Data API](https://support.chess.com/en/articles/9650547-what-is-the-pubapi-and-how-do-i-use-it)
   have different capabilities; Chess.com's API is read-only and covers public
   data. A displayed handle is not proof of account ownership.
4. **Use web10 identity and data.** ChessHub reads the user's authorized
   Social identity/profile picture and preserves separate, provider-qualified
   chess identities. It stores permitted game records in the user's
   app-named service—for example, `chess-games`—with provider/account/game
   provenance. Imported data is not independently verified. Profile-picture
   access does not imply permission to copy posts, follows, or the group graph.
5. **Prepare a consequential action.** Muse can ask ChessHub to prepare a
   replayable game card or draft a Social post. The user sees the target and
   visibility and confirms before the post is published. Connecting accounts
   or importing games does not publish an archive.
6. **Preserve agency.** The app records which assistant/client acted and for
   whom, the user can revoke access or disconnect a source, and the data stays
   usable by another authorized app if ChessHub or Muse changes.

## Who does what

| Part | Responsibility |
|---|---|
| **Muse / AI assistant** | Understand the user's request and app contract; explain planned reads/writes; act only through supported, authorized app interfaces; return results and errors clearly; ask before consequential writes or public posts. |
| **App developer / maintainer** | Build a human-usable app with documented assistant capabilities, predictable inputs/results, permission explanations, and tests for agent and human paths. Keep the app maintained and its capabilities versioned. |
| **Web10 node** | Enforce identity, current app permissions, and access to user documents through existing generic primitives. Keep records usable independently of the app or assistant. |
| **Source provider** | Define what can be read, exported, or authorized. Each provider has its own compliant source contract; web10 does not acquire rights by importing a URL. |
| **Web10 Social** | Let the person publish a selected public artifact and render it safely for readers, with a useful fallback when rich rendering is unavailable. |

## What exists, and what remains a proposal

This concept has real foundations in the repo, but the assistant-friendly app
contract itself is not defined:

- **Generic web10 apps and data access exist.** Apps are URL-based clients using
  the web10 SDK; the App Store can list apps, and the node's service/document
  model stays generic. The App Store does not yet define how an assistant
  discovers an app's capabilities. See
  [`app-store/overview.md`](../web10-v3/app-store/overview.md) and
  [`sdk/api.md`](../web10-v3/sdk/api.md).
- **Appathon now has a static TypeScript/Vite suite.** [`appathon/`](../../appathon/README.md)
  organizes games, hubs, and shared code. ChessHub, MusicHub, StreamHub,
  GamesHub, and TorahHub remain fixture-based prototypes; Bubble Shooter is a
  local game, and Snake links to the existing live web10 demo. The shared
  Social-context interface has a fixture picker for explicitly selected
  profile/people/group metadata, but no live adapter. No provider connection,
  web10 account read/write, or Social post is implemented in this suite. These
  pages test human/assistant affordances and boundaries, not a live agent
  integration or the standard app contract.
- **Browser apps and delegated OAuth are distinct paths.** A user-opened web10
  app can use the normal browser sign-in/SDK flow. D92 and
  [`auth/oauth.md`](../web10-v3/auth/oauth.md) describe Muse as an external
  client when the assistant or its backend acts without the user's browser.
  OAuth client registration is currently operator-managed; v1 ignores
  requested scopes and access follows the user's existing app contracts and
  group permissions. That is not yet a safe, self-service permission model
  for assistant clients or unattended agent actions.
- **AI-assisted migration is the chosen direction, not a node bulk-import
  pipeline.** D95 retired the bespoke importer and says an assistant can help
  move material over. It does not define a general app-facing action contract,
  authorize a new node importer, or promise that every provider exposes
  private data.
- **Social has bounded third-party unfurls, not an open app-embed standard.**
  Its current link embeds use provider-specific checks and a two-sided iframe
  allowlist. See [`social/link-unfurl.md`](../web10-v3/social/link-unfurl.md).
  Arbitrary generated app URLs must not become trusted iframes by default.
- **Web10 Social already has a native Music experience.** It plays web10 music
  posts, browses public web10 playlists, and keeps live bookmarks. Spotify and
  SoundCloud URLs can render provider players through link unfurling. Those
  features do not connect external music accounts or import their libraries;
  MusicHub must solve that distinct problem rather than duplicate the existing
  listening surface. See
  [`music-social-library.md`](./music-social-library.md),
  [`social/music.md`](../web10-v3/social/music.md), and the unfurl contract above.

The assistant-facing app description/tool contract, permission model,
provider connectors, and reusable Social embed contract are **proposals**.
This note grants no access to source accounts, app repositories, deployment,
or production.

## Non-negotiable boundaries

- **Keep the node generic (D60).** Chess schemas and rendering belong to the
  app and Social client. Do not add Chess.com/Lichess tables, routes, or
  concepts to `api/`.
- **Keep the two credential paths separate.** The user-opened browser app can
  use the existing web10 browser sign-in and origin-based app contract. If
  Muse's backend must act without the browser, the documented OAuth
  authorization-code exchange uses a client secret and is designed for a
  backend client; a public JavaScript bundle cannot safely hold that secret.
  Keep the secret in a trusted backend and honor the current app contract
  checks. D92 v1 ignores requested OAuth scopes, so unattended agent writes
  need an explicit permission decision before they are treated as narrowly
  scoped. Do not invent a broker or broaden an app's grants as a shortcut.
- **Treat the assistant as a user, not a code-execution escape hatch.** It
  should call documented app actions under the user's identity, not gain shell,
  hosting, repository, or production credentials merely to complete a task.
  If code generation becomes a separate feature, it needs its own sandbox,
  review, deployment, and maintenance design.
- **Separate source permission, web10 permission, and public publication.**
  Connecting a provider does not authorize writes to web10; importing does
  not authorize publishing; and permission to create a private record is not
  permission to post it publicly. Show the proposed action at each boundary.
- **Keep provenance and failure honest.** Preserve source references and
  distinguish a copied/imported record from a verified result. A blocked,
  missing, or private source should stop cleanly rather than trigger scraping
  or fabricated data.
- **Keep the app replaceable.** Avoid making the only copy of the data live in
  Muse's memory, a generated app's server, or a provider-specific embed.

These are product requirements for future design work, not a security review
or a claim that the current delegation flow meets every assistant-use need.

## A bounded proof, if the concept is promoted

The first proof should test whether an assistant can use a well-described
ChessHub app safely, not whether Muse can generate a codebase:

1. A developer prepares a small ChessHub test app with human UI, an
   assistant-readable capability guide, and a supported action interface.
   Muse uses it; Muse does not write or deploy the app.
2. Muse reads the app contract, describes the planned account/data actions,
   then asks permission. The test covers one Lichess identity and at least two
   Chess.com public handles (interpreting “multiple Chess.com apps” as
   multiple accounts/handles). Mark them as public profiles unless an
   approved flow proves account control.
3. ChessHub reads the authorized user's web10 Social identity/profile image
   and displays it alongside distinct, provider-qualified chess identities.
4. Muse retrieves sample games through permitted source paths and asks
   ChessHub to store them in the user's `chess-games` service with
   provider/account/game provenance. Test second-user denial, revocation, and
   disconnect. If Muse acts as a delegated client rather than through the
   user's browser session, verify its specific authorization path separately.
5. Muse asks ChessHub to prepare a share draft; the user reviews and confirms
   publication. Social renders a safe replay with a plain-link fallback. The
   user can export records and use them without Muse or ChessHub.

Passing this proof would show that the pieces compose for one use case. It
would **not** prove demand, a standard assistant interface, account ownership
when only public handles were used, private Chess.com access, broad Social
embed compatibility, or the need for code-generation features.

## Second candidate: MusicHub (a generality test, not the first proof)

Another app an assistant could use is **MusicHub**: connect the user's Spotify,
SoundCloud, Apple Music, and YouTube Music accounts; bring the allowed
identities and music data into one small web10 app; use the user's web10 Social
profile identity; and share selected tracks or playlists back to Social. This
would test whether assistant-friendly apps generalize beyond chess.

The distinction matters because web10 Social already has its own Music feed and
playlist behavior, while link unfurls can already show some external provider
players. MusicHub is only compelling if it adds a user-owned, cross-provider
view and Social bridge that those features do not provide—not another music
player with four logos. Each provider's APIs, OAuth scopes, export options,
available history, and permission to cache or republish data must be checked
separately. Do not assume equivalent access across all four providers or
import a complete library by default.

MusicHub is a candidate for a later generality test, not an expansion of the
first ChessHub proof or an authorized implementation task. Its value should be
tested against the existing Music experience before adding it to the roadmap.

## GamesHub: game libraries and people you follow

GamesHub explores a Steam-style library joined with games and streamers the
person explicitly chooses to follow. The social object is a curated profile or
share, not a game launcher or an inferred dossier built from playtime and
watching activity. The static Appathon demo uses only labeled fixtures and
links back to Steam, Twitch, and YouTube homepages; it does not read libraries,
launch games, or collect viewing history.

This is another possible assistant-friendly app, not proof that a provider has
a suitable API or that users want a unified gaming profile. Verify provider
terms, available data, and explicit account-linking paths before treating it as
anything more than a prototype.

## Decisions still open

1. **Who is the first customer?** A person making a one-off personal tool is a
   compelling capability demo. The current dominant strategy is org-to-org;
   an organization commissioning tools for its own node may be a more direct
   product fit. The chess example alone does not settle the market.
2. **Who builds and maintains the app?** The assistant could be a user of a
   reviewed, versioned app rather than its code generator. Decide who owns the
   human UI, assistant interface, updates, and service availability.
3. **What is the assistant interface?** Consider the existing SDK/API,
   structured tool declarations, an MCP server, browser interaction, or a
   combination. Decide how an assistant discovers capabilities, supplies
   valid arguments, handles structured errors, and knows which actions need
   confirmation. These are options, not a chosen protocol.
4. **Who acts on web10?** Does the user open the app and authorize its browser
   SDK, or does Muse act as a delegated client? If the latter, what is the
   per-client permission and secret-custody model? Current OAuth registration
   is operator-managed and v1 has no requested-scope narrowing; the answer
   affects consent, revocation, and app attribution.
5. **What is the source contract?** Which providers support APIs or exports,
   what data they expose, and which migration actions are permitted must be
   established provider by provider.
6. **How is a provider identity linked?** A public profile selection can load
   public data, but it does not prove account ownership. Define the permitted
   verification/authentication path per provider and how multiple accounts
   remain separately named, connected, and disconnectable.
7. **Which Social data does ChessHub use?** The profile picture is the
   operator's concrete example. Decide whether ChessHub needs only the
   authorized identity/avatar or any additional Social data; do not infer
   whole-profile, post, follow, or group access from that example.
8. **What is a web10 Social embed?** Choose between a typed, platform-rendered
   artifact and an explicitly trusted app renderer. Define public-data
   boundaries, URL behavior, mobile behavior, fallback, and how the embed
   remains useful if its source app is unavailable.
9. **What is the smallest valuable action?** If users only get an external
   link card, this is not a compelling assistant-interoperability proof. It must
   show a genuinely unified chess home: multiple provider identities/data,
   the user's web10 Social identity, and a useful Social share—without quietly
   expanding into a full vertical chess platform.
10. **Does MusicHub prove generality?** After the ChessHub proof is understood,
    decide whether cross-provider music identity/library data solves a distinct
    problem beyond web10 Social's existing Music surface and provider unfurls.
11. **Does GamesHub prove a distinct need?** Test whether a user-curated game
    library and streamer list are valuable independent of Steam launchers,
    platform profile pages, and existing Social link sharing.
12. **Who can authorize app actions?** Define private, group, or public app
    access; how the person sees and revokes assistant authority; and which
    writes, account links, or public posts require explicit confirmation.

## Relationship to the strategy

This concept touches the thesis that data should outlive an app and the
org-to-org strategy's “hygienic but connected” network. It may also help
organizations create tailored tools without teaching the node each app's
domain. But this is not a replacement for the existing strategy, not a Solid
implementation decision, and not a new D-number. The operator must decide
whether to park it, revise it, or promote it to a bounded product proof.

Relevant context: [`thesis.md`](./thesis.md), [`org-to-org.md`](./org-to-org.md),
D60/D92/D95 in [`decisions.md`](./decisions.md),
[`auth/oauth.md`](../web10-v3/auth/oauth.md),
[`app-store/overview.md`](../web10-v3/app-store/overview.md), and
[`social/link-unfurl.md`](../web10-v3/social/link-unfurl.md).
