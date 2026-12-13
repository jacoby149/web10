# The Web10 App Factory — an exploratory concept

**Status — 12 December 2026:** This is an exploration prompted by the
operator's ChessHub / PGN idea and MusicHub extension. It is not a settled
product decision, implementation plan, authorization for Muse to access an app
repository or provider account, or approval to host or publish generated apps.

## The human goal

Someone plays chess across more than one service and wants one little chess
home that brings those identities and games together. They want it to feel like
their web10 identity—not a new anonymous chess silo—and want to share selected
games into their web10 community.

For example: “Muse, make me ChessHub. Connect my Lichess and Chess.com
accounts, use my web10 Social profile picture, let me browse and replay my
games, and let me post a game to Social when I choose.” The operator's phrase
“multiple Chess.com apps” is interpreted here as multiple Chess.com accounts
or handles; confirm that before implementation.

The app is the instrument, not the vault. The generated app can change or go
away; the user's records remain in their own web10 data and can be read by
another authorized web10 app.

## The product hypothesis

The **Web10 App Factory** would let an AI assistant such as Muse build and
publish a reusable web10 app from an approved starter. **ChessHub** is the
worked example: a small, user-specific chess home that can connect multiple
external chess identities, combine permitted game data, and use the person's
web10 Social identity and profile picture. The user can then share a selected
game into Social.

Web10 supplies generic identity, permission, and data primitives; Muse
supplies app creation and source-migration help; ChessHub supplies the
chess-shaped view; Social supplies community and distribution. The
interoperability value is the bridge among them—not just an imported PGN or a
Chess.com link in a post. ChessHub is not a new chess server: playing and
accounts remain with their providers, while the user's web10 identity and
selected chess data can meet in one replaceable app.

## The larger ambition: people become app-makers

The exciting claim is not that every user must learn software engineering.
It is that a person can describe a useful social experience—“make a ChessHub
for my accounts,” “make a MusicHub for my listening,” or something their
community needs—and an AI assistant can turn that intent into an app built on
web10. The person becomes the app-maker; Muse does much of the engineering.

That would make web10 more than a social platform with a fixed menu of
features. People and organizations could shape new experiences around their
data and communities, then share those apps as easily as they share posts.
The user's identity and data stay with web10; the generated interface is
replaceable. The App Factory would need to make creation, review, hosting,
permissions, updates, and retirement understandable—not just produce code.

“Everyone is a developer” is therefore a product ambition, not a claim that
AI removes engineering responsibility. Generated apps still need stable
ownership, tests, review, safe permissions, and a way to receive fixes. The
org-to-org strategy remains the current GTM; a universal app-making capability
does not decide who the first customer is.

## One end-to-end example

1. **Ask.** The user asks Muse to create ChessHub and names the accounts to
   connect: perhaps one Lichess account and more than one Chess.com account.
2. **Explain and preview each source.** Muse distinguishes selecting a public
   profile from proving control of an account. It lists what data each source
   can provide and asks before connecting or importing. Use documented APIs or
   user-provided exports; do not scrape around provider restrictions. For
   example, use the [Lichess API](https://lichess.org/api) where its documented
   access fits. Chess.com's
   [Published-Data API](https://support.chess.com/en/articles/9650547-what-is-the-pubapi-and-how-do-i-use-it)
   is read-only and covers public data. Private
   account access is a separate question requiring an officially supported
   route. A displayed handle is not proof that the user owns that account.
3. **Build the app.** Muse starts from an approved web10 app template in a
   repository, makes the app changes, runs the app's checks, and provides a
   preview. A static host such as Netlify or GitHub Pages could serve the
   frontend at a stable URL; repository changes should be reviewable rather
   than silently published.
4. **Bridge to the web10 identity.** With the user's authorization, ChessHub
   uses their existing Social profile identity and picture, rather than
   inventing a new ChessHub identity. External chess identities remain
   separately attributed and provider-qualified; equal handles on two
   providers are not assumed to be the same account. The profile picture is
   the explicit starting point—not permission to copy the user's whole Social
   profile, posts, follows, or group graph into ChessHub.
5. **Keep records in the user's node.** The hosted app uses web10's generic
   SDK to read or write an app-named service—for example, `chess-games`. A
   record keeps its PGN and provenance (provider, account reference, game
   reference, import time). Imported is not independently verified. If Muse's
   backend performs imports, that is a separate delegated-client path; it
   must not silently reuse the user's browser credential. The API does not
   learn what chess is.
6. **Share deliberately.** The user selects one game and makes a Social post.
   Social renders a replayable game card with a normal link fallback. Sharing
   one game does not publish every connected account or the whole archive.
7. **Keep the data usable.** The user can return to ChessHub, use another
   authorized web10 app, disconnect a provider, or export records without
   needing Muse to remain the only way to see them.

## Who does what

| Part | Responsibility |
|---|---|
| **Muse / AI assistant** | Translate the user's request into a plan; read the app-factory and SDK guidance; work from an approved starter; connect to permitted sources; explain the data mapping; build, test, and prepare a preview; ask before writes or public posts. |
| **Git repository** | Keep generated source reviewable and versioned. A branch/PR or equivalent review boundary is safer than giving an agent silent write access to a production app repository. |
| **Static host** | Serve the built frontend at a stable, approved URL. Hosting does not make client-side code secret. |
| **Web10 node** | Enforce identity, current app permissions, and access to the user's documents through existing generic primitives. Keep the records usable independently of the generated frontend. |
| **Source provider** | Define which data can be read, exported, or authorized. Each provider needs its own compliant source adapter; web10 does not acquire rights by importing a URL. |
| **Web10 Social** | Let the user publish a selected public artifact and render it safely for readers, including a useful fallback when rich rendering is unavailable. |

## What exists, and what remains a proposal

This concept has real foundations in the repo, but it is not already an app
factory:

- **Generic web10 apps and data access exist.** Apps are URL-based clients using
  the web10 SDK; the App Store can list apps, and the node's service/document
  model stays generic. See
  [`app-store/overview.md`](../web10-v3/app-store/overview.md) and
  [`sdk/api.md`](../web10-v3/sdk/api.md).
- **Browser apps and delegated OAuth are distinct paths.** A user-opened web10
  app can use the normal browser sign-in/SDK flow. D92 and
  [`auth/oauth.md`](../web10-v3/auth/oauth.md) describe Muse as an external
  client when the assistant or its backend acts without the user's browser.
  OAuth client registration is currently operator-managed; v1 ignores
  requested scopes and access follows the user's existing app contracts and
  group permissions. That is not yet a safe, self-service permission model
  for arbitrary generated apps or unattended agent actions.
- **AI-assisted migration is the chosen direction, not a node bulk-import
  pipeline.** D95 retired the bespoke importer and says an assistant can help
  move material over. It does not authorize a new node importer or promise
  that every provider exposes private data.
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

The app-generation workflow, repository and hosting automation, source
connectors, and a reusable Social embed contract are **proposals**. This note
grants the factory no access to source accounts, GitHub, Netlify, deployment,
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
- **Treat generated code as untrusted until checked.** Use a known starter,
  bounded repository permissions, dependency and build checks, preview
  deployment, and a human review/publish step. The factory must not silently
  gain production credentials or write access to unrelated repositories.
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
or a claim that the current delegation flow meets every app-factory need.

## A bounded proof, if the concept is promoted

The first proof should test the ChessHub composition, not attempt to build a
complete chess product:

1. Muse creates or adapts ChessHub from an approved repository template and
   returns a reviewable preview.
2. In a bounded fixture, connect one Lichess identity and at least two
   Chess.com public handles (interpreting “multiple Chess.com apps” as
   multiple accounts/handles). Mark them as public profiles unless an
   approved flow actually proves account control.
3. ChessHub reads the authorized user's web10 Social identity/profile image
   and shows it alongside distinct, provider-qualified chess identities.
4. Import or retrieve sample games through permitted source paths; preserve
   provider/account/game provenance in the user's `chess-games` service. A
   second user cannot read the records; revocation and disconnect behavior
   are tested. If Muse itself performs a write, test that delegated path
   separately.
5. The user chooses a game to publish. Social renders a safe, interactive
   replay from a defined web10 embed contract and has a plain-link fallback.
   The user can export the records without ChessHub.

Passing this proof would show that the pieces compose for one use case. It
would **not** prove demand, general app-factory safety, account ownership when
only public handles were used, private Chess.com access, broad Social embed
compatibility, or that a generated app can be published without review.

## Second candidate: MusicHub (a generality test, not the first proof)

Another possible Muse-built app is **MusicHub**: connect the user's Spotify,
SoundCloud, Apple Music, and YouTube Music accounts; bring the allowed
identities and music data into one small web10 app; use the user's web10 Social
profile identity; and share selected tracks or playlists back to Social. This
would test whether the App Factory generalizes beyond chess rather than being
a one-off ChessHub generator.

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

## Decisions still open

1. **Who is the first customer?** A person making a one-off personal tool is a
   compelling capability demo. The current dominant strategy is org-to-org;
   an organization commissioning tools for its own node may be a more direct
   product fit. The chess example alone does not settle the market.
2. **What is generated and where?** A shared, reviewed app that works for all
   users is different from a per-user fork. Decide what Muse may customize,
   where code lives, who owns it, and how updates reach deployed apps.
3. **Who acts on web10?** Is Muse only the app builder, with the user opening
   the app and authorizing its browser SDK, or does Muse's backend import data
   as a delegated client? If the latter, what is the per-client permission and
   secret-custody model? Current OAuth registration is operator-managed and v1
   has no requested-scope narrowing; the answer affects consent, revocation,
   and app attribution.
4. **What is the source contract?** Which providers support APIs or exports,
   what data they expose, and which migration actions are permitted must be
   established provider by provider.
5. **How is a provider identity linked?** A public profile selection can load
   public data, but it does not prove account ownership. Define the permitted
   verification/authentication path per provider and how multiple accounts
   remain separately named, connected, and disconnectable.
6. **Which Social data does ChessHub use?** The profile picture is the
   operator's concrete example. Decide whether ChessHub needs only the
   authorized identity/avatar or any additional Social data; do not infer
   whole-profile, post, follow, or group access from that example.
7. **What is a web10 Social embed?** Choose between a typed, platform-rendered
   artifact and an explicitly trusted app renderer. Define public-data
   boundaries, URL behavior, mobile behavior, fallback, and how the embed
   remains useful if its source app is unavailable.
8. **What is the smallest valuable action?** If users only get an external
   link card, this is not a compelling factory demonstration. The proof must
   show a genuinely unified chess home: multiple provider identities/data,
   the user's web10 Social identity, and a useful Social share—without quietly
   expanding into a full vertical chess platform.
9. **Does MusicHub prove generality?** After the ChessHub proof is understood,
   decide whether cross-provider music identity/library data solves a distinct
   problem beyond web10 Social's existing Music surface and provider unfurls.
10. **What does “everyone is a developer” mean operationally?** Decide who can
    make private apps, share apps with a group, or publish to the public App
    Store; who owns and updates each app; and what review, rollback, and
    retirement look like.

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
