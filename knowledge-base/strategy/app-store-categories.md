# App Store categories, and whether it becomes the home page

**Status, 29.12.2026: the web10.app version is built (6.92.0, D128).** Still
open: tag corrections by an operator, each deployment's own brand and shelves,
and running our apps on another node.

> registration should let them register hashtags that are relevant to them.
> #game #writing #office #productivity [...] and then include it in the app
> store, maybe some breadcrumbs? [...] i would like to elevate web10 app store
> to really feel like an app store app store! I am questioning the need for
> home page and app store.

## What the live store looks like (checked 28.12.2026)

- 25 approved apps in one flat grid. 17 rows are individual games.
- 23 of the 25 registrations have a description. The grid shows none of them.
- None of the 25 has a screenshot. The product page can already show them.
- Most cards read "1 users · 30d" or "0 users · 30d", so sorting by users says
  little and the wording is wrong for one user.
- Icons are 56px on white cards. `games.web10.app` fills the tile with art,
  which is most of why it feels better.

Bugs seen on the way, worth fixing whatever happens to the rest:

- **Search misses apps.** It filters only the pages already loaded (20 apps)
  and hides "Load more" while a query is active. Painter, Stack, Web10 Quest
  and web10 Learning cannot be found until the visitor loads more first.
- **"Store statistics unavailable" can show while they are still loading.**
  The app list and the statistics share one `loading` flag.
- **One game is listed twice.** `dreamcast-rpg` redirects to `web10-quest`,
  and both are approved.
- **Anyone can edit an approved listing.** `/v3/apps/register` is anonymous,
  and a repeat call with a new name, description or icon replaces the old one
  and stays approved. Tags must not inherit this.

## Proposal

### 1. Tags on an app

As built, tags are read from the manifest and the node stores nothing. The
stored version below is only needed for operator corrections or server filters.

- `apps` gets `tags Array(String) DEFAULT []`, the same shape as group tags
  (D78). The node stores and filters tags. It does not know what "game" means,
  so this passes the D60 test: a notes app, a music app and a shop all use it.
- Up to 5 per app, lowercase letters, digits and hyphens. Shown as `#game`,
  stored as `game`.
- The app declares them in its own `manifest.json` using the standard
  `categories` list. The node already fetches that file. Only someone who
  controls the app's site can change it, which closes the anonymous-edit gap
  for tags.
- `registerApp({ tags })` is accepted while an app is pending. After approval,
  tags change only through the manifest or the operator.
- The operator sees tags in App Store Approvals and can correct them.
- `/v3/apps/list` takes an optional `tag` and a search `query`, so filtering
  covers every app rather than the loaded page.

These are separate from post hashtags (D110), which come from post text.

### 2. Shelves and breadcrumbs

- The store page maps tags to a short list of shelves. Each
  deployment chooses its own names and order. web10.app starts with: **Games, Art, Work, Writing,
  Learning, Social**. Unmapped tags still work as filters.
- A shelf appears on the front page once it has at least 3 apps. Smaller ones
  stay reachable through their tag.
- Each shelf shows one row and "See all", so 17 games stop burying Drive.
- URLs: `/app-store/topic/games`, and `/app-store/topic/games?tag=puzzle`.
- Breadcrumbs on topic and product pages: **App Store › Games › Tetris**. They
  replace "Back to App Store". An app's first mapped tag is its parent.
- Tags on the product page link to their topic.

### 3. Making it feel like a store

- Large cover art, following the games shelf. Covers already exist for every
  game and art tool in `appathon/shared/entries.ts`.
- One-line description under the name.
- One large featured app at the top, chosen by the operator and labelled as a
  pick. The page currently promises "no algorithm, no promotion", so that line
  has to change or this has to go.
- Show a user count only from 10 users up; below that show "New" or nothing.
- Screenshots for first-party apps, starting with Drive, Worlds and Social.

## The home page is the deployment's app store

Operator direction, 28.12.2026:

> it gives the home page a purpose to on whitelabel deployments as well. it is
> the app store of that deployment

This is the reason to merge the two pages. Every deployment gets the same home
page: its brand and message at the top, then the apps that organization
approved. The home page of `web10.app` is simply web10's own version of it.

| Part of the page | On web10.app | On an organization's deployment |
|---|---|---|
| Top | Revolution headline and fractal | Their logo, colors and message |
| Featured | web10 social | Their choice, such as their social app |
| Shelves | Games, Art, Work, Writing, Learning, Social | Their own names and order |
| Apps | What web10 approved | Only what they approved |

**Already in place:** each node keeps its own app list, and nothing is public
until that node's operator approves it. The organization's approval list is its
app store. Logo, color and font settings also exist per node (DEMO1).

**Missing:**

- The home page and store do not read the node's brand settings. The
  Revolution copy, web10 Social card and web10 hostnames are fixed in code.
- Shelf names and order need to be operator settings, so the mapping in part 2
  must be configurable rather than fixed in `marketing-ui`.
- **Apps must run against the organization's node.** Appathon apps on any
  `*.web10.app` address register with the public node. A page setting (`web10-api`) can override this for
  registration. Sign-in and saved data need the same check for each app. Until
  then, listing Drive in an organization's store could send people to the public node.
- A starter set of apps an operator can approve when setting up a node.

An approved app list controls what the organization presents. It does not
filter the rest of the internet or moderate what happens inside an app.

On web10.app, `/app-store` redirects to `/`; topic and product URLs keep
working. Social's "What is web10" link opens `/revolution`.

### Recommended design (mockup, 28.12.2026)

The operator called the current store "muted, not a KICKASS APP STORE FEEEL"
and asked what happens to the Revolution page. Recommendation, awaiting
approval:

- Four featured apps, in this order: web10 social, web10 Ink, web10 Drive,
  Web10 Worlds. Together they show social, blogs, documents and games: a whole
  internet, not only a social app. Social leads so web10 is not mistaken for a
  Minecraft copy. Copy says what each app does and says little about owning
  data (operator, 28.12.2026).
- `/` opens on one full-width featured app, then colored topic tiles, then
  shelves of large covers. No headline about the
  store: the apps are the headline.
- The Revolution page moves to `/revolution` exactly as it is, team photo
  included. Freedom stays its own page, linked from the footer. A Revolution
  band near the bottom of `/` links to it.
- Navigation is Apps, The Revolution, Docs. Appearance moves to the footer.
- An organization's deployment has its own About page instead. The Revolution
  page does not appear on it.
- Community apps need moderation before they are featured. On 28.12.2026 the
  first story on web10 Ink's public page was a vulgar test post.

## Order of work

1. **STORE-FIXES**: search, loading message, duplicate game, "1 users".
2. **STORE-LISTING-AUTHORITY**: stop anonymous edits to approved listings.
3. **STORE-TAGS**: node field, manifest `categories`, SDK, approvals screen,
   and categories in every first-party manifest.
4. **STORE-SHELVES**: shelves, topic pages, breadcrumbs, cover art.
5. **STORE-HOME-MERGE**: one home page for every deployment, using its brand,
   shelves and approved apps.
6. **STORE-APP-NODE**: each app signs in, saves and registers on the node whose
   store opened it. Required before an organization lists our apps.
