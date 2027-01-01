/**
 * web10 v3 client — calls the ClickHouse-backed v3 API.
 *
 * Unlike the v2 client (PATCH/POST/PUT/DELETE per collection), the v3 API
 * uses a unified POST pattern: every endpoint is `POST /v3/<action>` with
 * a single JSON body that carries the token + all parameters.
 *
 * @example
 * ```ts
import { createV3Client } from 'web10-npm'
 *
 * const w = createV3Client({ apiOrigin: 'https://api.web10.app' })
 *
 * // Auth
 * await w.login('alice', 'password')
 *
 * // CRUD with groups
 * const doc = await w.create('posts', { text: 'hello' }, { groups: ['{provider}/groups/web10/discover'] })
 * const posts = await w.read('posts', { groups: ['me'] })
 *
 * // The flexible read — a ClickHouse SELECT over your services (read-only)
 * const { rows } = await w.query('SELECT p.doc_id, count() AS n FROM posts p JOIN reactions r ON r.ref_value = p.doc_id GROUP BY p.doc_id ORDER BY n DESC LIMIT 20')
 *
 * // Service contracts
 * await w.addServiceContract('my-app', 'https://my-app.example.com')
 * const contracts = await w.listServiceContracts()
 *
 * // Groups
 * await w.createGroup('my-community', 'open', roles, [{ member_key: 'alice', role: 'owner' }])
 * const groups = await w.getMyGroups()
 * ```
 */

import type { V3RankingSpec } from './ranking'

import { authPost, authGet, Web10Error } from './http'
import { isPopupMessage, trackAuthPopup } from './popup'
import { cookieDict, decodeJwt, readTokenCookie, setTokenCookie, scrubTokenCookie } from './token'
import type { TokenPayload } from './types'

// ── Options & State ────────────────────────────────────────────────────────

export interface V3ClientOptions {
  /** API origin (e.g. "https://api.web10.app" or "http://api.localhost") */
  apiOrigin?: string
  /** Pre-set token (optional, for server-side or pre-auth scenarios) */
  token?: string | null
  /** RTC server hostname (for P2P via web10-npm/rtc) */
  rtcServer?: string
  /**
   * ICE servers for WebRTC (P2P via web10-npm/rtc). When absent, the rtc
   * module uses a robust STUN default. A node with a TURN deployment supplies
   * its own here (urls + username + credential).
   */
  iceServers?: { urls: string | string[]; username?: string; credential?: string }[]
  /**
   * Optional fetch credentials mode for requests to `apiOrigin` only.
   * Leave unset for standard web10 deployments; set to `'include'` only when
   * the configured home node sits behind a same-site cookie access gate.
   */
  credentials?: RequestCredentials
}

interface V3State {
  apiOrigin: string
  token: string | null
  rtcServer: string
  iceServers?: { urls: string | string[]; username?: string; credential?: string }[]
  credentials?: RequestCredentials
}

// ── Request body shape (mirrors api/app/v3/models/__init__.py Token) ────────

interface V3Body {
  token?: string | null
  [key: string]: unknown
}

// ── Response types ──────────────────────────────────────────────────────────

// The v3 ad preference (ads-dissemination.md): a document's ad is `none`
// (no ad) or `pinned` (a specific ad, by `target` doc_id). The read serves a
// pinned doc with its ad inline, I3-checked. v4 grows this to a curation engine.
export interface V3AdPreference {
  mode: 'none' | 'pinned'
  target?: string
}

// The power-mean ranking config (the feed knobs, server-side — D36). The node
// scores every readable post with the weighted power mean and returns
// pre-sorted results. Weights are 0..1 (0 = that signal is ignored);
// half_life_ms is the recency decay half-life (0 = all time, no decay);
// character is the power-mean exponent p (negative = strict, 0 = geometric,
// positive = loose). Mirrors api/app/v3/models/documents.py PowerMeanSort.
export interface PowerMeanSort {
  recency?: number
  likes?: number
  comments?: number
  half_life_ms?: number
  character?: number
}

// The D86 content-analytics row: one (doc, surface, day) aggregate over the
// creator's own content events. The client aggregates these up to totals /
// per-surface / time-series / per-doc. `avg_watch_pct` is null when there is
// no viewport data (a text post, or no dwell reported).
export interface V3ContentEventRow {
  doc_id: string
  surface: string
  day: string
  impressions: number
  reach: number
  clicks: number
  avg_watch_pct: number | null
}

export interface V3Document {
  doc_id: string
  author_key: string
  collection_name: string
  body: Record<string, unknown>
  ref_value?: string
  tags?: string[]
  created_at: string
  updated_at: string
  groups?: string[]
  // The v3 ad preference (ads-dissemination.md): `ad_mode` is `none` | `pinned`,
  // `ad_target` is the pinned ad's doc_id. The read serves a pinned doc with its
  // ad inline under `ad`.
  ad_mode?: string
  ad_target?: string
  ad?: V3Document
  // The node-level ad (D57): the read attaches an active node ad at the
  // operator's configured percentage. Both `ad` (creator's pinned) and
  // `node_ad` (the node's) can be present on the same doc.
  node_ad?: V3Document
  // Group-as-author: the human who authored the doc. Always populated —
  // for a normal post it equals author_key; for a group-authored post it
  // is the JWT username while author_key is the group_id. Server-set,
  // unforgeable.
  posted_by?: string
  // Approval before publishing (D133): groups where this document is waiting for review.
  pending_groups?: string[]
}

/** Status of one document in one group under approval-before-publishing (D133). */
export type V3ReviewStatus = 'pending' | 'approved' | 'rejected' | 'revoked'

/** Decision a moderator or node admin can record on a document in a group. */
export type V3ReviewDecision = 'approve' | 'reject' | 'revoke'

export interface V3ReviewItem {
  group_id: string
  doc_id: string
  status: V3ReviewStatus
  submitted_at: string
  reviewed_at: string | null
  reviewed_by?: string
  submitted_by: string
  reasons: string[]
  note: string
  node: boolean
  can_decide?: boolean
  author_key: string
  posted_by: string
  service: string
  body: Record<string, unknown>
  tags: string[]
  ref_value: string
  version: string
}

export interface V3ReviewPage {
  items: V3ReviewItem[]
  next_offset: number | null
}

export interface V3Group {
  group_id: string
  join_policy: string
  my_role: string
  member_count: number
  roles?: Record<string, unknown>[]
  /** The D53 "blasting" flag — whether the group is listed in the public directory.
   *  Returned by `/manages` + `/get`; optional for forward-compat (older nodes). */
  discoverable?: boolean
  /** The D78 group label set — the platform stores/matches them (`has(tags, …)`);
   *  the app decides what they mean (e.g. `web10-social-group`). Optional for
   *  forward-compat (older nodes predate the column). */
  tags?: string[]
  /** D80: whether who's in the group is publicly enumerable ('public' /
   *  'hidden'). Optional for forward-compat (older nodes predate the column). */
  membership_visibility?: string
}

// A resolved media ref — the shape the platform read produces
// (`resolve_media_urls`): a fresh presigned `read_url` (and `thumbnail_url` for
// video posters), the mime type, and the natural dimensions. The thumbnail
// primitive (`pickThumbnail`) operates on this shape.
export interface V3ResolvedMedia {
  doc_id?: string
  object_key?: string | null
  mime_type?: string | null
  filename?: string | null
  size_bytes?: number | null
  read_url?: string | null
  width?: number | null
  height?: number | null
  duration_seconds?: number | null
  thumbnail_url?: string | null
  alt_text?: string | null
  transcoding_settings?: Record<string, unknown>
}

// The thumbnail for a document (KB: media/thumbnailing.md) — the picture that
// represents it. `null` from the platform means "no picture of its own"; the
// app decides the fallback (author avatar, a brand mark, nothing).
export interface V3Thumbnail {
  url: string
  alt?: string | null
  is_video: boolean
  width?: number | null
  height?: number | null
  mime_type?: string | null
}

/**
 * Pick the best thumbnail from a list of resolved media refs (KB:
 * media/thumbnailing.md). **Pure** — no I/O, no schema knowledge; it runs on
 * the resolved media the app already has from a doc read. Selection, in order:
 * the first item that is an image (its `read_url`), else video/audio artwork
 * (`thumbnail_url`), else `null`. Media without artwork falls through to
 * the next item.
 *
 * The **fallback is not here.** "No picture → author avatar → brand mark" is an
 * *app* decision (the social app knows what an author's avatar is; a marketplace
 * does not). The primitive returns `null` and lets the app decide — that split
 * is what keeps it universal (D60).
 */
export function pickThumbnail(resolvedMedia: V3ResolvedMedia[]): V3Thumbnail | null {
  for (const ref of resolvedMedia ?? []) {
    if (!ref || typeof ref !== 'object') continue
    const mime = ref.mime_type ?? ''
    const isVideo = mime.startsWith('video/')
    if (isVideo || mime.startsWith('audio/')) {
      if (ref.thumbnail_url) {
        return {
          url: ref.thumbnail_url,
          alt: ref.alt_text ?? null,
          is_video: isVideo,
          width: ref.width ?? null,
          height: ref.height ?? null,
          mime_type: mime,
        }
      }
      // No artwork — fall through, never select the recording itself.
      continue
    }
    // Audio/documents are not artwork; retain legacy refs without MIME metadata.
    if (mime && !mime.startsWith('image/')) continue
    if (ref.read_url) {
      return {
        url: ref.read_url,
        alt: ref.alt_text ?? null,
        is_video: false,
        width: ref.width ?? null,
        height: ref.height ?? null,
        mime_type: mime,
      }
    }
  }
  return null
}

/** The node identity grant, as the signed-in account sees it. */
export interface V3IdentityGrant {
  granted: boolean
  services: string[]
  memberships: boolean
  accounts: string[]
}

/** Everything here is owned by the new account from the start. */
export interface V3NewAccount {
  username: string
  password: string
  phone?: string
  email?: string
  groups?: { slug: string; roles: { name: string; permissions: Record<string, string[]> }[]; join_policy?: string; discoverable?: boolean; tags?: string[]; membership_visibility?: 'public' | 'hidden'; public_role?: string }[]
  /** `copy_media` maps a body field to the caller's own uploaded image. */
  documents?: { service: string; body: Record<string, unknown>; slugs: string[]; copy_media?: Record<string, string> }[]
}

export interface V3GroupMember {
  group_id?: string
  member_key: string
  role: string
  joined_at?: string
  status?: string
}

// ── Group contract reconciliation (the "the app owns its own contracts") ─────
// A group contract has a CANONICAL shape the app needs for it to work (the
// roles that grant the app's access model, the reserved member rows the app
// itself requires, the join policy, the tags). A contract can DRIFT from that
// shape — created before a role existed, a role definition missing while a
// member row still points at it, a tag dropped — and the app silently breaks
// (e.g. a followers group missing its `reader` role grants nothing, so its
// owner is absent from the public people directory). The reconciliation
// primitive is the universal "check every contract the app needs; if it is not
// equal to the canonical shape, heal it" core.
//
// The heal is CONSENSUAL — additive, never destructive:
//   * It only ADDS what is missing (a role definition, a permission op, a
//     member row, a tag) and resets a drifted join policy. It NEVER removes a
//     role, an op, a member row, or a tag the owner has — so it can't erase a
//     choice the owner made.
//   * It only touches what the SPEC declares. Anything the owner set that the
//     spec doesn't mention is left exactly as-is.
// The split that makes this safe is the APP's, not the SDK's (D60): the app
// decides which parts of its contract are INFRASTRUCTURE (the roles/tags/join
// policy it needs to function — put them in the spec, auto-healed) vs. a USER
// CHOICE (e.g. the followers group's `anyone` publicness row, which the owner
// toggles public/private — NOT in the spec, so the heal never fights the
// owner over it). A heal that re-added a row the owner deliberately removed
// would clobber their choice on the next sign-in — the spec is how the app
// says "this is mine to guarantee; that one is the owner's."
// Idempotent: a contract already in sync produces no writes.

/** The canonical shape of a group contract the app needs. */
export interface V3GroupContractSpec {
  /** The roles the contract must define. A missing role is added; a role that
   *  exists but is missing some of the spec's permission ops gets those ops
   *  UNIONED in (additive — ops the owner added are never removed). */
  roles: V3GroupRole[]
  /** The member rows the contract must carry — the reserved principal-class
   *  grants the APP itself requires (infrastructure, not a user choice). A
   *  missing row is added; an existing row (any role) is left as-is. Omit this
   *  for rows that are the OWNER's choice (e.g. a profile's publicness) so the
   *  heal doesn't clobber them. */
  members?: V3GroupMemberCR[]
  /** The join policy the contract must carry. A drift is reset to the spec's. */
  join_policy?: string
  /** The tags the contract must carry (the spec's tags are ADDED to the
   *  contract's existing set — the owner's other tags are never dropped). */
  tags?: string[]
}

export interface V3GroupContractDiff {
  /** Roles in the spec the contract does not define (added on heal). */
  missingRoles: V3GroupRole[]
  /** (role, service, op) the spec requires but the matching existing role
   *  lacks (unioned in on heal). */
  rolePermissionGaps: { role: string; service: string; op: string }[]
  /** Member rows in the spec the contract does not carry (added on heal). */
  missingMembers: V3GroupMemberCR[]
  /** The spec's join policy differs from the contract's (reset on heal). */
  joinPolicyDrifted: boolean
  /** Tags in the spec the contract does not carry (added on heal). */
  missingTags: string[]
  /** True when the contract already matches the spec (nothing to heal). */
  inSync: boolean
}

/**
 * Pure diff of a group contract against a canonical spec. No I/O — the caller
 * passes the contract's current `roles` / `members` / `join_policy` / `tags`
 * (from `getGroup` + `getGroupMembers`). The result is the exact set of
 * additive changes that would bring the contract in line with the spec.
 */
export function diffGroupContract(
  spec: V3GroupContractSpec,
  current: {
    roles?: V3GroupRole[]
    members?: { member_key: string; role: string }[]
    join_policy?: string
    tags?: string[]
  },
): V3GroupContractDiff {
  const curRoles = new Map((current.roles ?? []).map((r) => [r.name, r]))
  const curMemberKeys = new Set((current.members ?? []).map((m) => m.member_key))
  const curTags = new Set(current.tags ?? [])

  const missingRoles: V3GroupRole[] = []
  const rolePermissionGaps: V3GroupContractDiff['rolePermissionGaps'] = []
  for (const role of spec.roles) {
    const actual = curRoles.get(role.name)
    if (!actual) {
      missingRoles.push(role)
      continue
    }
    for (const [service, ops] of Object.entries(role.permissions ?? {})) {
      const have = new Set(actual.permissions?.[service] ?? [])
      for (const op of ops ?? []) {
        if (!have.has(op) && !rolePermissionGaps.some((g) => g.role === role.name && g.service === service && g.op === op)) {
          rolePermissionGaps.push({ role: role.name, service, op })
        }
      }
    }
  }

  const missingMembers: V3GroupMemberCR[] = (spec.members ?? []).filter(
    (m) => !curMemberKeys.has(m.member_key),
  )

  const joinPolicyDrifted =
    spec.join_policy != null && current.join_policy != null && current.join_policy !== spec.join_policy

  const missingTags = (spec.tags ?? []).filter((t) => !curTags.has(t))

  return {
    missingRoles,
    rolePermissionGaps,
    missingMembers,
    joinPolicyDrifted,
    missingTags,
    inSync:
      missingRoles.length === 0 &&
      rolePermissionGaps.length === 0 &&
      missingMembers.length === 0 &&
      !joinPolicyDrifted &&
      missingTags.length === 0,
  }
}

/**
 * Build the full role list to write on a reconcile: the contract's existing
 * roles (preserved verbatim — the owner's roles are never removed or rewritten)
 * + the spec's missing roles, with the spec's missing permission ops UNIONED
 * into the matching existing roles. Pure; the result is what `updateGroup`
 * should be given (it replaces the whole role set, so the full merged list is
 * required). A role that is already complete is passed through unchanged.
 */
export function mergeGroupRolesForReconcile(
  currentRoles: V3GroupRole[] | undefined,
  specRoles: V3GroupRole[],
  diff: V3GroupContractDiff,
): V3GroupRole[] {
  const merged: V3GroupRole[] = (currentRoles ?? []).map((r) => ({
    ...r,
    permissions: { ...r.permissions },
  }))
  const byName = new Map(merged.map((r) => [r.name, r]))
  for (const gap of diff.rolePermissionGaps) {
    const role = byName.get(gap.role)
    if (!role) continue
    const ops = role.permissions[gap.service] ?? (role.permissions[gap.service] = [])
    if (!ops.includes(gap.op)) ops.push(gap.op)
  }
  for (const role of diff.missingRoles) {
    merged.push({ name: role.name, permissions: { ...role.permissions } })
  }
  return merged
}

/**
 * Generic referential-integrity check (no canonical spec needed): the member
 * rows of a group contract whose `role` is not defined in the contract's
 * `roles`. A dangling grant is broken by construction, regardless of app — a
 * member row that names a nonexistent role grants nothing (the read gate
 * resolves the role by name; an undefined role yields no permissions). This is
 * the invariant the authenticator's "contract health" surface checks, because
 * it is generic (the authenticator is D60 — it does not know any app's
 * canonical spec). The *repair* is the owning app's job (its self-heal adds
 * the missing role definition on the next sign-in); the authenticator detects
 * + surfaces.
 */
export function findDanglingGrants(
  roles: V3GroupRole[] | undefined,
  members: { member_key: string; role: string }[] | undefined,
): { member_key: string; role: string }[] {
  const defined = new Set((roles ?? []).map((r) => r?.name).filter(Boolean) as string[])
  return (members ?? []).filter((m) => m.role && !defined.has(m.role))
}

export interface V3InviteResponse {
  group_id: string
  invited_key: string
  status: string
}

export interface V3JoinRequest {
  requester_key: string
  status: string
  requested_at: string
}

export interface V3ServiceContract {
  allowed_origin: string
  permissions: Record<string, string[]>
}

// ── OAuth 2.0 delegated access (D92, O10) ───────────────────────────────────
// The authorization-code flow for external apps (AI assistants, server-side
// connectors). A delegated token is a web10 JWT with one extra claim
// (`client_id`); it acts as the user under the user's existing contracts +
// group memberships — there is no separate scope to grant. The consent screen
// is the authenticator's surface; this helper drives the redirect + the token
// exchange. Spec: knowledge-base/web10-v3/auth/oauth.md.

/** Options for `w.oauth.authorize()` — the consent entry point. */
export interface V3OauthAuthorizeOptions {
  /** The registered app's client_id (from the node's oauth_clients registry). */
  clientId: string
  /** An exact-match redirect URI from the client's registered set. In a
   *  browser this is where the user lands after consent (the code arrives in
   *  its query string); for a server-side connector it's the callback the
   *  connector itself handles. */
  redirectUri: string
  /** What the app asks for, as "service:operation" pairs separated by spaces,
   *  e.g. 'posts:create posts:readAll'. Approving grants exactly this. */
  scope: string
  /** Opaque value returned verbatim on completion (CSRF protection, the
   *  connector's own use). */
  state?: string
  /** Origin of the authenticator that renders the consent screen
   *  (e.g. 'https://auth.web10.app'). Defaults to the API origin's host with
   *  the first label swapped to `auth`. */
  authOrigin?: string
  /** Browser only: open the consent screen in a popup and resolve when the
   *  user approves (code) or denies/closes (error). Default true when a
   *  window exists; pass false — or run server-side — to get just the URL. */
  openPopup?: boolean
  /** Popup wait budget before giving up (default 60s — consent can take a
   *  while; the code itself only lives 60s once minted). */
  timeoutMs?: number
}

/** The result of an approved consent: the single-use authorization code
 *  (redeem within 60s via `exchangeCode`) + the echoed `state`. */
export interface V3OauthCodeResult {
  code: string
  state?: string | null
}

/** The node's `/v3/oauth/token` response (both grants share the shape). */
export interface V3OauthTokenResponse {
  access_token: string
  token_type: string
  expires_in: number
  refresh_token: string
}

/** The delegated-access surface on the v3 client (`w.oauth`). */
export interface V3OauthClient {
  /** Build the consent URL (and open it in a popup by default in a browser).
   *  Resolves `{ code, state }` when the user approves; rejects with a
   *  Web10Error when they deny / close / time out, or when `openPopup` is
   *  false (then it resolves the URL object instead — see return type). */
  authorize(options: V3OauthAuthorizeOptions): Promise<V3OauthCodeResult | { url: string }>
  /** Exchange a single-use authorization code for tokens (grant_type
   *  `authorization_code`). Requires the client_secret (confidential clients
   *  only, per the spec). Stores the access token (setToken) + the refresh
   *  token. Rejects on invalid_client (401) / invalid_grant (400). */
  exchangeCode(code: string, redirectUri: string, opts: { clientSecret: string }): Promise<V3OauthTokenResponse>
  /** Rotate the stored refresh token (grant_type `refresh_token`). Mints a
   *  fresh access + refresh pair; the old refresh token is dead (replaying it
   *  invalidates the whole family server-side). Requires the client_secret. */
  refresh(opts: { clientSecret: string }): Promise<V3OauthTokenResponse>
  /** The stored refresh token, or null. Persist it yourself if the cookie
   *  store isn't enough (server-side connectors). */
  getRefreshToken(): string | null
  /** Store a refresh token (e.g. restored from your own persistence). */
  setRefreshToken(token: string | null): void
}

// The flexible read (w.query): rows keyed by the query's column names. A
// `body` column comes back as a parsed object (like read()); datetimes are
// ISO-8601 UTC. `count` is the number of rows returned.
export interface V3QueryResult {
  rows: Record<string, unknown>[]
  count: number
  /** Present with `explain: true`: what the node read, and how to read less. */
  stats?: { rows_read: number; bytes_read: number; duration_ms: number; hints: string[] }
}

/** One index: up to two fields to look up by, and optionally a number to add up. */
export interface V3KeyIndexSpec {
  by: (string | { field: string; type: 'text' | 'number' })[]
  sum?: string
}

/** A word index: up to four body fields whose words can be searched. */
export interface V3WordIndexSpec {
  text: string[]
}

export type V3IndexSpec = V3KeyIndexSpec | V3WordIndexSpec

export interface V3BlockStatus {
  status: 'old' | 'copying' | 'swapped' | 'done' | 'unknown'
  rows_per_block: number
}

export interface V3NodeIndexStatus {
  enabled: boolean
  tables: Record<string, 'ready' | 'building' | 'pending' | 'unavailable'>
  blocks: Record<string, V3BlockStatus>
}

export interface V3Index extends Partial<V3KeyIndexSpec>, Partial<V3WordIndexSpec> {
  name: string
  /** A ranking lists its knobs and how many settings it keeps instead of `by`. */
  knobs?: string[]
  settings?: number
  status: 'ready' | 'building'
  builtin: boolean
}

// The prepare pass (D73): which post-query minting passes the engine runs on
// the result rows, so a single `query()` returns render-ready rows. The passes
// operate on the rows the SELECT returned (the boundary CTEs already proved the
// reader can read them) — they mint capabilities only for docs in the result.
// All universal primitives (media/HLS/ads/face — D44/D49/D55/D57).
export interface V3PrepareFace {
  /** The column holding the (JOINed) face body, e.g. `profile_body`. */
  bodyField: string
  /** The field in it that is a media ref, e.g. `avatar_ref`. */
  mediaField: string
  /** The author to scope the presign to (default: the row's `author_key`). */
  authorColumn?: string
  /** The row field to set with the presigned URL (default: `avatar_url`). */
  urlField?: string
}

export interface V3Prepare {
  /**
   * Add each row's current body, tags and dates, checking access again. For rows
   * picked from an index; each needs `doc_id` and `author_key`. A row whose
   * document is gone or no longer readable is dropped.
   */
  documents?: boolean
  /** Presign `body.media_refs` (author-scoped) + mint per-reader HLS sigs. */
  media?: boolean
  /** Attach the pinned ad (`ad_mode`/`ad_target`) + the node ad. */
  ads?: boolean
  /** Resolve the author's face media (e.g. the JOINed profile's avatar). */
  face?: V3PrepareFace
}

// The feed read (D69): one page of posts, ranked in SQL, cursor-paged. A post
// carries the resolved media + HLS manifest URLs (in `body.media_refs`), the
// pinned ad (`ad`) + node ad (`node_ad`) joins (the read-time attachment,
// preserved), exact `likes`/`comments` counts, the rank `score`, and the
// author's `profile` + resolved `avatar_url`.
export interface V3FeedPost {
  doc_id: string
  author_key: string
  body: Record<string, unknown>
  tags?: string[]
  created_at: string
  ref_value?: string
  ad_mode?: string
  ad_target?: string
  likes: number
  comments: number
  score: number
  ad?: V3Document
  node_ad?: V3Document
  profile?: Record<string, unknown>
  avatar_url?: string | null
}

// Group role definition — per-service permission map (D58).
// The map IS the scope: each key is a service name (or '*' wildcard / 'group' structural),
// each value is the list of ops granted on that service.
export interface V3GroupRole {
  name: string
  permissions: Record<string, string[]>
}

// Group member definition
export interface V3GroupMemberCR {
  member_key: string
  role: string
}

// App contract request — grants an app access to specific services/permissions.
export interface V3AppCR {
  kind: 'app'
  /** Website origin requesting access */
  app_origin: string
  /** Per-service permissions */
  permissions: Record<string, string[]>
}

// Group contract request — creates or modifies a group with roles, members, policy.
export interface V3GroupCR {
  kind: 'group'
  /** Website origin making the request */
  app_origin: string
  /** Operation: create_group, update_group, join_group, etc. */
  action: string
  /** Group name (create_group) */
  name?: string
  /** Join policy: open, request, invite_only */
  join_policy?: string
  /** Roles with service-specific permissions */
  roles?: V3GroupRole[]
  /** Initial members */
  members?: V3GroupMemberCR[]
  /** Existing group ID (update_group) */
  group_id?: string
}

// Unified contract request — app or group.
export type V3CR = V3AppCR | V3GroupCR

export interface V3User {
  username: string
  phone?: string
  email?: string
  phone_verified?: boolean
  email_verified?: boolean
}

export interface V3LoginResponse {
  token: string
}

// The public people directory (D0, discover-reorg): one row per user whose
// profile face the reader can read (I3). `follower_count` is the unspoofable
// membership aggregate (count of the user's followers group), not a stored
// field. `profile` is the user's face (display_name, bio, avatar_ref,
// banner_ref, …) — the same shape the social app's profile read returns. The
// node stays generic (D60): it returns the universal primitives only — no
// app-specific social signals (mutuals are derived client-side from the
// membership primitive).
export interface V3DirectoryUser {
  username: string
  created_at?: string
  follower_count: number
  profile: Record<string, unknown>
}

export interface V3PeoplePage {
  users: V3DirectoryUser[]
  sort?: 'popular' | 'newest'
  limit: number
  offset: number
}

// ── D80: the public "what groups is user X in?" read ─────────────────────────
// A user's membership in a public-visibility group (followers / community).
// Hidden groups (dm / close-friends) never surface — a reader can never
// enumerate who X is DMing.
export interface V3UserGroupMembership {
  group_id: string
  name: string
  owner: string
  slug: string
  role: string
  joined_at: string
  join_policy: string
  discoverable: boolean
  tags: string[]
}

export interface V3UserGroupsPage {
  groups: V3UserGroupMembership[]
  limit: number
  offset: number
  /** With `count`: how many groups there are over every page, by role. */
  roles?: Record<string, number>
}

export interface V3GroupCount {
  /** People by role, without the group's creator and the `anyone` style rows. */
  joined: Record<string, number>
  my_role: string | null
  /** How many of the given `members` are in the group. */
  matching: number
}

// ── Access health (verifyAccess) ────────────────────────────────────────────
// The confirmatory session verdict. Every store-backed field separates a
// DECISIVE answer (the check ran clean) from `unknown` (the check couldn't run
// — store unreadable). Only decisive negatives drive `actions`; `unknown`
// never does (a failed health CHECK must not be handled like a failed health
// ANSWER — a deploy window must not look like "contract missing").

/** Overall verdict. `inconclusive` = a check couldn't run (store unreadable)
 *  and nothing is decisively wrong — the client takes no action, retries later. */
export type AccessStatus = 'ok' | 'degraded' | 'invalid' | 'inconclusive'

/** Token state. `missing` = no token (not signed in). `expired` = the custom
 *  `expires` claim is in the past. `invalid` = bad signature / malformed / anon. */
export type AccessTokenState = 'valid' | 'expired' | 'invalid' | 'missing'

/** User state. Only checkable with a valid token; `unknown` otherwise or when
 *  the users store is unreadable. */
export type AccessUserState = 'exists' | 'not_found' | 'unknown'

/** Contract state. `not_checked` = the app declared no services (health
 *  probe) — excluded from the verdict. `partial` = some declared services
 *  granted, `missing_services` names the rest. */
export type AccessContractState = 'granted' | 'partial' | 'missing' | 'unknown' | 'not_checked'

/** Ordered recovery actions the client should execute. `reauth` = re-derive
 *  the session through the rooted authenticator (fresh token + contract).
 *  `signout` = terminal (a deleted account can't be re-authed) — clear the
 *  session and show login. Generic by design (D60): no app-specific actions
 *  (e.g. the social app's followers-group heal is the app's own job). */
export type AccessAction = 'reauth' | 'signout'

export interface AccessVerdict {
  status: AccessStatus
  token: AccessTokenState
  user: AccessUserState
  contract: { state: AccessContractState; missing_services: string[] }
  actions: AccessAction[]
  /** Who we verified (only when the token is valid). */
  username: string | null
  provider: string | null
}

export interface VerifyAccessOptions {
  /** The services the calling app needs (it declares its own — the signal is
   *  platform-level, the policy is per-app). Omit for a health probe. */
  services?: string[]
  /** The operations each service must grant to count as "granted" (all must
   *  be permitted). Defaults to ["readAll"]. */
  operations?: string[]
}

// ── Client factory ─────────────────────────────────────────────────────────

/**
 * Create a v3 client instance.
 */
export function createV3Client(options: V3ClientOptions = {}): V3Client {
  const apiOrigin = options.apiOrigin ?? 'https://api.web10.app'
  const rtcServer = options.rtcServer ?? 'rtc.web10.app'
  const state: V3State = {
    apiOrigin,
    token: options.token ?? readTokenCookie(),
    rtcServer,
    iceServers: options.iceServers,
    credentials: options.credentials,
  }

  function post<T>(url: string, body: Record<string, unknown>): Promise<T> {
    return state.credentials ? authPost<T>(url, body, state.credentials) : authPost<T>(url, body)
  }

  function get<T>(url: string, params?: Record<string, unknown>): Promise<T> {
    return state.credentials ? authGet<T>(url, params, state.credentials) : authGet<T>(url, params)
  }

  const indexMisses = new Map<string, number>()

  async function v3Post<T>(action: string, body: V3Body): Promise<T> {
    // Read token from state, falling back to the cookie. authListen sets the
    // cookie but doesn't sync state.token, so cookie fallback is essential.
    const token = state.token ?? readTokenCookie()
    if (!token) {
      throw new Web10Error('No token available. Call login() or setToken() first.', 401)
    }
    return post<T>(`${apiOrigin}/v3/${action}`, { ...body, token })
  }

  // Resolve the canonical app root for App Store registration (D47/D49).
  // When the page declares a same-origin `<link rel="manifest">`, its
  // directory IS the app root — so SPA routes like `/u/alice/p/123` collapse
  // to `/` while subpath apps like `/docs/notes/manifest.json` stay at
  // `/docs/notes/`. Without a manifest link (or if cross-origin/invalid), fall
  // back to the current URL minus query/fragment with trailing `/index.html`
  // collapsed to its directory.
  function resolveAppRegisterUrl(): string {
    const rawUrl = window.location.href.split(/[?#]/)[0]
    const fallback = rawUrl.replace(/\/index\.html$/, '/')
    if (typeof document === 'undefined' || typeof document.querySelector !== 'function') {
      return fallback
    }
    try {
      const manifestHref = document.querySelector('link[rel="manifest"]')?.getAttribute('href')?.trim()
      if (!manifestHref) return fallback
      const pageUrl = new URL(window.location.href)
      const base = document.baseURI || window.location.href
      const manifestUrl = new URL(manifestHref, base)
      if ((manifestUrl.protocol !== 'http:' && manifestUrl.protocol !== 'https:') || manifestUrl.origin !== pageUrl.origin) {
        return fallback
      }
      manifestUrl.search = ''
      manifestUrl.hash = ''
      const lastSlash = manifestUrl.pathname.lastIndexOf('/')
      manifestUrl.pathname = lastSlash >= 0 ? manifestUrl.pathname.slice(0, lastSlash + 1) : '/'
      return manifestUrl.href
    } catch {
      return fallback
    }
  }

  // D49: register this app with the node's app store (best-effort). The
  // identity is the app's canonical URL (derived from `<link rel="manifest">`
  // when present, D47) — query and fragment stripped. The token rides along
  // when present so the node can attribute the visit to a real user (anon
  // pings are dropped at ingest). Fire-and-forget: registration must never
  // block or break app init. The node gates to 1 counted visit per (app, user)
  // per 3h, so re-firing on sign-in is safe (the server dedupes).
  function pingAppRegister(): void {
    if (typeof window === 'undefined' || typeof window.location?.href !== 'string') return
    try {
      const token = state.token ?? readTokenCookie()
      const url = resolveAppRegisterUrl()
      const body: Record<string, unknown> = { url }
      if (token) body.token = token
      fetch(`${apiOrigin}/v3/apps/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body }),
        ...(state.credentials ? { credentials: state.credentials } : {}),
      }).catch(() => {})
    } catch {
      // fetch not available (SSR, test env)
    }
  }

  // ── OAuth 2.0 delegated access (D92, O10) ────────────────────────────────
  // The authorization-code flow for external apps. The consent SCREEN is the
  // authenticator's surface (?oauth=1); this drives the redirect + the token
  // exchange. A delegated token acts as the user under the user's existing
  // contracts + group memberships — no separate scope. Spec:
  // knowledge-base/web10-v3/auth/oauth.md.

  // The client_id for token requests comes from the current delegated token
  // (its `client_id` claim) — the same client that minted the refresh token.
  // Remembers the last-seen value so a refresh still works after the access
  // token has been scrubbed or expired.
  let lastClientId: string | null = null
  function currentClientId(): string | null {
    const payload = state.token ? decodeJwt(state.token) : null
    const cid = (payload as { client_id?: string } | null)?.client_id ?? null
    if (cid) lastClientId = cid
    return cid
  }

  // Refresh tokens are opaque (not JWTs) and outlive any single page, so they
  // get their own cookie slot next to the access-token cookie. Same flags as
  // the token cookie (Secure on HTTPS, SameSite=Lax, 60-day max-age — matching
  // the node's refresh TTL).
  function readRefreshTokenCookie(): string | null {
    const raw = cookieDict()['refresh_token']
    return typeof raw === 'string' && raw ? raw : null
  }
  function setRefreshTokenCookie(token: string | null): void {
    if (typeof document === 'undefined') return
    if (!token) {
      document.cookie = 'refresh_token=;max-age=-1;path=/;'
      return
    }
    const age = 3600 * 24 * 60
    const secure = typeof location !== 'undefined' && location.protocol === 'https:' ? 'Secure;' : ''
    document.cookie = `refresh_token=${encodeURIComponent(token)};${secure}path=/;max-age=${age};SameSite=Lax;`
  }

  const oauthState: { refresh_token: string | null } = { refresh_token: readRefreshTokenCookie() }

  async function oauthTokenRequest(this: V3Client, body: Record<string, unknown>): Promise<V3OauthTokenResponse> {
    // The node's /v3/oauth/token takes a flat JSON body (the v3 convention —
    // every endpoint is POST with a single JSON body). No user token rides
    // along: the client_id + client_secret ARE the credential here.
    const res = await post<V3OauthTokenResponse>(`${apiOrigin}/v3/oauth/token`, body)
    this.setToken(res.access_token)
    currentClientId() // remember the delegated client from the fresh token
    oauthState.refresh_token = res.refresh_token || null
    setRefreshTokenCookie(res.refresh_token || null)
    return res
  }

  const oauth: V3OauthClient = {
    authorize(options) {
      const clientId = options.clientId.trim().toLowerCase()
      if (!clientId) throw new Web10Error('oauth: clientId is required', 400)
      if (!options.redirectUri) throw new Web10Error('oauth: redirectUri is required', 400)
      if (!options.scope?.trim()) throw new Web10Error('oauth: scope is required', 400)
      const params = new URLSearchParams({
        oauth: '1',
        client_id: clientId,
        redirect_uri: options.redirectUri,
        response_type: 'code',
        scope: options.scope,
      })
      if (options.state != null) params.set('state', options.state)
      // The consent screen lives on the authenticator host — the API origin's
      // host with its first label swapped to `auth` (api.web10.app →
      // auth.web10.app; api.localhost → auth.localhost). Overridable.
      const host = apiOrigin.replace(/^https?:\/\//, '').split('/')[0]
      const authHost = host.replace(/^[^.]*\./, 'auth.')
      const protocol = typeof location !== 'undefined' ? location.protocol : 'https:'
      const authOrigin = options.authOrigin ?? `${protocol}//${authHost}`
      const url = `${authOrigin}/?${params.toString()}`

      const inBrowser = typeof window !== 'undefined' && typeof window.open === 'function'
      if (!inBrowser || options.openPopup === false) {
        // Server-side connector (or explicit opt-out): the caller opens the
        // URL itself (redirects the user's browser to it) and handles the
        // callback — the code arrives in the callback's query string.
        return Promise.resolve({ url })
      }

      // Browser: open the consent screen in a popup. After approval the popup
      // navigates to the app's own redirect_uri with ?code= — we watch the
      // popup's href for that landing (deny lands with ?error=access_denied).
      return new Promise<V3OauthCodeResult>((resolve, reject) => {
        const popup = window.open(url, 'web10-oauth-consent', 'width=480,height=720,scrollbars=yes')
        if (!popup) {
          reject(new Web10Error('Popup blocked — allow popups and try again', 400))
          return
        }
        let settled = false
        let poll: ReturnType<typeof setInterval> | null = null
        const cleanup = () => {
          if (poll) clearInterval(poll)
        }
        const fail = (message: string) => {
          if (settled) return
          settled = true
          cleanup()
          reject(new Web10Error(message, 400))
        }
        const succeed = (code: string, state: string | null) => {
          if (settled) return
          settled = true
          cleanup()
          resolve({ code, state })
        }
        poll = setInterval(() => {
          let href = ''
          try {
            href = popup.location?.href ?? ''
          } catch {
            // Cross-origin before the redirect lands — not there yet.
            return
          }
          if (!href) return
          if (popup.closed) {
            // Give a final navigation a beat before declaring failure.
            setTimeout(() => fail('Consent window closed'), 250)
            return
          }
          try {
            const u = new URL(href)
            const code = u.searchParams.get('code')
            if (code) {
              succeed(code, u.searchParams.get('state'))
              return
            }
            const error = u.searchParams.get('error')
            if (error) {
              fail(error === 'access_denied' ? 'Consent denied by the user' : `OAuth error: ${error}`)
            }
          } catch {
            // Unparseable href mid-navigation — keep polling.
          }
        }, 500)
        setTimeout(() => fail('Consent timed out'), options.timeoutMs ?? 60000)
      })
    },

    exchangeCode(code, redirectUri, opts) {
      if (!code) throw new Web10Error('oauth: code is required', 400)
      if (!opts?.clientSecret) throw new Web10Error('oauth: clientSecret is required', 400)
      const cid = lastClientId ?? currentClientId()
      if (!cid) throw new Web10Error('No delegated token in use — run authorize() + exchangeCode() first.', 401)
      return oauthTokenRequest.call(client, {
        grant_type: 'authorization_code',
        client_id: cid,
        client_secret: opts.clientSecret,
        code,
        redirect_uri: redirectUri,
      })
    },

    refresh(opts) {
      if (!opts?.clientSecret) throw new Web10Error('oauth: clientSecret is required', 400)
      const stored = oauthState.refresh_token ?? readRefreshTokenCookie()
      if (!stored) throw new Web10Error('No refresh token stored. Run authorize() + exchangeCode() first.', 401)
      const cid = lastClientId ?? currentClientId()
      if (!cid) throw new Web10Error('No delegated token in use — run authorize() + exchangeCode() first.', 401)
      return oauthTokenRequest.call(client, {
        grant_type: 'refresh_token',
        client_id: cid,
        client_secret: opts.clientSecret,
        refresh_token: stored,
      })
    },

    getRefreshToken() {
      return oauthState.refresh_token ?? readRefreshTokenCookie()
    },

    setRefreshToken(token) {
      oauthState.refresh_token = token
      setRefreshTokenCookie(token)
    },
  }

  const client: V3Client = {
    // ── Token management ──────────────────────────────────────────────────

    get state() {
      return { ...state }
    },

    setToken(token: string): void {
      state.token = token
      setTokenCookie(token)
      // D49: re-fire the register ping now that a real user is signed in —
      // the init ping may have been anon (pre-sign-in) and dropped at ingest.
      pingAppRegister()
    },

    scrubToken(): void {
      state.token = null
      scrubTokenCookie()
    },

    readToken(): TokenPayload | null {
      const current = readTokenCookie() ?? state.token
      return current ? decodeJwt(current) : null
    },

    isSignedIn(): boolean {
      const current = readTokenCookie() ?? state.token
      return current != null && current !== ''
    },

    signOut(): void {
      this.scrubToken()
    },

    // ── OAuth 2.0 delegated access (D92, O10) ───────────────────────────────
    oauth,

    // ── Auth ───────────────────────────────────────────────────────────────

    async login(username: string, password: string, site?: string): Promise<V3LoginResponse> {
      const res = await post<V3LoginResponse>(
        `${apiOrigin}/v3/login`,
        { username, password, site: site ?? window?.location?.hostname ?? 'web10' },
      )
      this.setToken(res.token)
      return res
    },

    async signup(username: string, password: string, phone?: string, email?: string, analytics_context?: string): Promise<V3User> {
      return post<V3User>(
        `${apiOrigin}/v3/signup`,
        { username, password, phone, email, ...(analytics_context ? { analytics_context } : {}) },
      )
    },

    async getProfile(): Promise<V3User> {
      return v3Post<V3User>('profile', {})
    },

    /**
     * The confirmatory access-health check. The server runs the ACTUAL checks
     * (token decode, user lookup, app-contract check) and returns a typed
     * verdict + ordered recovery `actions`. Generic by design (D60): it checks
     * only universal legs — it does NOT know about any app's groups. The app's
     * `verifyAndRecover` executes those actions — the client never guesses from
     * status codes. Read-only and idempotent; safe to call at mount and after
     * any failure.
     */
    async verifyAccess(options: VerifyAccessOptions = {}): Promise<AccessVerdict> {
      const body: Record<string, unknown> = {}
      if (options.services?.length) body.services = options.services
      if (options.operations?.length) body.operations = options.operations
      return v3Post<AccessVerdict>('access/verify', body)
    },

    async changePassword(currentPassword: string, newPassword: string): Promise<{ status: string }> {
      return v3Post<{ status: string }>('change-pass', { password: currentPassword, new_pass: newPassword })
    },

    async changePhone(phone: string): Promise<{ phone: string }> {
      return v3Post<{ phone: string }>('change-phone', { phone })
    },

    async setEmail(email: string): Promise<{ email: string }> {
      return v3Post<{ email: string }>('set-email', { email })
    },

    async verifyPhone(code: string): Promise<{ phone_verified: boolean }> {
      return v3Post<{ phone_verified: boolean }>('verify-phone', { code })
    },

    async verifyEmail(code: string): Promise<{ email_verified: boolean }> {
      return v3Post<{ email_verified: boolean }>('verify-email', { code })
    },

    async sendCode(): Promise<{ sent: boolean }> {
      return v3Post<{ sent: boolean }>('send_code', {})
    },

    async setRecoveryPhone(phone: string): Promise<{ phone_number: string }> {
      return v3Post<{ phone_number: string }>('set_recovery_phone', { query: { phone } })
    },

    // ── CRUD with groups ──────────────────────────────────────────────────

    async create(
      collection: string,
      body: Record<string, unknown>,
      opts?: { groups?: string[]; ad_preference?: V3AdPreference; ref_value?: string; author_as?: string },
    ): Promise<V3Document> {
      const payload: V3Body = { service: collection, body }
      if (opts?.groups) payload.groups = opts.groups
      if (opts?.ad_preference) payload.ad_preference = opts.ad_preference
      // The ref pattern: a reaction/comment points at its target post via
      // ref_value (the target's doc_id). A top-level field on the create
      // request (not in the body) — the server stores it in the ref_value
      // column, which the read's ref filter + engagement counts key off.
      if (opts?.ref_value) payload.ref_value = opts.ref_value
      // Group-as-author: post as a group instead of as yourself. When set,
      // the doc's author_key is the group_id and posted_by is the JWT
      // username. The caller must hold a role in the group that grants
      // `create` on the service (Gate 1), and the group must be able to
      // write in each target group (Gate 2).
      if (opts?.author_as) payload.author_as = opts.author_as
      return v3Post<V3Document>('create', payload)
    },

    async read(
      collection: string,
      opts: { groups: string[]; limit?: number; offset?: number; ref?: string | string[]; sort?: PowerMeanSort; tags?: string[]; cursor?: string; order?: "asc" | "desc"; surface?: string },
    ): Promise<V3Document[]> {
      const payload: V3Body = { service: collection, groups: opts.groups }
      if (opts.limit != null) payload.limit = opts.limit
      if (opts.offset != null) payload.offset = opts.offset
      // The ref filter (the flexible read, phase 1): return only the docs whose
      // ref_value matches. A single doc_id or a list (the engagement-count
      // shape). Routed through the safe-query engine server-side.
      if (opts.ref != null) payload.ref = opts.ref
      // The power-mean ranking (the feed knobs, server-side — D36): when
      // present, the node scores every readable post and returns pre-sorted
      // results, so a knob twist is a re-read, not a client-side shuffle.
      if (opts.sort != null) payload.sort = opts.sort
      // The generic server-side tag filter (has(tags, …)): return only docs
      // that carry EVERY given tag. A platform primitive — any service's read
      // can filter by its own tags. The Shorts feed is the first consumer
      // (["short"]); the render-time gate on the client stays the backstop.
      if (opts.tags != null) payload.tags = opts.tags
      // Cursor paging for the ref read (the comment thread, comments.md): a
      // keyset cursor ("created_at|doc_id" of the previous page's last row) +
      // the page order. The server orders by created_at (tie-broken by doc_id)
      // and returns the next page after the cursor.
      if (opts.cursor != null) payload.cursor = opts.cursor
      if (opts.order != null) payload.order = opts.order
      // The surface label (D86): the screen the app shows the content on
      // ("feed" / "shorts" / "discover" / …). When present + the reader is
      // verified, the node logs a delivery impression per returned doc — the
      // server-side, un-gameable floor. The node stores the label verbatim
      // (D60: the app owns the surface's meaning).
      if (opts.surface != null) payload.surface = opts.surface
      // Anon-capable (like the node's read endpoint, `user_or_anon`): the
      // token rides along when present, but a missing token reads as the
      // node's anon member (the public board — D58 `anyone` grant). This is
      // what lets a signed-out visitor read the discover board + a public
      // post's permalink without a token. The node still enforces I3: anon
      // only gets what the `anyone`/`authenticated` grants allow.
      const token = state.token ?? readTokenCookie()
      if (token) payload.token = token
      return post<V3Document[]>(`${apiOrigin}/v3/read`, payload)
    },

    // The engagement-count shape: {ref_value: count} for these posts. The
    // server runs GROUP BY ref_value through the safe-query engine (exact for
    // the caller's readable groups, no cap) — the feed/trending server-side
    // count that replaces "read a capped sample, count client-side."
    // Anon-capable (same rule as `read`).
    async readRefCounts(
      collection: string,
      opts: { groups: string[]; ref: string | string[] },
    ): Promise<Record<string, number>> {
      const payload: V3Body = { service: collection, groups: opts.groups, ref: opts.ref, count: true }
      const token = state.token ?? readTokenCookie()
      if (token) payload.token = token
      return post<Record<string, number>>(`${apiOrigin}/v3/read`, payload)
    },

    // The D86 client-signal: record a `viewport` (the reader saw the doc for
    // Ns / M%), a `click` (a CTA tapped), or an app-defined event type. The
    // node gates it on a preceding delivery (the reader must have been served
    // this doc on this surface) + dedupes per (doc, reader, surface, type) per
    // window — so a reader cannot report on a doc they were never shown, and a
    // re-report within the window is a no-op. Anon is rejected (only a
    // verified reader is counted). The `payload` is a JSON string the app fills
    // (e.g. `{"watched_ms":1000,"duration_ms":60000}`) — the node stores it
    // verbatim, content-free (D60: the app owns the payload's meaning).
    // Fire-and-forget from the UI: a failure never blocks the surface.
    async trackContentEvent(
      docId: string,
      opts: { service: string; surface: string; type: string; payload?: string },
    ): Promise<{ doc_id: string; recorded: boolean }> {
      const payload: V3Body = {
        doc_id: docId,
        service: opts.service,
        surface: opts.surface,
        type: opts.type,
      }
      if (opts.payload != null) payload.payload = opts.payload
      const token = state.token ?? readTokenCookie()
      if (token) payload.token = token
      return post<{ doc_id: string; recorded: boolean }>(`${apiOrigin}/v3/trackContentEvent`, payload)
    },

    // The D86 creator's own content metrics — the dashboard's data source.
    // I3-bound by construction: the node scopes the aggregate to docs the
    // caller AUTHORED, so a creator can only ever see their own content's
    // events. Returns one row per (doc, surface, day); the client aggregates
    // up to totals / per-surface / time-series / per-doc. `service` is the
    // content service (e.g. "posts"); `windowDays` the trailing window.
    async contentAnalytics(
      opts: { service: string; windowDays?: number },
    ): Promise<{ rows: V3ContentEventRow[]; count: number }> {
      const payload: V3Body = { service: opts.service }
      if (opts.windowDays != null) payload.window_days = opts.windowDays
      const token = state.token ?? readTokenCookie()
      if (token) payload.token = token
      return post<{ rows: V3ContentEventRow[]; count: number }>(`${apiOrigin}/v3/contentAnalytics`, payload)
    },

    // The on-surface view metrics (D86): **impressions** (total delivery
    // events) + **reach** (distinct readers) per doc, read by the VIEWER for
    // docs they can read. Anon-capable (a signed-out visitor on the public
    // board sees the metrics too). I3-scoped server-side: a doc only returns
    // metrics if it is in one of the reader's readable groups for the service.
    // Returns {doc_id: {impressions, reach}}; a doc with no events is absent
    // (treat absent as 0). This is the SAME object the D86 engine records (the
    // delivery impression) — one source of truth with the dashboard.
    async contentViews(
      opts: { service: string; docIds: string[]; groups: string[] },
    ): Promise<Record<string, { impressions: number; reach: number }>> {
      const payload: V3Body = { service: opts.service, doc_ids: opts.docIds, groups: opts.groups }
      const token = state.token ?? readTokenCookie()
      if (token) payload.token = token
      return state.credentials
        ? authPost<Record<string, { impressions: number; reach: number }>>(
            `${apiOrigin}/v3/contentViews`,
            payload,
            state.credentials,
          )
        : authPost<Record<string, { impressions: number; reach: number }>>(
            `${apiOrigin}/v3/contentViews`,
            payload,
          )
    },

    async readById(
      docId: string,
      collection: string,
      opts?: { surface?: string },
    ): Promise<V3Document> {
      // The API merged read-by-id into read (optional doc_id param, #537) —
      // the doc_id path returns a single document, not an array.
      // Anon-capable (same rule as `read`): a public post's permalink resolves
      // for a signed-out visitor (the node's read-by-id path is `user_or_anon`
      // and resolves media server-side).
      const payload: V3Body = { doc_id: docId, service: collection }
      // The D86 surface label: when present, the node logs a delivery
      // impression for this doc (the read path's delivery capture — the
      // watch/short/permalink "view").
      if (opts?.surface != null) payload.surface = opts.surface
      const token = state.token ?? readTokenCookie()
      if (token) payload.token = token
      return post<V3Document>(`${apiOrigin}/v3/read`, payload)
    },

    /**
     * The flexible read — write a ClickHouse SELECT over your services and
     * the node runs it. Read-only by construction: the safe-query engine
     * rejects anything but a single SELECT, raw node tables, and table
     * functions before anything executes. Every service name you reference
     * is replaced by an API-built boundary CTE filtered to the groups you
     * can read that service in — so aggregations, self-joins, subqueries,
     * and your own CTEs are all fair game, and none of them can leak past
     * your groups (the raw tables are unreachable, a wall not a membrane).
     *
      * Each service CTE exposes: `doc_id`, `author_key`, `body` (JSON string —
      * use `JSONExtractString(body, 'field', 'value')` for fields),
      * `ref_value`, `tags`, `created_at`, `updated_at`, `group_id` (the group
      * the doc row belongs to — a doc in N readable groups returns N rows).
     *
     * **Alias every table-qualified column you SELECT** (`p.body AS body`,
     * `p.author_key AS author_key`, …). ClickHouse names a result column after
     * the qualified expression (`p.body`) whenever another joined table in
     * scope exposes a same-named column — and the row keys are the contract
     * the `prepare` pass and your code read (`body` / `author_key` /
     * `ad_mode`). Unaliased, a JOINed same-named column silently mangles the
     * keys (no error — the row just looks empty).
     *
     * Works without a token (anon reads the public board) — the same rule as
     * `read`. An unbounded query gets `LIMIT 1000` appended server-side; a
     * LIMIT you write is honored as-is.
     *
     * @example Trending posts — cross-service self-join + aggregation:
     * ```ts
     * const { rows } = await w.query(`
     *   SELECT p.doc_id, p.author_key, count() AS reactions
     *   FROM posts p
     *   JOIN reactions r ON r.ref_value = p.doc_id
     *   GROUP BY p.doc_id, p.author_key
     *   ORDER BY reactions DESC
     *   LIMIT 20
     * `)
     * ```
     *
     * @example Reaction breakdown by type — JSON body fields:
     * ```ts
     * const { rows } = await w.query(`
     *   SELECT JSONExtractString(body, 'reaction_type', 'value') AS type, count() AS n
     *   FROM reactions
     *   WHERE ref_value = '<the post's doc_id>'
     *   GROUP BY type
     * `)
     * ```
     *
     * @example Your own CTEs + subqueries:
     * ```ts
     * const { rows } = await w.query(`
     *   WITH hot AS (
     *     SELECT ref_value, count() AS n FROM reactions GROUP BY ref_value HAVING n > 10
     *   )
     *   SELECT p.doc_id, p.body
     *   FROM posts p
     *   WHERE p.doc_id IN (SELECT ref_value FROM hot)
     *   ORDER BY p.created_at DESC
     * `)
     * ```
     *
      * @param sql — a single ClickHouse SELECT over service names.
      * @param opts.groups — scope the read to specific group IDs (default: all
      *   the reader's groups, the "me" semantics of `read`).
      * @param opts.withGroupMeta — opt in to the `group_meta` boundary CTE so
      *   the query can `JOIN group_meta gm ON <svc>.group_id = gm.group_id`
      *   and read `gm.member_count`, `gm.join_policy`, `gm.discoverable`.
      *   Groups the reader can't read are present but NULLed out (sort them
      *   last; they reveal nothing but existence). Without this flag
      *   `group_meta` is rejected as an unknown table.
      *
      * @example Sort groups by legit audience size:
      * ```ts
      * const { rows } = await w.query(`
      *   SELECT gm.group_id, gm.member_count, gm.join_policy, gm.discoverable
      *   FROM group_meta gm
      *   ORDER BY gm.member_count DESC
      *   LIMIT 20
      * `, { withGroupMeta: true })
      * ```
      */
    async query(sql: string, opts?: { groups?: string[]; prepare?: V3Prepare; withGroupMeta?: boolean; surface?: string; contentService?: string; explain?: boolean }): Promise<V3QueryResult> {
      const payload: Record<string, unknown> = { sql }
      if (opts?.groups) payload.groups = opts.groups
      if (opts?.withGroupMeta) payload.withGroupMeta = true
      // The prepare pass (D73): the engine mints the result rows (media + HLS
      // + ads + face) so the query returns render-ready rows in one round-trip.
      if (opts?.prepare) payload.prepare = opts.prepare
      // The D86 surface label + content service: when present, the node logs a
      // delivery impression per returned doc (the query-path analog of the read
      // path's delivery capture — the feed-as-query, D73). The app declares the
      // content service it's showing (the feed's `posts`).
      if (opts?.surface != null) payload.surface = opts.surface
      if (opts?.explain) payload.explain = true
      if (opts?.contentService != null) payload.content_service = opts.contentService
      // Anon-capable (like the read endpoint): the token rides along when
      // present, but a missing token reads as the node's anon member.
      const token = state.token ?? readTokenCookie()
      if (token) payload.token = token
      return state.credentials
        ? authPost<V3QueryResult>(`${apiOrigin}/v3/query`, payload, state.credentials)
        : authPost<V3QueryResult>(`${apiOrigin}/v3/query`, payload)
    },

    /**
     * Add indexes to a service, so lookups and totals stay fast on a big node.
     * Safe to repeat. Needs the node's admin; others can use `listIndexes`.
     *
     * ```ts
     * await w.declareIndexes('reviews', { by_product: { by: ['product_id'], sum: 'stars' } })
     * await w.query('SELECT product_id, total / n AS stars FROM reviews.by_product_totals')
     * ```
     */
    async declareIndexes(service: string, indexes: Record<string, V3IndexSpec | V3RankingSpec>): Promise<V3Index[]> {
      return (await v3Post<{ indexes: V3Index[] }>('indexes/declare', { service, indexes })).indexes
    },

    /** A service's indexes, including the ones every service has, and their status. */
    async listIndexes(service: string): Promise<V3Index[]> {
      return (await post<{ indexes: V3Index[] }>(`${apiOrigin}/v3/indexes/list`, { service })).indexes
    },

    /** Remove a declared index. Documents are untouched. Needs the node's admin. */
    async removeIndex(service: string, name: string): Promise<V3Index[]> {
      return (await v3Post<{ indexes: V3Index[] }>('indexes/remove', { service, name })).indexes
    },

    /** Built-in fast tables and read-block layout status. Needs the node's admin. */
    async nodeIndexStatus(): Promise<V3NodeIndexStatus> {
      return v3Post<V3NodeIndexStatus>('indexes/status', {})
    },

    /**
     * Read through an index, or the plain way when this node cannot yet: an older
     * node, an index nobody declared, or one still building. A miss is remembered
     * for 30 seconds under `name`, so an app does not ask twice for every read.
     */
    async indexed<T>(name: string, fast: () => Promise<T>, plain: () => Promise<T>): Promise<T> {
      if ((indexMisses.get(name) ?? 0) > Date.now()) return plain()
      try {
        return await fast()
      } catch (error) {
        const status = error instanceof Web10Error ? error.status : 0
        if (![403, 404, 409].includes(status)) throw error
        console.log('[wapi] index read unavailable, reading the plain way:', name, status)
        indexMisses.set(name, Date.now() + 30_000)
        return plain()
      }
    },

    /**
     * The public people directory (D0, discover-reorg): a paged,
     * follower-ranked list of users whose profile face the reader can read.
     * Anon-capable (like `query` / `read`): the token rides along when present,
     * but a missing token reads as the node's anon member (the public subset).
     * A signed-in reader sees more (their follows + the public subset).
     */
    async listPeopleDirectory(opts?: { limit?: number; offset?: number; sort?: 'popular' | 'newest'; q?: string }): Promise<V3PeoplePage> {
      const payload: Record<string, unknown> = {}
      if (opts?.limit != null) payload.limit = opts.limit
      if (opts?.offset != null) payload.offset = opts.offset
      if (opts?.sort != null) payload.sort = opts.sort
      // Part of a handle or display name. An older node ignores it, so filter the page too.
      if (opts?.q) payload.q = opts.q
      const token = state.token ?? readTokenCookie()
      if (token) payload.token = token
      return post<V3PeoplePage>(`${apiOrigin}/v3/users/directory`, payload)
    },

    async update(
      docId: string,
      body: Record<string, unknown>,
      opts?: { groups?: string[]; ad_preference?: V3AdPreference; author_as?: string },
    ): Promise<V3Document> {
      const payload: V3Body = { doc_id: docId, body }
      if (opts?.author_as) payload.author_as = opts.author_as
      if (opts?.groups) payload.groups = opts.groups
      if (opts?.ad_preference) payload.ad_preference = opts.ad_preference
      return v3Post<V3Document>('update', payload)
    },

    /** Read or set one target without enumerating/replacing other attachments. */
    async documentAttachment(
      docId: string,
      groupId: string,
      opts?: { author_as?: string; attached?: boolean },
    ): Promise<{ doc_id: string; group_id: string; attached: boolean; pending_groups?: string[] }> {
      return v3Post('attachment', { doc_id: docId, group_id: groupId, ...opts })
    },

    async delete(docId: string, opts?: { author_as?: string }): Promise<{ doc_id: string; status: string }> {
      const payload: V3Body = { doc_id: docId }
      if (opts?.author_as) payload.author_as = opts.author_as
      return v3Post<{ doc_id: string; status: string }>('delete', payload)
    },

    // ── App contracts (per-app with per-service permissions) ──────────────

    async addAppContract(
      allowedOrigin: string,
      permissions: Record<string, string[]>,
    ): Promise<V3ServiceContract> {
      return v3Post<V3ServiceContract>('app-contracts/add', {
        allowed_origin: allowedOrigin,
        permissions,
      })
    },

    async listAppContracts(): Promise<V3ServiceContract[]> {
      return v3Post<V3ServiceContract[]>('app-contracts/list', {})
    },

    async revokeAppContract(allowedOrigin?: string): Promise<{ status: string }> {
      const payload: V3Body = {}
      if (allowedOrigin) payload.allowed_origin = allowedOrigin
      return v3Post<{ status: string }>('app-contracts/revoke', payload)
    },

    // ── Reviews (approval before publishing, D133) ────────────────────────

    async reviewQueue(opts?: {
      group_id?: string
      service?: string
      status?: V3ReviewStatus
      limit?: number
      offset?: number
    }): Promise<V3ReviewPage> {
      const payload: V3Body = {}
      if (opts?.group_id) payload.group_id = opts.group_id
      if (opts?.service) payload.service = opts.service
      if (opts?.status) payload.status = opts.status
      if (opts?.limit !== undefined) payload.limit = opts.limit
      if (opts?.offset !== undefined) payload.offset = opts.offset
      return v3Post<V3ReviewPage>('reviews/queue', payload)
    },

    async decideReview(
      docId: string,
      groupIds: string[],
      decision: V3ReviewDecision,
      opts?: { version?: string; note?: string },
    ): Promise<{ doc_id: string; groups: Record<string, V3ReviewStatus | { error: string }> }> {
      const payload: V3Body = { doc_id: docId, group_ids: groupIds, decision }
      if (opts?.version !== undefined) payload.version = opts.version
      if (opts?.note !== undefined) payload.note = opts.note
      return v3Post('reviews/decide', payload)
    },

    async myReviews(opts?: {
      service?: string
      status?: V3ReviewStatus
      limit?: number
      offset?: number
    }): Promise<V3ReviewPage> {
      const payload: V3Body = {}
      if (opts?.service) payload.service = opts.service
      if (opts?.status) payload.status = opts.status
      if (opts?.limit !== undefined) payload.limit = opts.limit
      if (opts?.offset !== undefined) payload.offset = opts.offset
      return v3Post<V3ReviewPage>('reviews/mine', payload)
    },

    // ── Groups ────────────────────────────────────────────────────────────

    async createGroup(
      name: string,
      joinPolicy: string,
      roles: Record<string, unknown>[],
      members: { member_key: string; role?: string }[],
      opts?: { discoverable?: boolean; tags?: string[]; membership_visibility?: string },
    ): Promise<{ group_id: string }> {
      const payload: V3Body = {
        name,
        join_policy: joinPolicy,
        roles,
        members,
      }
      if (opts?.discoverable !== undefined) payload.discoverable = opts.discoverable
      if (opts?.tags) payload.tags = opts.tags
      // D80: whether who's in the group is publicly enumerable ('public' /
      // 'hidden'). Omitted → the node's default ('hidden'), so callers that
      // don't pass it get today's behavior.
      if (opts?.membership_visibility) payload.membership_visibility = opts.membership_visibility
      return v3Post<{ group_id: string }>('groups/create', payload)
    },

    async getGroup(groupId: string): Promise<V3Group> {
      return v3Post<V3Group>('groups/get', { group_id: groupId })
    },

    async getMyGroups(opts?: { tags?: string[]; author_as?: string; service?: string }): Promise<V3Group[]> {
      const payload: V3Body = {}
      if (opts?.tags) payload.tags = opts.tags
      if (opts?.author_as) payload.author_as = opts.author_as
      if (opts?.service) payload.service = opts.service
      return v3Post<V3Group[]>('groups/list', payload)
    },

    async getGroupsManages(): Promise<V3Group[]> {
      return v3Post<V3Group[]>('groups/manages', {})
    },

    async updateGroup(
      groupId: string,
      opts?: { join_policy?: string; roles?: Record<string, unknown>[]; discoverable?: boolean; tags?: string[]; membership_visibility?: string },
    ): Promise<V3Group> {
      const payload: V3Body = { group_id: groupId }
      if (opts?.join_policy) payload.join_policy = opts.join_policy
      if (opts?.roles) payload.roles = opts.roles
      if (opts?.discoverable !== undefined) payload.discoverable = opts.discoverable
      if (opts?.tags) payload.tags = opts.tags
      // D80: 'public' / 'hidden'. Omitted → the node leaves it unchanged
      // (backward compatible — callers that don't pass it get today's behavior).
      if (opts?.membership_visibility !== undefined) payload.membership_visibility = opts.membership_visibility
      return v3Post<V3Group>('groups/update', payload)
    },

    /**
     * Reconcile a group contract against a canonical spec (the "the app owns
     * its own contracts" primitive). Reads the contract's current shape
     * (`getGroup` + `getGroupMembers`), diffs it against `spec`
     * ({@link diffGroupContract}), and — when it has drifted — applies the
     * ADDITIVE heal: missing roles are appended to the contract's role set,
     * missing member rows are added, missing tags are appended, and a drifted
     * join policy is reset to the spec's. It NEVER removes or rewrites what the
     * owner has set (a role whose permissions differ is reported in the diff,
     * not auto-corrected — that's the owner's call). Idempotent: a contract
     * already in sync is left untouched (no writes).
     *
     * This is what lets an app guarantee its own preconditions: "check every
     * contract I need; if it is not equal to the shape I need, heal it" — so a
     * contract created before a role existed (or otherwise drifted) self-heals
     * on the next sign-in instead of silently breaking the app.
     */
    async reconcileGroupContract(
      groupId: string,
      spec: V3GroupContractSpec,
    ): Promise<{ inSync: boolean; diff: V3GroupContractDiff; healed: boolean }> {
      const [group, members] = await Promise.all([
        this.getGroup(groupId),
        this.getGroupMembers(groupId),
      ])
      const diff = diffGroupContract(spec, {
        roles: group.roles as V3GroupRole[] | undefined,
        members,
        join_policy: group.join_policy,
        tags: group.tags,
      })
      if (diff.inSync) return { inSync: true, diff, healed: false }

      // One updateGroup for the contract-level fields (roles / join_policy /
      // tags). `updateGroup` REPLACES the field it is given, so send the FULL
      // merged value (current + the missing pieces) — never just the delta.
      const updateOpts: { join_policy?: string; roles?: Record<string, unknown>[]; tags?: string[] } = {}
      if (diff.missingRoles.length || diff.rolePermissionGaps.length) {
        // The merge returns typed roles; the updateGroup wire type is the loose
        // Record shape (the SDK's role API boundary) — cast through unknown.
        updateOpts.roles = mergeGroupRolesForReconcile(
          group.roles as V3GroupRole[] | undefined,
          spec.roles,
          diff,
        ) as unknown as Record<string, unknown>[]
      }
      if (diff.joinPolicyDrifted && spec.join_policy) {
        updateOpts.join_policy = spec.join_policy
      }
      if (diff.missingTags.length) {
        updateOpts.tags = [...(group.tags ?? []), ...diff.missingTags]
      }
      if (Object.keys(updateOpts).length) {
        await this.updateGroup(groupId, updateOpts)
      }
      // Member rows are additive one-at-a-time (a missing reserved row the app
      // requires). Existing rows are never touched.
      for (const m of diff.missingMembers) {
        await this.addGroupMember(groupId, m.member_key, m.role)
      }
      return { inSync: false, diff, healed: true }
    },

    async deleteGroup(groupId: string): Promise<{ group_id: string; status: string }> {
      return v3Post<{ group_id: string; status: string }>('groups/delete', { group_id: groupId })
    },

    /**
     * Re-point a group's ownership to its creator (the "dead group" heal).
     * The node derives the creator from the group_id and re-points the
     * creator's member row to the `owner` role, so a group whose creator row
     * drifted to a non-owner role (or a key form the node doesn't resolve)
     * becomes editable/deletable again. Gated server-side on creator ==
     * caller. Idempotent.
     */
    async healGroupOwner(groupId: string): Promise<{ group_id: string; status: string }> {
      return v3Post<{ group_id: string; status: string }>('groups/heal-owner', { group_id: groupId })
    },

    async joinGroup(groupId: string, opts?: { author_as?: string }): Promise<V3GroupMember | { group_id: string; status: string }> {
      return v3Post<V3GroupMember | { group_id: string; status: string }>('groups/join', { group_id: groupId, ...(opts?.author_as ? { author_as: opts.author_as } : {}) })
    },

    /** Local accounts this account may act as (the node identity grant). */
    async listIdentities(): Promise<V3IdentityGrant> {
      return v3Post<V3IdentityGrant>('identities/list', {})
    },

    /** Create an ordinary local account. Requires the node identity grant. */
    async createAccount(account: V3NewAccount): Promise<{ username: string; created_by: string }> {
      return v3Post<{ username: string; created_by: string }>('identities/create', { ...account })
    },

    async requestJoin(groupId: string): Promise<{ group_id: string; status: string }> {
      // Same endpoint as joinGroup — the API checks join_policy and creates
      // a pending request for non-open groups. The KB documents this as a
      // separate call; we expose it separately for intent clarity.
      return v3Post<{ group_id: string; status: string }>('groups/join', { group_id: groupId })
    },

    async leaveGroup(groupId: string, opts?: { author_as?: string }): Promise<V3GroupMember> {
      return v3Post<V3GroupMember>('groups/leave', { group_id: groupId, ...(opts?.author_as ? { author_as: opts.author_as } : {}) })
    },

    async getGroupMembers(groupId: string, opts?: { limit?: number; offset?: number }): Promise<V3GroupMember[]> {
      const body: Record<string, unknown> = { group_id: groupId }
      if (opts?.limit != null) body.limit = opts.limit
      if (opts?.offset != null) body.offset = opts.offset
      return v3Post<V3GroupMember[]>('groups/members/list', body)
    },

    /**
     * D80: the public "what groups is user X in?" read. Anon-capable (like
     * `listPeopleDirectory`): the token rides along when present, but a missing
     * token reads as the node's anon member. Returns the user's memberships in
     * **public-visibility groups only** (followers / community) — hidden groups
     * (dm / close-friends) never surface. `tag` filters to one tag (e.g. the
     * followers tag for the following-list). Paged (limit / offset).
     */
    async byUserGroups(
      user: string,
      opts?: { tag?: string; limit?: number; offset?: number; count?: boolean },
    ): Promise<V3UserGroupsPage> {
      return get<V3UserGroupsPage>(`${apiOrigin}/v3/groups/by-user`, {
        user,
        tag: opts?.tag,
        limit: opts?.limit,
        offset: opts?.offset,
        ...(opts?.count ? { count: 'true' } : {}),
      })
    },

    /**
     * Member counts for up to 100 groups in one request, with the reader's own role in
     * each. `members` also asks how many of those people are in each group. A group whose
     * members the reader may not list is missing from the answer.
     */
    async countGroupMembers(groupIds: string[], opts?: { members?: string[] }): Promise<Record<string, V3GroupCount>> {
      const body: Record<string, unknown> = { group_ids: groupIds }
      if (opts?.members?.length) body.members = opts.members
      const token = state.token ?? readTokenCookie()
      if (token) body.token = token
      return (await post<{ groups: Record<string, V3GroupCount> }>(`${apiOrigin}/v3/groups/members/count`, body)).groups
    },

    async addGroupMember(
      groupId: string,
      memberKey: string,
      role: string,
    ): Promise<V3GroupMember> {
      return v3Post<V3GroupMember>('groups/members/add', {
        group_id: groupId,
        member_key: memberKey,
        role,
      })
    },

    async removeGroupMember(
      groupId: string,
      memberKey: string,
    ): Promise<V3GroupMember> {
      return v3Post<V3GroupMember>('groups/members/remove', {
        group_id: groupId,
        member_key: memberKey,
      })
    },

    async inviteMember(
      groupId: string,
      memberKey: string,
      role: string,
    ): Promise<V3InviteResponse> {
      return v3Post<V3InviteResponse>('groups/invite', {
        group_id: groupId,
        member_key: memberKey,
        role,
      })
    },

    async acceptInvite(groupId: string): Promise<V3GroupMember> {
      return v3Post<V3GroupMember>('groups/accept-invite', { group_id: groupId })
    },

    async declineInvite(groupId: string): Promise<{ group_id: string; status: string }> {
      return v3Post<{ group_id: string; status: string }>('groups/decline-invite', { group_id: groupId })
    },

    // ── Join request management (owner/moderator) ──────────────────────────

    async getJoinRequests(groupId: string): Promise<V3JoinRequest[]> {
      return v3Post<V3JoinRequest[]>('groups/requests/join/list', { group_id: groupId })
    },

    async approveJoinRequest(
      groupId: string,
      requesterKey: string,
    ): Promise<{ group_id: string; requester_key: string; status: string }> {
      return v3Post<{ group_id: string; requester_key: string; status: string }>('groups/requests/join/approve', {
        group_id: groupId,
        requester_key: requesterKey,
      })
    },

    async denyJoinRequest(
      groupId: string,
      requesterKey: string,
    ): Promise<{ group_id: string; requester_key: string; status: string }> {
      return v3Post<{ group_id: string; requester_key: string; status: string }>('groups/requests/join/deny', {
        group_id: groupId,
        requester_key: requesterKey,
      })
    },

    // ── Blocking ──────────────────────────────────────────────────────────

    async blockUser(blockedKey: string): Promise<{ user_key: string; blocked_key: string }> {
      return v3Post<{ user_key: string; blocked_key: string }>('block', { blocked_key: blockedKey })
    },

    async unblockUser(blockedKey: string): Promise<{ user_key: string; blocked_key: string }> {
      return v3Post<{ user_key: string; blocked_key: string }>('unblock', { blocked_key: blockedKey })
    },

    async blockUserInGroup(
      blockedKey: string,
      groupId: string,
    ): Promise<{ user_key: string; group_id: string; blocked_key: string }> {
      return v3Post<{ user_key: string; group_id: string; blocked_key: string }>('groups/block', {
        blocked_key: blockedKey,
        group_id: groupId,
      })
    },

    async unblockUserInGroup(
      blockedKey: string,
      groupId: string,
    ): Promise<{ user_key: string; group_id: string; blocked_key: string }> {
      return v3Post<{ user_key: string; group_id: string; blocked_key: string }>('groups/unblock', {
        blocked_key: blockedKey,
        group_id: groupId,
      })
    },

    // ── Sharing toggle ────────────────────────────────────────────────────

    async setSharing(groupId: string, enabled: boolean): Promise<{ user_key: string; group_id: string; sharing_enabled: boolean }> {
      return v3Post<{ user_key: string; group_id: string; sharing_enabled: boolean }>('groups/sharing/set', {
        group_id: groupId,
        enabled,
      })
    },

    // ── Media ─────────────────────────────────────────────────────────────

    async requestMediaUploadUrl(
      params: { filename: string; mimeType?: string; sizeBytes?: number },
    ): Promise<{ upload_url: string; fields: Record<string, string>; object_key: string; content_type: string }> {
      return v3Post('media/upload-url', {
        body: {
          filename: params.filename,
          mime_type: params.mimeType ?? 'application/octet-stream',
          size_bytes: params.sizeBytes ?? null,
        },
      })
    },

    async getMediaReadUrl(
      objectKey: string,
    ): Promise<{ read_url: string; expires_in: number }> {
      return v3Post('media/read-url', { body: { object_key: objectKey } })
    },

    async confirmMediaUpload(metadata: Record<string, unknown>): Promise<V3Document> {
      return v3Post<V3Document>('media/confirm', { body: metadata })
    },

    async listMedia(opts?: { limit?: number; offset?: number; doc_ids?: string[] }): Promise<V3Document[]> {
      const payload: V3Body = {}
      if (opts?.limit != null) payload.limit = opts.limit
      if (opts?.offset != null) payload.offset = opts.offset
      if (opts?.doc_ids?.length) payload.doc_ids = opts.doc_ids
      return v3Post<V3Document[]>('media/list', payload)
    },

    async deleteMedia(docId: string): Promise<{ doc_id: string; status: string }> {
      return v3Post<{ doc_id: string; status: string }>('media/delete', { doc_id: docId })
    },

    async getThumbnail(docId: string): Promise<{ thumbnail: V3Thumbnail | null }> {
      return v3Post<{ thumbnail: V3Thumbnail | null }>('media/thumbnail', { doc_id: docId })
    },

    // ── Node stats ────────────────────────────────────────────────────────

    async getNodeStats(): Promise<{ users: number; documents: number; groups: number }> {
      return v3Post<{ users: number; documents: number; groups: number }>('stats', {})
    },

    // ── P2P / WebRTC ───────────────────────────────────────────────────────

    async getIceServers(): Promise<{ urls: string | string[]; username?: string; credential?: string }[]> {
      const token = state.token ?? readTokenCookie()
      if (!token) {
        throw new Web10Error('No token available. Call login() or setToken() first.', 401)
      }
      // The /ice endpoint lives on the root router (next to /certify), not under /v3.
      const res = await post<{ iceServers: { urls: string | string[]; username?: string; credential?: string }[] }>(
        `${apiOrigin}/ice`,
        { token },
      )
      return res.iceServers
    },

    // ── App Store ─────────────────────────────────────────────────────────

    async registerApp(app: { url: string; name?: string; description?: string; icon_url?: string; screenshots?: unknown[] }): Promise<{ url: string; review_state: string }> {
      // Anonymous — the node's /v3/apps/register takes no token (the app
      // identifies itself by url). Works signed-out, like v2.
      return post<{ url: string; review_state: string }>(`${apiOrigin}/v3/apps/register`, { body: app })
    },

    async getApps(): Promise<{ url: string; name: string; description: string; icon_url: string; screenshots: unknown[]; review_state: string; metadata_version: number }[]> {
      return v3Post('apps/list', {})
    },

    async rateApp(appId: string, rating: number): Promise<{ author: string; target_app_id: string; rating: number }> {
      if (!rating || rating < 1 || rating > 5) {
        throw new Web10Error('Rating must be between 1 and 5', 400)
      }
      return v3Post<{ author: string; target_app_id: string; rating: number }>('apps/rating', { body: { target_app_id: appId, rating } })
    },

    async getAppRatings(appId: string): Promise<{ author: string; rating: number; provider: string; created_at: string }[]> {
      return v3Post<{ author: string; rating: number; provider: string; created_at: string }[]>('apps/ratings', { body: { target_app_id: appId } })
    },

    // ── Contract requests (unified: ACR + GCR, one flow) ────────────────────

    /**
     * Request contracts from the user via the auth UI.
     *
     * Opens the authenticator in a popup, sends all contract requests
     * (ACR for app access, GCR for group operations) in one batch.
     * The user approves or denies each request in the auth UI.
     *
     * @param contracts — array of ACR and/or GCR requests
     * @param authOrigin — origin of the authenticator (e.g. 'https://auth.web10.app')
     * @param callback — called with { status: 'approved' | 'denied' | 'error', errors? }
     */
    contractRequest(
      contracts: V3CR[],
      authOrigin: string,
      callback?: (response: { status: string; errors?: string[] }) => void,
    ): void {
      if (typeof window === 'undefined') {
        if (callback) callback({ status: 'error', errors: ['Not in a browser'] })
        return
      }

      trackAuthPopup(null, authOrigin)
      const popup = window.open(
        `${authOrigin}`,
        'web10-consent',
        'width=480,height=720,scrollbars=yes',
      )
      trackAuthPopup(popup, authOrigin)
      if (!popup) {
        if (callback) callback({ status: 'error', errors: ['Popup blocked — allow popups and try again'] })
        return
      }

      // Listen for contract_response from the auth UI
      let contractSent = false
      const responseHandler = (e: MessageEvent) => {
        if (e.data?.type === 'contract_response' && contractSent && isPopupMessage(e, popup, authOrigin)) {
          window.removeEventListener('message', responseHandler)
          window.removeEventListener('message', readyHandler)
          clearTimeout(timeoutId)
          callback?.(e.data)
        }
      }
      window.addEventListener('message', responseHandler)

      // Wait for auth UI to signal readiness before sending contracts
      const readyHandler = (e: MessageEvent) => {
        if (e.data?.type === 'auth_ready' && isPopupMessage(e, popup, authOrigin)) {
          window.removeEventListener('message', readyHandler)
          try {
            popup.postMessage({ type: 'contract', contracts }, authOrigin)
            contractSent = true
          } catch {
            window.removeEventListener('message', responseHandler)
            clearTimeout(timeoutId)
            callback?.({ status: 'error', errors: ['Failed to send contract request to auth UI'] })
          }
        }
      }
      window.addEventListener('message', readyHandler)

      // Timeout if auth popup closes without response (30s)
      const timeoutId = setTimeout(() => {
        window.removeEventListener('message', responseHandler)
        window.removeEventListener('message', readyHandler)
        callback?.({ status: 'error', errors: ['Auth popup closed — request cancelled'] })
      }, 30000)
    },

    /**
     * Legacy: send contracts to the opener (authenticator that opened this app).
     * Kept for backward compatibility — prefer contractRequest().
     */
    contractOnReady(
contracts: V3CR[],
      callback?: (response: { status: string; errors?: string[] }) => void,
      authOrigin?: string,
    ): void {
      if (typeof window === 'undefined' || !window.opener) {
        if (callback) callback({ status: 'error', errors: ['No opener window — not in a popup'] })
        return
      }
      const opener = window.opener
      if (authOrigin) trackAuthPopup(opener, authOrigin)
      if (callback && !authOrigin) {
        callback({ status: 'error', errors: ['Trusted auth origin required for consent responses'] })
        return
      }
      if (callback) {
        const handler = (e: MessageEvent) => {
          if (e.data?.type === 'contract_response' && isPopupMessage(e, opener, authOrigin)) {
            window.removeEventListener('message', handler)
            callback(e.data)
          }
        }
        window.addEventListener('message', handler)
      }
      opener.postMessage(
        { type: 'contract', contracts },
        '*',
      )
    },
  }

  // D49: register on init. Covers return-runs (the cookie token is present,
  // so the visit is attributed to the real user); a fresh pre-sign-in load
  // pings anon (dropped at ingest) and re-fires on setToken at sign-in.
  pingAppRegister()

  return client
}

/**
 * The v3 client interface.
 */
export interface V3Client {
  documentAttachment(docId: string, groupId: string, opts?: { author_as?: string; attached?: boolean }): Promise<{ doc_id: string; group_id: string; attached: boolean; pending_groups?: string[] }>
  state: {
    apiOrigin: string
    token: string | null
    rtcServer: string
    iceServers?: { urls: string | string[]; username?: string; credential?: string }[]
  }

  // Token management
  setToken(token: string): void
  scrubToken(): void
  readToken(): TokenPayload | null
  isSignedIn(): boolean
  signOut(): void

  // Auth
  login(username: string, password: string, site?: string): Promise<V3LoginResponse>
  signup(username: string, password: string, phone?: string, email?: string, analytics_context?: string): Promise<V3User>
  getProfile(): Promise<V3User>
  verifyAccess(options?: VerifyAccessOptions): Promise<AccessVerdict>
  changePassword(currentPassword: string, newPassword: string): Promise<{ status: string }>
  changePhone(phone: string): Promise<{ phone: string }>
  setEmail(email: string): Promise<{ email: string }>
  verifyPhone(code: string): Promise<{ phone_verified: boolean }>
  verifyEmail(code: string): Promise<{ email_verified: boolean }>
  sendCode(): Promise<{ sent: boolean }>
  setRecoveryPhone(phone: string): Promise<{ phone_number: string }>

  // OAuth 2.0 delegated access (D92, O10) — the authorization-code flow for
  // external apps (AI assistants, server-side connectors).
  oauth: V3OauthClient

  // CRUD with groups
  create(collection: string, body: Record<string, unknown>, opts?: { groups?: string[]; ad_preference?: V3AdPreference; ref_value?: string; author_as?: string }): Promise<V3Document>
  read(collection: string, opts: { groups: string[]; limit?: number; offset?: number; ref?: string | string[]; sort?: PowerMeanSort; tags?: string[]; cursor?: string; order?: "asc" | "desc"; surface?: string }): Promise<V3Document[]>
  readRefCounts(collection: string, opts: { groups: string[]; ref: string | string[] }): Promise<Record<string, number>>
  trackContentEvent(docId: string, opts: { service: string; surface: string; type: string; payload?: string }): Promise<{ doc_id: string; recorded: boolean }>
  contentAnalytics(opts: { service: string; windowDays?: number }): Promise<{ rows: V3ContentEventRow[]; count: number }>
  contentViews(opts: { service: string; docIds: string[]; groups: string[] }): Promise<Record<string, { impressions: number; reach: number }>>
  readById(docId: string, collection: string, opts?: { surface?: string }): Promise<V3Document>
  query(sql: string, opts?: { groups?: string[]; prepare?: V3Prepare; withGroupMeta?: boolean; surface?: string; contentService?: string; explain?: boolean }): Promise<V3QueryResult>
  declareIndexes(service: string, indexes: Record<string, V3IndexSpec | V3RankingSpec>): Promise<V3Index[]>
  listIndexes(service: string): Promise<V3Index[]>
  removeIndex(service: string, name: string): Promise<V3Index[]>
  nodeIndexStatus(): Promise<V3NodeIndexStatus>
  indexed<T>(name: string, fast: () => Promise<T>, plain: () => Promise<T>): Promise<T>
  listPeopleDirectory(opts?: { limit?: number; offset?: number; sort?: 'popular' | 'newest'; q?: string }): Promise<V3PeoplePage>
  update(docId: string, body: Record<string, unknown>, opts?: { groups?: string[]; ad_preference?: V3AdPreference; author_as?: string }): Promise<V3Document>
  delete(docId: string, opts?: { author_as?: string }): Promise<{ doc_id: string; status: string }>

  // App contracts (per-app with per-service permissions)
  addAppContract(allowedOrigin: string, permissions: Record<string, string[]>): Promise<V3ServiceContract>
  listAppContracts(): Promise<V3ServiceContract[]>
  revokeAppContract(allowedOrigin?: string): Promise<{ status: string }>

  // Contract requests — unified: ACR + GCR, one flow. Opens auth popup, sends contracts, waits for response.
  contractRequest(contracts: V3CR[], authOrigin: string, callback?: (response: { status: string; errors?: string[] }) => void): void

  // Legacy: send contracts to the opener (authenticator that opened this app)
  contractOnReady(contracts: V3CR[], callback?: (response: { status: string; errors?: string[] }) => void, authOrigin?: string): void

  // Groups
  createGroup(name: string, joinPolicy: string, roles: Record<string, unknown>[], members: { member_key: string; role?: string }[], opts?: { discoverable?: boolean; tags?: string[]; membership_visibility?: string }): Promise<{ group_id: string }>
  getGroup(groupId: string): Promise<V3Group>
  getMyGroups(opts?: { tags?: string[]; author_as?: string; service?: string }): Promise<V3Group[]>
  getGroupsManages(): Promise<V3Group[]>
  updateGroup(groupId: string, opts?: { join_policy?: string; roles?: Record<string, unknown>[]; discoverable?: boolean; tags?: string[]; membership_visibility?: string }): Promise<V3Group>
  /** Reconcile a group contract against a canonical spec — additive, non-
   *  clobbering, idempotent. The "the app owns its own contracts" primitive. */
  reconcileGroupContract(groupId: string, spec: V3GroupContractSpec): Promise<{ inSync: boolean; diff: V3GroupContractDiff; healed: boolean }>
   deleteGroup(groupId: string): Promise<{ group_id: string; status: string }>
   healGroupOwner(groupId: string): Promise<{ group_id: string; status: string }>
  joinGroup(groupId: string, opts?: { author_as?: string }): Promise<V3GroupMember | { group_id: string; status: string }>
  listIdentities(): Promise<V3IdentityGrant>
  createAccount(account: V3NewAccount): Promise<{ username: string; created_by: string }>
  requestJoin(groupId: string): Promise<{ group_id: string; status: string }>
  leaveGroup(groupId: string, opts?: { author_as?: string }): Promise<V3GroupMember>
  getGroupMembers(groupId: string, opts?: { limit?: number; offset?: number }): Promise<V3GroupMember[]>
  byUserGroups(user: string, opts?: { tag?: string; limit?: number; offset?: number; count?: boolean }): Promise<V3UserGroupsPage>
  countGroupMembers(groupIds: string[], opts?: { members?: string[] }): Promise<Record<string, V3GroupCount>>
  addGroupMember(groupId: string, memberKey: string, role: string): Promise<V3GroupMember>
  removeGroupMember(groupId: string, memberKey: string): Promise<V3GroupMember>
  inviteMember(groupId: string, memberKey: string, role: string): Promise<V3InviteResponse>
  acceptInvite(groupId: string): Promise<V3GroupMember>
  declineInvite(groupId: string): Promise<{ group_id: string; status: string }>

  // Approval before publishing (D133)
  reviewQueue(opts?: { group_id?: string; service?: string; status?: V3ReviewStatus; limit?: number; offset?: number }): Promise<V3ReviewPage>
  decideReview(docId: string, groupIds: string[], decision: V3ReviewDecision, opts?: { version?: string; note?: string }): Promise<{ doc_id: string; groups: Record<string, V3ReviewStatus | { error: string }> }>
  myReviews(opts?: { service?: string; status?: V3ReviewStatus; limit?: number; offset?: number }): Promise<V3ReviewPage>

  // Join request management (owner/moderator)
  getJoinRequests(groupId: string): Promise<V3JoinRequest[]>
  approveJoinRequest(groupId: string, requesterKey: string): Promise<{ group_id: string; requester_key: string; status: string }>
  denyJoinRequest(groupId: string, requesterKey: string): Promise<{ group_id: string; requester_key: string; status: string }>

  // Blocking
  blockUser(blockedKey: string): Promise<{ user_key: string; blocked_key: string }>
  unblockUser(blockedKey: string): Promise<{ user_key: string; blocked_key: string }>
  blockUserInGroup(blockedKey: string, groupId: string): Promise<{ user_key: string; group_id: string; blocked_key: string }>
  unblockUserInGroup(blockedKey: string, groupId: string): Promise<{ user_key: string; group_id: string; blocked_key: string }>

  // Sharing
  setSharing(groupId: string, enabled: boolean): Promise<{ user_key: string; group_id: string; sharing_enabled: boolean }>

  // Media
  requestMediaUploadUrl(
    params: { filename: string; mimeType?: string; sizeBytes?: number },
  ): Promise<{ upload_url: string; fields: Record<string, string>; object_key: string; content_type: string }>
  getMediaReadUrl(objectKey: string): Promise<{ read_url: string; expires_in: number }>
  confirmMediaUpload(metadata: Record<string, unknown>): Promise<V3Document>
  listMedia(opts?: { limit?: number; offset?: number; doc_ids?: string[] }): Promise<V3Document[]>
  deleteMedia(docId: string): Promise<{ doc_id: string; status: string }>
  /** Generic thumbnail (KB: media/thumbnailing.md) — the doc's own picture,
   *  access-checked (I3). `null` when the doc has no usable media; the app
   *  decides the fallback. */
  getThumbnail(docId: string): Promise<{ thumbnail: V3Thumbnail | null }>

  // Stats
  getNodeStats(): Promise<{ users: number; documents: number; groups: number }>

  /**
   * The node's ICE server config for WebRTC P2P (STUN always; TURN with a
   * freshly-minted time-limited credential when the node runs a relay).
   * Requires a token — the node mints the TURN credential for authenticated
   * users only. The rtc module calls this at initP2P when no explicit
   * `iceServers` were passed to the client.
   */
  getIceServers(): Promise<{ urls: string | string[]; username?: string; credential?: string }[]>

  // App Store
  registerApp(app: { url: string; name?: string; description?: string; icon_url?: string; screenshots?: unknown[] }): Promise<{ url: string; review_state: string }>
  getApps(): Promise<{ url: string; name: string; description: string; icon_url: string; screenshots: unknown[]; review_state: string; metadata_version: number }[]>
  rateApp(appId: string, rating: number): Promise<{ author: string; target_app_id: string; rating: number }>
  getAppRatings(appId: string): Promise<{ author: string; rating: number; provider: string; created_at: string }[]>

  // Contract requests — unified CR type
  contractOnReady(contracts: V3CR[], callback?: (response: { status: string; errors?: string[] }) => void): void
}
