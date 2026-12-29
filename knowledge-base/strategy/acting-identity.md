# App-Wide Acting Identity

Status: implemented and locally verified as 3.254.0; PR #1308 is an
existing composer-only proposal, not evidence of completion. No publication is
authorized for this work.

## Intent

Replace the composer-only choice with one navigation-avatar switcher. Personal
identity is always first. Eligible groups are searchable, pinnable and recent.
Desktop puts Change identity below Signed in as in the top-right account menu;
the sidebar has one personal profile row. On phones, the same compact switcher
is beneath View profile in More. It shows the active identity's avatar or initial
without a second visible name or label. Opening the menus or visiting the profile
does not load eligible groups or change identity. The confirmation step and
authority model below are unchanged.
An actually empty eligible list explains group identities and links to My Groups,
where the existing New group action starts creation. Merely opening the picker
never creates a group; failed reads and no-match searches are separate states.
Copy: “Create a new identity!” / “Create a group in My Groups to post as it.”
A confirmed
identifier is remembered per provider/account across browser reopen, with a
per-tab snapshot so another tab cannot switch this tab. Store no credentials or
grants; the selection is never authority. Existing
post/comment drafts keep the identity under which writing began.

Picker safety: clicking a row previews a choice only. `Use identity` commits it;
Close, Escape, outside dismissal and trigger dismissal discard the preview.
Reopening starts from the active identity, never an abandoned preview. This
addresses the reported accidental switch while dismissing the picker; the exact
live click sequence that selected lil-k has not been reproduced.

Posts, comments, likes, dislikes and reposts use the selected identity. DMs,
billing, account settings, group administration and node administration continue
to use personal authority. Reading content remains authorized by the human
session; being able to read does not authorize the selected group to act there.

## Acting as another account (node identity grant, 6.91.0)

One account can be given permission to act as every other account on its own
node, so an operator can run a demo from one sign-in.

- **Demo nodes only (6.96.0):** the grant works only while the API runs with
  `ADMIN_ACT_AS_ANYONE=true`. It is off by default and on web10.app. A stored
  grant is kept while the switch is off, but does nothing (D129).
- **Where it lives:** the `assume_identities` row in `account_properties`, e.g.
  `{"services": ["posts", "comments", "reactions"], "memberships": true}`. The
  node checks only this list and knows nothing about posts (D60). Missing or
  malformed data grants nothing. It is not a column on `users`, because the
  functions that rewrite a `users` row copy a fixed list of columns and would
  drop it on the next password change.
- **Set, move or remove it** inside the API container:
  `identities.set_grant("demo", ["posts", "comments", "reactions"])`, or
  `set_grant("demo", None)`. There is deliberately no endpoint for this. It
  takes effect on the next request.
- **Writes:** `author_as` is the bare username. `author_key` is that account and
  `posted_by` is the operator. Editing keeps the original `posted_by`.
- **Groups:** the operator can list, publish to, join or leave a group for an
  account only if the operator has some permission there, public grants included.
  Message groups give no such permission, so they are neither shown nor changed.
- **Never allowed:** services outside the grant, third-party app tokens, foreign
  tokens, and leaving a group the account owns. Reading stays the operator's own.
- **Creating accounts:** `/v3/identities/create` makes an ordinary account with
  its first groups and documents, all its own. `created_by` names the operator.
  Its photo is copied into its own storage.
- **Known limit:** a post belongs to whoever uploaded its media (`posted_by`), so
  an account signing in later cannot swap in its own media on a post the operator
  published for it.

## Verified Dependencies

- Create accepts generic `author_as`, checks the human's effective service-specific
  create grant in that group and human app contract, and sets `posted_by` from
  the verified session. That grant permits explicit exact-self attachment;
  external targets still check the group principal, never human-only membership.
  Retaining an existing self attachment on explicit delegated update needs
  updateOwn; adding self also needs create. See `century-club-findings.md`.
- Composer currently replaces explicit destinations with Discover and runs
  personal follower fan-out for group posts. Neither behavior is acceptable.
- `groups/list` only lists the authenticated human's memberships; the earlier
  group-as-author plan incorrectly says it accepts arbitrary `member_key`.
- Delete only looks up documents under the human's key. Update's fallback is
  restricted to the original `posted_by` and checks create rather than update.
  Shared group reaction removal needs an explicit, currently authorized generic
  delegated-document mutation seam before enabling group reaction writes.
- Reaction ownership is repeatedly matched against extracted usernames, which
  loses full group IDs. Counts may stay aggregate, but selected-state and
  removal must match full `author_key`, not a group slug or `posted_by`.
- Feed/profile/permalink/group rendering and comment faces must distinguish
  group IDs from personal usernames. A UI-only switch is not completion.

## Implementation Order And Gates

1. [x] Orient: inspect branch/PR, strategy, current generic operations and data
   consumers. Worktree initially clean; keep branch name and unrelated edits.
2. [x] Generic protocol seams: authorized group membership lookup and delegated
   update/delete with exact author key, live per-service permission checks and
   unchanged original `posted_by`. Tests deny revoked authority, foreign
   identity, human-only target membership and forged audit attribution. No
   social-specific endpoints or group credentials.
3. [x] Shared identity state and navigation switcher: account-scoped remembered
   identifier plus per-tab snapshot, personal-first, pinned/recent/search, loading/error/empty states,
   keyboard dismissal and desktop/mobile presentation. Invalid/revoked choices
   must not silently send an action as the human instead.
4. [x] Posts and drafts: bind identity at draft start; replace composer picker
   with a display; derive destinations from group memberships, retain explicit
   destination, include self even without memberships, add Discover for public
   posts only, reject empty explicit destinations, never fan out to personal followers.
   Reposts use the same draft identity and destination rules.
5. [x] Comments and reactions: bind comment drafts; use full identity keys for
   writes, reads and selected state; group reactions are shared across human
   operators and removable only with current service authority. Preserve
   personal reaction state separately. Fence stale async results on switch.
6. [x] Rendering and mutations: group face/name/routes on all affected reads;
   edit/delete preserve authorship and use current authority, not the selected
   navigation avatar as proof of ownership.
7. [x] Verify locally: focused protocol/SDK/social tests, full applicable suites,
   typecheck/build, desktop and 375px self-boot screenshots inspected, final diff
   and status. Record exact results and remaining connected-service/review gaps.

## Local Verification (02.11.2026)

- API: `uv run --frozen pytest -q`: 1,583 passed plus eight subtests.
- SDK: `bun run test`: 285 passed; `bun run typecheck` passed.
- Social: `bun run test:run --maxWorkers=2 --testTimeout=20000`: 1,584 passed
  across 109 files; `bun run build` passed with bundling warnings.
- `git diff --check` passed. Identity popover and 375px sheet captured and
  inspected at `.context/acting-identity-{desktop,375}.png`.
- Continuation review repaired repost destination loss, stale reaction rollback
  and pagination, tombstone audit loss, selection-based mutation affordances,
  Watch group author display and all-or-nothing identity lookup.

## Remaining Release Gates

Existing-post continuation (3.256.1): mutation controls now read the human's
groups/list membership role against the groups/get contract; the latter never
returned my_role. Feed/grid/media controls are locally pinned with the actual
API shapes. Discover audience editing is locally implemented in 3.257.0 through
the generic per-target attachment read/set seam, not by inferring visibility or
replacing filtered destinations. Separate audience saves preserve hidden links;
connected persistence/revocation and independent review remain open.
See `century-club-findings.md` for acceptance and limits.

Performance follow-up: `batching-performance.md` C01-C04 records authority-read
single-flight, eligible-identity metadata batching, avatar-only preparation and
comment enrichment fan-out. Local functional verification above is not a
large-identity-count performance claim. These items retain live server write
checks and credential/identity-generation invalidation.

- [ ] Connected multi-operator/revocation acceptance - exercise real API/storage
  with two operators sharing group reactions, revoke one operator, verify denied
  writes and preserved audit attribution, and replay concurrent actions. Local
  storage/permission doubles do not establish connected behavior.
- [ ] Independent security review and publication/CI gates. Nothing committed,
  pushed, merged or deployed by this continuation.

## Acceptance

A human can switch once and post/comment/react as an eligible group without
borrowing personal target memberships. Another authorized operator sees the
same group reaction and can remove it; revoked operators cannot. Changing
identity in another tab has no effect. Switching with a draft does not reauthor
it. Every rendered author and selected action state uses the document identity,
while the immutable human audit column remains intact. Failed authorization
leaves the draft/action retryable, never silently personal. No completion or
merged-status ticks until the relevant gates have actually passed.
