# Torah Anytime — marketing partnership and Torah-only community

## Why

Operator direction, 11.11.2026:

> so, torah anytime, they are open to spreading torah with web10. lets put this in the plan for the marketing.
> they have petabytes of torah data, that would be a significant thing for the new internet to get that many users that much data, we could sync it.
> we will have to implement features to whitelabel a web10 node though for sure. also, reduce permissions for the users, some more roles for sure. we need to make sure that this social platform is torah only

Treat Torah Anytime as a warm institutional/anchor-partner opportunity: a
Torah library and community under its own brand, powered by web10. An existing
catalog plus an existing audience could be a significant adoption path for the
network. The goal is spreading Torah, not maximizing imported bytes.

**Status:** openness to collaboration and petabyte-scale holdings are
operator-reported. Inventory, audience size, rights, technical access,
operating arrangements and an agreed pilot are not verified here. The sent
email below clarifies the offer: free lifetime license and future improvements;
TorahAnytime covers hosting. It supersedes the earlier “totally free” shorthand.
No signed partnership, user
migration, capacity proof or permission to copy/publish is implied.

This is an explicit partner-specific catalog-sync opportunity, not a reversal
of D95's general creator-onboarding direction. Do not resurrect the retired
importer. The current `marketing-importing/` Instagram workflow is a reference
for resumability/deduplication, not a Torah Anytime connector or petabyte pipeline.

## Marketing proposition — an organization's positive spread: hygienic but connected

Operator direction, 15.11.2026:

> web10 for torah anytime, if you look at the markdowns, that is a completely
> different marketing proposition than the bannned influencers, you have
> something positive to spread, want a node that sscales to 1M to do it, but
> also be compatible with other conversations, this is interoperable with
> reform jews for example that want to pull. in a little torah into their
> feed, but dont want the 100% blast

Operator clarification, 15.11.2026:

> we were talking about influencers that got banned, this is different, this
> is organizations looking to spread a positive message but dont have in
> house social media capabilities, they dont want to be mixed up with the
> ick of current social media, helps keep a hygenic but connected technology
> approach for them

**The customer is an organization, not an influencer.** The creator track
(archived: `archive/creator-influencer-track/outreach.md`; `thesis.md`,
`business-plan.md`) sells escape for people the
big platforms burned — banned or deplatformed, audience held in a landlord's
house. This track is a completely different proposition. The customer is an
organization that wants to spread a positive message (for this partner:
Torah) — not someone fleeing a burn event, choosing a cleaner house.

**What the organization lacks: in-house social media capability.** Building
and running a social layer — accounts, feeds, follow/delivery, media
playback, moderation, scale — is not their job, and they would not hire a
team to do it. The offer is the capability itself: a node that runs the
social experience under their brand, so the organization can spread its
message the way big platforms are supposed to — reliably, at scale — without
owning the platform engineering.

**What the organization avoids: the ick of current social media.** Their
audience and their message do not want to sit next to other platforms'
content, ad machinery, engagement traps and moderation failures. A
purpose-built, Torah-only node keeps that out: the community's feed is the
mission, not a mixed-content firehose. The hygiene is the point, not a side
effect — it is why an institution would pick this over adding a forum or
buying ads.

**Scale target: a node that scales to 1M.** The operator wants the node to
scale to 1M to do the spreading. That sits next to — not replacing — the
supplied banner metrics in the business-scale section below (500K monthly
visitors). Both are operator-stated design targets to carry into later
catalog/search, speaker-page, publishing, playback and operating-cost
planning; they are not measured capacity of any present deployment and not a
claim the current stack supports them. TA0 confirms definitions and peak
workload before sizing or promising.

**Connected, not sealed: compatible with other conversations.**
The hygienic node does not have to be a walled garden. On its side the
Torah-only node stays Torah-only (the policy section below is unchanged:
unapproved material does not enter its feeds, search or discovery). On the
other side the network is interoperable by design (D41: the node is readable;
discovery and public content are the product). A member of an adjacent
community — the operator's example is a Reform Jew on their own node/feed —
can follow a few Torah speakers and pull a little Torah into their own mixed
feed. They do not get the 100% blast: cross-node reads go through the server
mixer, which keeps a per-source fetch weight ("a horizontal knob for how much
to fetch from each," `federated-feed-mixer.md`), and the reader's other
follows rank alongside. Only publicly readable content crosses (speaker
groups with the usual `anyone`/`authenticated` read grants, D58); nothing
private travels by following. For the partner conversation this is a growth
argument: the spread reaches people who would never join a 100% Torah
platform, without diluting the core node.

**The one-liner for this track:** hygienic but connected — the organization
gets a clean, on-mission social platform at the scale it wants, and the
message can travel to other conversations at the dose the reader chooses.
The banned-influencer track's frame (escape, deplatforming, landlord) must
not be used with this customer; it is a different story, and mixing the
frames cheapens both.

**Scope.** This is marketing voice and planning direction, recorded with
the partner brief; it authorizes no implementation, outreach send, deployment
or capacity promise. It does not claim cross-node federation is deployed: the
mixer queue (`federated-feed-mixer.md`), separate-node key provisioning and
connected two-node verification remain open. It does not change the first demo
(existing web10-social policy, branded, gated), the role/permission work (TA2)
or the catalog-sync scope (TA3). No new `api/` surface is implied: the pull is
expressed through existing universal primitives — public readable grants,
source-qualified reads and the server mixer — so the same pull works for any
node/community pair, not just this partner (D60).

## Business scale we want to support

Operator direction, 15.11.2026: record the supplied TorahAnytime metric banner
as **the scale of business web10 should aim to support**, not as research-paper
data or a claim that the present deployment already supports it.

| Metric shown | Figure shown |
|---|---:|
| Weekly lectures | 1,200 |
| Unique speakers | 1.2K |
| Torah classes | 400K |
| Monthly visitors | 500K |
| Hotline calls | 4M |
| Hours learnt | 18M+ |

Source: operator-provided screenshot received 15.11.2026. These are the banner's
reported figures, not independently audited measurements; its source URL,
publication date and metric definitions were not supplied. Preserve the stated
units and rounded K/M values. The timeframes for hotline calls and hours learnt
are not shown; do not label them monthly, annual or lifetime totals by inference.

This is an institutional library, an ongoing publishing operation and a large
audience—not just a small branded demo. The operator's 15.11.2026 marketing
direction adds a 1M scale target for the node that carries the spread (see the
marketing-proposition section above), alongside these banner figures. Use it
to guide later catalog/search, speaker-page, publishing, playback and
operating-cost planning. Monthly visitors
are not a supplied MAU, registered-account, concurrent-user or requests/second
figure. Classes and learning hours do not determine storage bytes or media
egress without formats, bitrates and usage data. Hotline calls describe another
delivery channel, not an approved web10 telephony integration.

TA0 should confirm the definitions, reporting windows, catalog/media inventory,
peak concurrency and playback mix before sizing or promising capacity. The
first demo stays small and bounded. These business targets do not alter frozen
research inputs, benchmark workloads, paper claims or the separately approved
experiment resource limits.

## Sent email to Shimon — authoritative offer

Operator reports this email was sent (recorded 11.11.2026; send date not separately verified):

> Hi Shimon,
>
> My name is Jacob Hoffman! I am a software engineer for 6+ years, and I am starting a white-label social platform called web10. Here it is, live: https://social.web10.app
>
> A real social media platform with a very attractive UI — much more Facebook, Instagram, Twitter than a plugin on a website. If you like the shape of it, we can put TorahAnytime's branding on it: your speakers get pages under TorahAnytime's name, moderated to your standards, and every post reaches every follower.
>
> The platform I linked is the public one. It is open to anybody, and it is shared by everyone. The one for TorahAnytime would be separate, and it would be Torah only.
>
> Normally the license is $500 a year, plus the cost of the infrastructure to host it. But for TorahAnytime, because I am a frum Jew, the license is free for life — you would just cover the server (at your size, 16 cores and 32GB of RAM). I do the setup myself, and with access to your database I will create accounts for every speaker on TorahAnytime, ready from day one. Every improvement I ship after that, you get for free.
>
> Glad to walk you through it anytime — my number is 1-347-209-2325.
>
> — Jacob Hoffman
> web10.app

**Planning consequences:**
- The communicated standard price is $500/year plus infrastructure; the
  partner offer waives the license for life and includes future improvements
  free. This records the email, not a new platform-wide pricing decision.
- TorahAnytime covers the server. Confirm storage, transcoding, bandwidth/CDN,
  backups and operational responsibilities before agreement; neither conceal
  those costs nor promise unlimited free hosting.
- Jacob offered personal setup and speaker accounts ready from day one with
  database access. Scope an authorized minimal export/read-only integration,
  speaker identity/ownership and secure claim/invite flow; distinguish provisioned
  speaker pages/accounts from speakers who have actually joined. No blanket
  database credentials, personal-data transfer or impersonated consent is
  authorized by this email.
- The public demo is not the proposed separate Torah-only deployment.
- **16 cores / 32 GB RAM is a communicated sizing estimate, not a benchmark.**
  Validate against catalog/storage strategy, concurrent users, playback/egress,
  transcoding and recovery before promising capacity or purchasing a server.
- “Every post reaches every follower” describes feed availability/delivery,
  not guaranteed human viewing, notifications or uptime. Demonstrate the actual
  follow/feed behavior and agree reliability expectations in the pilot.
- Sending is recorded; partner acceptance, database authorization, provisioning
  and implementation remain open. No follow-up send is authorized here.

## Hosting follow-up — existing partner server

Operator reports TorahAnytime said **“you can use our server”** and expects
their existing infrastructure to be good. This is the current hosting direction:
deploy alongside/on their approved infrastructure rather than assume a new
server purchase or duplicate their catalog. Exact machine, available resources,
deployment access and operating responsibilities remain unknown. Permission to
use a server is not automatically database access or permission to alter existing
services.

TA0 should request a lightweight infrastructure handoff: available CPU/RAM,
storage/media location, OS/container support, network/egress and an approved
isolated deployment target with access, backup and rollback arrangements. Check
actual headroom and a bounded workload without disrupting TorahAnytime's current
service. Do not require the earlier 16-core/32GB estimate as a purchase or minimum
specification, or treat confidence in their server as verified capacity. No
provisioning, credentials request or server changes are executed by this record.

## Demo host — new colocation rack (11.12.2026)

Operator direction, 11.12.2026: the operator is installing a new rack at a
colocation center in person, combining RAM and storage, to host the org demo
workload — a demo farm, not a demo box. The demo host is this rack: not the
existing web10 box and not the partner's server. Isolated org demo stacks
(TorahAnytime first, future org demos after) run there as separate compose
projects with their own ClickHouse/MinIO/API/credentials, reusing the existing
compose overlay, proxy, DNS-zone and TLS machinery. The partner's offered
server remains the end-state pilot hosting path, verified in TA0 — not the demo
host. DEMO-DNS's target is the rack's public address, confirmed after install.

**Deployment shape (settled the same session):** org demos are fresh isolated
stacks, never partitions of the existing node. A shared runtime cannot carry
org-level demos: branding is node-level (one node, one brand), the content
surfaces (Discover/search/People/groups) are node-level, and a gate is
per-host, so a shared API has no per-org seam. The cheap variant — a
TorahAnytime-branded frontend build pointed at the shared public API — is
explicitly rejected: it demos a partition of the public node (public search
would find the partner's speakers; "Torah-only" would rest on grants, not on
the node itself), and the pilot would then require migrating their documents
onto their own node. Isolation also keeps the demo frozen while mainline churns.

## Partner-facing offer: immediate value-adds, reliable, free lifetime license

Operator follow-up, 11.11.2026:

> they are cool, they asked is this free, are you actually trying to spread chesed? i said yeah! totally free, literally spreading torah onto the new internet! but cant say that, have to say adding twitter, adding theese features to torah anytime, really reliably
>
> i.e. the immediate value ads

Lead with **adding useful Twitter-like social features to Torah Anytime**, not
bringing their data/users onto a new internet. Chesed and spreading Torah are
the motivation; concrete improvements to their existing experience are the
offer. Here “value-adds” means useful features, not advertising inventory.

Earlier draft, not sent; use the actual sent email above for commitments:

> The license is free for life; you cover hosting. I want to help spread Torah. The idea is to add
> Twitter-like features to Torah Anytime: follow your favorite teachers, see
> their latest Torah in one feed, and share shiurim easily—all under your
> brand, Torah-only, and built to work reliably. We can start with the features
> that help your users most, without replacing what already works.

Candidate immediate benefits to validate with the partner: teacher follows and
updates, a Torah feed, easy shiur sharing and saved shiurim/collections. Replies
or discussion are optional and depend on their moderation/permission policy,
not an automatic promise of unrestricted posting. These are proposed benefits,
not a claim that integration is already available. Reliability is an acceptance
requirement: correct follow/feed behavior, working shared links, dependable
audio/video playback and honest loading/error/retry states on desktop/mobile;
agree and test the actual pilot journeys before describing them as proven.

The free lifetime license is recorded, not “free trial, upsell later.” The
partner covers hosting, as stated in the sent email. Scope the full operating
cost and responsibilities transparently and size the pilot accordingly; do not
imply unlimited petabyte hosting is included or funded. No surprise fees,
forced migration or requirement to understand web10 infrastructure to benefit.

## Immediate demo — web10-social policy first, then partner feedback

**Current operator decision:** build the first demo with the same account,
posting, commenting and moderation policy as web10-social. Brand it as
TorahAnytime Social, stock the agreed Torah sample and show the actual
experience. Do not implement the previously discussed anon/read-only/speaker
account levels, speaker approval or “Log in with TorahAnytime” for this first
demo. Those are possible proposal topics, not settled implementation tasks.
Existing authorization and the isolated demo password gate remain in force;
do not interpret unchanged social policy as permission to expose production.

**Order:** demonstrate → understand their policies and integration needs →
write a tailored proposal. Ask who can register, upload, comment/reply or
publish profile/clip/link content; how speakers are approved; whether early
uploads/comments/edits are reviewed; and how reports, inappropriate content,
suspensions/removal and appeals are handled. Learn both current practice and
desired changes. Discuss account/speaker/catalog syncing, login capability,
source of truth, access and revocation before proposing an integration. No
existing SSO/API capability is assumed. Separate verified answers, our
recommendations and unresolved questions in the proposal.

**Demo Part 2:** after discovery and agreement on a bounded policy proposal,
mirror their confirmed participation/moderation rules in the isolated demo.
Let TorahAnytime test actual account/publishing/comment/review/report/removal
and suspension/revocation workflows, where applicable to their answers. Show
both allowed and denied operations, including direct API denial, and capture
partner feedback/mismatches before refining the rollout proposal. Do not
substitute our assumptions, cosmetic role labels or mocked permissions for
their policy. Part 2 follows Part 1; it does not delay the existing-policy
showcase. Login/account/catalog sync is not automatically included: it needs
its own agreed scope, access and proven integration. Queue ID: DEMO-PART2
(distinct from DEMO2, which is the password-gate task).

Operator-selected demo URLs: **https://torah.web10.app** (social) and
**https://api.torah.web10.app** (API). The operating kit lives in
[`whitelabel-demo/`](../../whitelabel-demo/README.md): DNS/TLS, isolation,
password gate, sample seeding and dated receipts. Hostnames are chosen; DNS and live
deployment are not yet verified (server target: the new colocation rack,
11.12.2026 host decision; public address pending install). Supporting auth/media/
RTC routes still need a decision. Do not borrow production endpoints by default.

Operator narrows the demo to light/dark logo settings, password protection and
a small stocked selection of rabbis' content. Follow-up: **TorahAnytime offers
downloads**, per operator. Use that supported download path for the selected
sample; do not assume scraping, database access or full-library sync is needed.
Confirm the selected material can be rehosted for this partner demo; an available
download button alone does not settle redistribution rights.

Operator direction, 11.12.2026: the first showcase also carries the partner's
**color theme** — the demo should look like *their* platform, branded with their
logos and their colors, "inspiring it". This is the explicit scope/order decision
the THEME section below reserved: the partner's color theme is in the first demo's
scope, not deferred to the THEME2 rollout. **THEME0's verified brand values are the
source of truth** — exact where verified, an approved adaptation where the
partner's own value is unknown (e.g. a missing dark palette); no guessed palette.
Apply the theme through the existing token/CSS-variable override seam for this
deployment (`design.md` white-label note; the D127 per-surface accent
precedent): a node-configured brand for the demo, not hardcoded partner hex in
components, and not the full hex-picking Appearance editor (THEME1/THEME2 remain
later-stage product work, and THEME0 becomes a prerequisite for the demo's theme
values; queue item DEMO-THEME).

- **DEMO1 — light/dark logo settings.** Add editable “Logo for light mode” and
  “Logo for dark mode” to Node Settings, using existing `logo_light`/`logo_dark`
  configuration rather than a second branding model. Save/reload must retain
  the values and the demo's visible branding must use the matching asset on
  theme changes, with a sensible missing/broken-image fallback. Existing
  authenticator build-time logo support is not saved-node-setting integration.
  Scope renderer wiring to the actual demo surfaces; desktop/375px captures
  in both themes, focused persistence/theme tests and normal build/CI gates.
  No larger white-label redesign is required for this demo.
- **DEMO2 — password-gated demo.** Use an isolated demo deployment and an
  established server/edge access gate; do not ship a password or credential
  check in the frontend bundle. Choose its hostname and provision the secret
  out of band, not in git/chat. Cover the app, deep links and demo-owned
  API/media/preview entry points so a direct content URL cannot bypass the
  gate. Keep normal web10 account authorization behind it. Test unauthenticated
  denial, wrong password, successful entry and session expiry/logout behavior;
  audit any external media URLs for bypass. No changes to public production
  access. Actual hosting/access and security review are execution gates.
- **DEMO3 — download and stock a small Torah sample.** Pick a bounded list of
  rabbis/shiurim with the operator, use TorahAnytime's supported downloads and
  seed only the gated demo. Preserve speaker/title/source attribution; demo
  speaker pages must not suggest the rabbis personally registered or endorsed
  the demo. Record source IDs and seeded records so a repeat run does not
  duplicate posts and cleanup stays scoped. No partner passwords, real speaker
  credentials, bulk account import or ongoing sync is needed. Gate: selected
  links/files, permission to rehost the sample, agreed count/byte limit and an
  approved isolated demo target. Verify actual downloaded bytes, playable
  media, feed/profile/share journeys and desktop/375px presentation before
  showing it; do not leave it as placeholders or publicly publish the sample.

Demo acceptance is simple: unlock the demo, see TorahAnytime branding — logos and
the partner's color theme (operator direction, 11.12.2026) — in either theme,
browse a populated Torah feed/speaker pages and play the selected shiurim
using existing web10-social participation/moderation behavior. Use existing
capabilities and controlled demo content. Expanded role presets,
production Torah-only enforcement, full catalog sync and scale-up remain later
TA0–TA4 work, not prerequisites to building this isolated demo. The demo is not
proof of those production capabilities. No implementation, download or deployment
has been performed by this planning update.

## Product requirements to scope before implementation

### White-label node and social experience

Plan reusable configuration for the partner's domain, name, artwork, theme,
navigation, onboarding, community rules and support/contact identity across the
social PWA and authenticator. Existing configurable authenticator artwork is a
starting point, not proof of end-to-end white-label support. Include install
metadata, share cards and email/recovery touchpoints in the inventory. Custom
branding must not obscure the actual operator, issuer or consent destination.
Use the shared product, not an unmaintainable partner fork. Read `design.md`
before future UI implementation; require desktop and 375px captures.

### Reusable media tabs — duplicate, rename and rebrand

Operator direction, 15.11.2026: a white-label operator should be able to
duplicate an existing media tab and rename/rebrand each instance for its own
catalog or genre. Music and Podcasts can coexist using the same audio browsing
and player behavior; Videos can become Kids' Shows, or coexist with a separate
Kids' Shows tab using the same video experience. The same principle applies to
music videos, Shorts and other supported media experiences.

**Duplicate the configured experience, not the code or media.** Each tab instance
selects a supported base experience, has its own label/branding and content
selection, and reuses the shared renderer/player. Renaming an existing tab and
adding another instance must both be supported; this is more than two names for
the same unfiltered catalog. Genres/categories can separate their content without
inventing a new media format or requiring duplicate uploads.

**TABS1 — configurable media-tab contract and implementation scoping.** Inventory
navigation, media classification/querying and player consumers; define persisted
per-instance identity, label/branding, base experience and catalog/genre selection.
Give each instance a stable deep link independent of its display name, with
refresh/back/forward and tab/filter state preserved. Settle classification,
overlapping catalog membership and rename/removal behavior in the contract before
implementation. Keep shared layouts and playback behavior in product code; do not
fork components per partner or add social-specific concepts to the generic API.
Coordinate settings/configuration and social owners before assigning bounded
runtime changes. Acceptance must cover Music + Podcasts and Videos + Kids' Shows
with distinct selections, save/reload, rename without broken links, shared player
parity and desktop/375px navigation in both themes. A category label is not access
control or a child-safety/moderation guarantee; existing authorization still applies.

**Later-stage enhancement, not needed for the demo.** The operator's TorahAnytime
sidebar reference shows destinations such as StoryAnytime and MusicAnytime;
**this is precisely the motivation for duplicable tabs:** partners already
organize media into branded destinations that need not each be a new product.
MusicAnytime could use a renamed Music instance; StoryAnytime could use an
audio or video instance according to its actual content. Separate Clips/Shorts
or audience/category destinations could similarly reuse a suitable supported
experience with their own content selection. These are proposed mappings, not
verified equivalents of TorahAnytime's functionality. Duplication/rebranding
would let us offer those kinds of destinations without rebuilding the player
and browsing experience for each one. The screenshot demonstrates the use case,
not a requirement to reproduce its entire sidebar: Topics, Speakers, Series,
Organizations, History and other destinations may need different capabilities
and are not automatically delivered by duplicating a media tab.

This is not a request to reproduce that sidebar or its full feature set for
the showcase. Keep TABS1
out of the demo's critical path; execution requires a separate later-stage
priority/ownership decision.

This is reusable white-label product scope, not a TorahAnytime-only fork.
Planning capture only; no configurable tabs are shipped by this update.
It extends the earlier fixed-navigation constraints below: supported
tab instances and names become configurable, not arbitrary layouts or behavior.

### Serious appearance controls — exact partner colors and typography

Operator follow-up, 11.11.2026:

> also, we need to match torah anytimes themes, if they have fonts, so we will have to plan doing a more hardcore theme with choosingg hex colors, like serious color theme appearance control on web10!

Plan a reusable **node-wide Appearance editor**, not just a logo swap, an
accent-color preset or a TorahAnytime-only stylesheet. TorahAnytime is the first
brand-matching target; other web10 operators should use the same controls.
Existing System / Light / Dark switching is completed work and stays intact.
Existing CSS-variable overrides in `design.md` are the seam, not evidence that
an editable, persisted white-label theme already exists.

**Architecture clarification (operator follow-up):** the web10 API should expose
a `/theme` endpoint and the social app should consume it. Plan **`GET /theme`**
as a public, read-only, versioned presentation contract for the configured node:
brand assets, light/dark semantic palette, approved font identifiers and any
supported visual-preset identifier. The final route prefix/schema belongs to
THEME1; this is a proposed endpoint, not an existing capability. Keep it generic
(D60): notes, music and shop clients can use the same node-brand description;
no TorahAnytime or social-only concepts in the API. Reuse existing node config
as the source of truth rather than maintain a second independently editable
theme store. Admin-only writes remain separate from public theme reads; never
expose general configuration or credentials through this response.

The API describes the brand; each client maps supported fields into its own
semantic tokens/components. Do not return executable CSS, arbitrary selectors
or remote font-loader instructions. Separate flexible brand/theme data from
fixed product structure: layout and interaction behavior stay in shared product
code; supported navigation instances/labels are separately scoped in TABS1 above,
not arbitrary theme CSS or a theme-editor responsibility. Start operator controls
with brand colors/fonts and a
coherent visual preset; derive coordinated states with optional validated
advanced overrides, rather than require every token to be edited manually.
THEME1 must distinguish fixed structure, themeable tokens and editable settings before building the
editor; a representative TorahAnytime feed/profile/login exploration validates
whether colors/fonts alone suffice or a quieter visual treatment is needed.

The social deployment consumes its explicitly configured branding node, not a
node selected from feed content or a server-mixer response. Define cache/version
invalidation, bounded loading and last-known-good/default behavior for offline,
failed, malformed or unsupported-version responses. Preserve visitor mode choice
and prevent a late response from another configuration replacing the current
theme. Coordinate cached/preloaded theme data with first paint; a runtime fetch
alone cannot promise no flash. Other clients may adopt the generic contract in
separately owned bites; no automatic cross-origin preference synchronization.

**THEME0 — verify the partner's actual brand.** Inspect their current public
site/styles and request an approved brand kit if available. Record dated source
URLs/reference captures, exact colors by role, font families/weights and actual
font sources. Distinguish verified values from guesses; no palette or font has
been verified by this planning update. Check Hebrew/English glyph coverage,
fallbacks and RTL presentation on representative shiur titles. Confirm rights to
redistribute/self-host any custom font; otherwise use an approved licensed
alternative. If no dark palette exists, propose one for approval rather than
claiming it matches an existing TorahAnytime dark theme.

**THEME1 — appearance contract and editor design.** Inventory existing node
configuration and all theme consumers before choosing storage/schema. Specify
separate light/dark semantic palettes with color pickers **and editable exact
hex inputs** for brand/accent, page background, cards/surfaces, elevated chrome,
primary/secondary text, borders, links and focus rings. Cover button foreground,
hover/pressed/selected/disabled states, semantic status colors and derived
glow/glass materials; changing violet alone is not sufficient. Map validated
values to the existing tokens/aliases, never hardcode partner colors in
components. Define normalization and invalid-value behavior, contrast checks
(body ≥4.5:1; large text/UI ≥3:1), and explicit corrections before publishing an
unreadable palette. Semantic colors must retain their meaning.

Typography controls select approved, self-hosted font families and supported
weights for body/UI and headings, with dependable fallbacks; retain legible mono
for technical values. No arbitrary CSS, scripts, remote font-loader URLs or
Google CDN dependency. Design a URL-reachable operator Appearance screen with
live representative preview, unsaved/error/loading states, explicit Save/Cancel
and reset to web10 defaults. A preview must not change the published node theme
before save. Define persisted save/reload, defaults/migration and recovery from
missing or broken fonts/configuration. Public clients receive presentation data
only; normal administrator authorization still controls edits.

Keep **node brand configuration** distinct from a visitor's browser-local
System / Light / Dark preference. Define pre-paint/fallback behavior and
propagation to social, authenticator/consent, native/browser chrome and enabled
install/share/recovery surfaces; inventory static/build-time limitations rather
than promise runtime coverage everywhere. Preserve explicit operator/issuer
identity and dark readable media-control islands. The public web10 node keeps
its current default palette/fonts; no global rebrand or per-account theme sync.

**THEME2 — separately owned implementation and acceptance.** After THEME0's
reference/approved fallback and THEME1's contract, split generic configuration/
validation, node-settings editor, social rendering and authenticator rendering
into bounded owner-assigned changes. Follow the security method for future
configuration writes across the admin UI -> API boundary. Require exact hex round trips, font and
configuration failure recovery, reset/cancel/save, node isolation, no theme flash
with available saved configuration, and unchanged System/Light/Dark behavior.
Inspect desktop/375px captures in both modes, keyboard/focus and actual computed
color/contrast/font checks across representative feed/profile/login/consent
surfaces. Normal tests/builds/all CI checks and partner visual approval precede
rollout; screenshots alone do not prove persistence or font loading.

This extends the larger white-label roadmap beyond DEMO1's light/dark logos. The
reserved explicit scope/order decision was made on 11.12.2026 (operator direction
in the "Immediate demo" section): the first showcase shows the partner's color
theme as well, applied through the existing token/CSS-variable override seam for
the demo deployment (queue item DEMO-THEME). The full hex-picking Appearance
editor (THEME1/THEME2) remains later-stage product work and is **not** a
prerequisite for the demo; **THEME0 (verified brand values) is now a prerequisite
for the demo's theme values**. THEME1–THEME2 remain open; no brand audit, editor
implementation or live theme change is claimed here.

### Restricted permissions and additional role presets

**Later proposal hypothesis, not demo policy — approve the speaker, then trust the publisher.** The operator
previously suggested speaker-level approval as a possible partner model: TorahAnytime approves
who may publish; a listener account alone never grants upload/post authority.
They may vet a prospective speaker's first few videos before approval, then
allow the approved publisher to post without manually auditing every video.
This remains a discovery hypothesis about their workflow, **not a verified
statement of TorahAnytime's existing process**. The roughly 1,200-speaker figure
discussed by the operator does not establish how approval or review works.

TA0 must confirm this with Shimon: who approves a speaker/uploader, whether
initial submissions are reviewed (and how many), when direct publishing starts,
and how approval is suspended/revoked or a publisher returned to review. Do not
invent an initial-video count or make per-post preapproval the default without
that confirmation. Keep moderation/removal and reports available after approval;
trust does not mean irrevocable publishing authority. Listener signup/access
approval is a separate unresolved policy, not implied by speaker approval.

**Listener-tier clarification (operator, 11.11.2026):**

> those read users are actually like users that can like

The previously discussed “read-only” users are **listeners who can read/watch
and like**, not a separate extra tier or strictly read-only accounts. The
operator describes liking as harmless positive participation; it does not
require speaker/publisher approval. This is operator-reported partner behavior
to carry into TA0 and the later proposal, not an independently verified policy
or an implemented permission preset. Like permission does not imply comments,
replies, dislikes, reposts, uploads, posts or moderation authority; confirm those
separately. The first demo keeps existing web10-social policy unchanged.

Ordinary signup must not automatically grant public publishing, upload,
community creation, role management or moderation authority on the partner's
surfaces. Propose a least-privilege matrix for **listener/student (read/watch + like)**, **approved
teacher/publisher**, **editor/curator**, **moderator** and **administrator**;
Torah Anytime must approve the actual names and capabilities. Comments,
other reactions, DMs, links and user profiles require explicit policy decisions,
not an assumption that every social feature stays open.

Reuse the generic per-service group roles and app contracts in
`../web10-v3/groups/access.md`; additional presets need not mean new permission
primitives. Grants are additive: a restricted member role cannot subtract an
`anyone` or `authenticated` create grant. Inventory default/public grants and
self-owned publishing paths before claiming restrictions. Hiding compose
buttons is not enforcement; direct API calls, alternate clients, delegated
identities and revoked roles need denial tests at the app -> API publication boundary. Keep the
API generic (D60), never hardcode Torah concepts in `api/`.

### Torah-only platform, not merely a filtered Discover tab

Torah Anytime defines what counts as Torah content, appoints reviewers and owns
approval, removal and appeal policy. Begin pilot scoping with approved-source
catalog content and approved publishers. Use the speaker-approval working model
above; confirm any initial-vetting and exceptional submission/edit review before
implementation rather than assuming every video is pre-reviewed. A keyword blocklist or AI classifier is
not a guarantee of Torah-only content. Existing D59 board hiding alone is
insufficient: hidden content can still be accessible elsewhere.

Define policy enforcement for API -> app/UI delivery across feeds, search, profiles, groups, direct/share
links, comments, reposts, previews, embeds, recommendations, ads and enabled
media surfaces. General-network discovery/server mixing must not silently
introduce unapproved material; external sources are off unless explicitly
approved under the same policy. Decide the treatment of DMs/private spaces
before enabling them. State residual limits honestly: partner-surface curation
is not a claim to control every independent node on the open network.

### Catalog sync and bounded scale-up

Obtain an authorized source API/export and agreed rights for originals,
transcodes, transcripts, thumbnails and speaker attribution. Confirm catalog
counts/bytes, formats, languages, metadata and change cadence; do not import
accounts, subscriptions or personal data without a separate agreement and
appropriate user authorization. The source catalog remains authoritative unless
the partner agrees otherwise.

Design stable source-ID mapping, resumable/checkpointed idempotent sync,
metadata/media integrity checks, retry/rate bounds, updates, deletions and
rights takedowns. Compare metadata-first/source-backed playback with selective
replication before assuming all petabytes must be copied. Measure an agreed
small authorized sample, including real playback/search and update/delete
reconciliation, then price storage, transcoding, egress/CDN, backups and ongoing
operations. No full-catalog copy, paid provisioning or production publication
without explicit scope, budget and approval.

## Post-demo proposal and rollout gates

DEMO1–DEMO3/DNS use the current web10-social policy and do not depend on a
partner-specific permission redesign or SSO. After showing the demo, TA0
collects their current/desired policy and integration answers. Produce the
**TA-PROPOSAL** before implementing custom policy/sync: verified workflow,
recommended permission matrix, moderation responsibilities, account/login and
catalog-sync options, technical dependencies, phased acceptance and cost/scope.
Partner agreement gates the subsequent TA1–TA4 implementation, not the first
showcase. DEMO-PART2 is the bounded policy-validation showcase after that
agreement and relevant TA2 implementation: mirror confirmed rules, collect
feedback and refine the proposal before rollout. It is not full TA4 production
acceptance or automatic sync/SSO scope. Operational preflight and sample rights
still precede demo execution.

1. **TA0 — partner discovery and pilot agreement.** Document counterpart,
   verified inventory/access/rights, audience baseline, desired branding,
   Torah-only rules, proposed permission matrix and a bounded pilot proposal.
   Prioritize immediate user-facing value-adds, preserve the sent free-lifetime-
   license/partner-funded-hosting offer, validate the communicated server estimate
   and scope speaker provisioning plus reliability acceptance.
   Record unknowns rather than filling them with guesses. No live sync/spend.
2. **TA1 — white-label contract.** Inventory existing configuration versus
   gaps; specify reusable partner branding/domain behavior and split UI,
   deployment and delivery changes into separately owned bites. Gate: TA0.
3. **TA2 — role and Torah-only publication contract.** Map every enabled
   surface/write path to existing grants, review lifecycle and bypass-denial
   tests; resolve broad grants and outside-source exposure. Gate: TA0 and
   partner approval. Future admin UI -> API configuration-write changes follow the security method.
4. **TA3 — bounded catalog-sync design and trial.** Specify source mapping,
   reconciliation, integrity, sample/bandwidth/storage limits, rollback and
   measured cost. Gate: TA0 authorized sample, approved limits and explicit
   execution permission; publication additionally requires TA2 enforcement.
5. **TA4 — partner pilot and expansion decision.** After implementation,
   independent review and all normal CI gates, demonstrate branded desktop/
   375px journeys, real allowed/denied role operations, no unapproved content
   across the surface matrix, real media/search and repeat-sync parity.
   Partner signs off before rollout. Track authorized catalog coverage, sync
   freshness/failures, actual opt-in users/return learning activity and cost;
   imported bytes or source audience totals are not acquired users. Expand
   only against observed capacity and an approved budget.

Planning is recorded; DEMO1–DEMO3 and TA0–TA4 remain open in `parallel-execution.md` and
`plan.md`. This document authorizes no implementation, outreach send, copying,
spending or deployment.
