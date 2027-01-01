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
import type { V3RankingSpec } from './ranking';
import type { TokenPayload } from './types';
export interface V3ClientOptions {
    /** API origin (e.g. "https://api.web10.app" or "http://api.localhost") */
    apiOrigin?: string;
    /** Pre-set token (optional, for server-side or pre-auth scenarios) */
    token?: string | null;
    /** RTC server hostname (for P2P via web10-npm/rtc) */
    rtcServer?: string;
    /**
     * ICE servers for WebRTC (P2P via web10-npm/rtc). When absent, the rtc
     * module uses a robust STUN default. A node with a TURN deployment supplies
     * its own here (urls + username + credential).
     */
    iceServers?: {
        urls: string | string[];
        username?: string;
        credential?: string;
    }[];
    /**
     * Optional fetch credentials mode for requests to `apiOrigin` only.
     * Leave unset for standard web10 deployments; set to `'include'` only when
     * the configured home node sits behind a same-site cookie access gate.
     */
    credentials?: RequestCredentials;
}
export interface V3AdPreference {
    mode: 'none' | 'pinned';
    target?: string;
}
export interface PowerMeanSort {
    recency?: number;
    likes?: number;
    comments?: number;
    half_life_ms?: number;
    character?: number;
}
export interface V3ContentEventRow {
    doc_id: string;
    surface: string;
    day: string;
    impressions: number;
    reach: number;
    clicks: number;
    avg_watch_pct: number | null;
}
export interface V3Document {
    doc_id: string;
    author_key: string;
    collection_name: string;
    body: Record<string, unknown>;
    ref_value?: string;
    tags?: string[];
    created_at: string;
    updated_at: string;
    groups?: string[];
    ad_mode?: string;
    ad_target?: string;
    ad?: V3Document;
    node_ad?: V3Document;
    posted_by?: string;
    pending_groups?: string[];
}
/** Status of one document in one group under approval-before-publishing (D133). */
export type V3ReviewStatus = 'pending' | 'approved' | 'rejected' | 'revoked';
/** Decision a moderator or node admin can record on a document in a group. */
export type V3ReviewDecision = 'approve' | 'reject' | 'revoke';
export interface V3ReviewItem {
    group_id: string;
    doc_id: string;
    status: V3ReviewStatus;
    submitted_at: string;
    reviewed_at: string | null;
    reviewed_by?: string;
    submitted_by: string;
    reasons: string[];
    note: string;
    node: boolean;
    can_decide?: boolean;
    author_key: string;
    posted_by: string;
    service: string;
    body: Record<string, unknown>;
    tags: string[];
    ref_value: string;
    version: string;
}
export interface V3ReviewPage {
    items: V3ReviewItem[];
    next_offset: number | null;
}
export interface V3Group {
    group_id: string;
    join_policy: string;
    my_role: string;
    member_count: number;
    roles?: Record<string, unknown>[];
    /** The D53 "blasting" flag — whether the group is listed in the public directory.
     *  Returned by `/manages` + `/get`; optional for forward-compat (older nodes). */
    discoverable?: boolean;
    /** The D78 group label set — the platform stores/matches them (`has(tags, …)`);
     *  the app decides what they mean (e.g. `web10-social-group`). Optional for
     *  forward-compat (older nodes predate the column). */
    tags?: string[];
    /** D80: whether who's in the group is publicly enumerable ('public' /
     *  'hidden'). Optional for forward-compat (older nodes predate the column). */
    membership_visibility?: string;
}
export interface V3ResolvedMedia {
    doc_id?: string;
    object_key?: string | null;
    mime_type?: string | null;
    filename?: string | null;
    size_bytes?: number | null;
    read_url?: string | null;
    width?: number | null;
    height?: number | null;
    duration_seconds?: number | null;
    thumbnail_url?: string | null;
    alt_text?: string | null;
    transcoding_settings?: Record<string, unknown>;
}
export interface V3Thumbnail {
    url: string;
    alt?: string | null;
    is_video: boolean;
    width?: number | null;
    height?: number | null;
    mime_type?: string | null;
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
export declare function pickThumbnail(resolvedMedia: V3ResolvedMedia[]): V3Thumbnail | null;
/** The node identity grant, as the signed-in account sees it. */
export interface V3IdentityGrant {
    granted: boolean;
    services: string[];
    memberships: boolean;
    accounts: string[];
}
/** Everything here is owned by the new account from the start. */
export interface V3NewAccount {
    username: string;
    password: string;
    phone?: string;
    email?: string;
    groups?: {
        slug: string;
        roles: {
            name: string;
            permissions: Record<string, string[]>;
        }[];
        join_policy?: string;
        discoverable?: boolean;
        tags?: string[];
        membership_visibility?: 'public' | 'hidden';
        public_role?: string;
    }[];
    /** `copy_media` maps a body field to the caller's own uploaded image. */
    documents?: {
        service: string;
        body: Record<string, unknown>;
        slugs: string[];
        copy_media?: Record<string, string>;
    }[];
}
export interface V3GroupMember {
    group_id?: string;
    member_key: string;
    role: string;
    joined_at?: string;
    status?: string;
}
/** The canonical shape of a group contract the app needs. */
export interface V3GroupContractSpec {
    /** The roles the contract must define. A missing role is added; a role that
     *  exists but is missing some of the spec's permission ops gets those ops
     *  UNIONED in (additive — ops the owner added are never removed). */
    roles: V3GroupRole[];
    /** The member rows the contract must carry — the reserved principal-class
     *  grants the APP itself requires (infrastructure, not a user choice). A
     *  missing row is added; an existing row (any role) is left as-is. Omit this
     *  for rows that are the OWNER's choice (e.g. a profile's publicness) so the
     *  heal doesn't clobber them. */
    members?: V3GroupMemberCR[];
    /** The join policy the contract must carry. A drift is reset to the spec's. */
    join_policy?: string;
    /** The tags the contract must carry (the spec's tags are ADDED to the
     *  contract's existing set — the owner's other tags are never dropped). */
    tags?: string[];
}
export interface V3GroupContractDiff {
    /** Roles in the spec the contract does not define (added on heal). */
    missingRoles: V3GroupRole[];
    /** (role, service, op) the spec requires but the matching existing role
     *  lacks (unioned in on heal). */
    rolePermissionGaps: {
        role: string;
        service: string;
        op: string;
    }[];
    /** Member rows in the spec the contract does not carry (added on heal). */
    missingMembers: V3GroupMemberCR[];
    /** The spec's join policy differs from the contract's (reset on heal). */
    joinPolicyDrifted: boolean;
    /** Tags in the spec the contract does not carry (added on heal). */
    missingTags: string[];
    /** True when the contract already matches the spec (nothing to heal). */
    inSync: boolean;
}
/**
 * Pure diff of a group contract against a canonical spec. No I/O — the caller
 * passes the contract's current `roles` / `members` / `join_policy` / `tags`
 * (from `getGroup` + `getGroupMembers`). The result is the exact set of
 * additive changes that would bring the contract in line with the spec.
 */
export declare function diffGroupContract(spec: V3GroupContractSpec, current: {
    roles?: V3GroupRole[];
    members?: {
        member_key: string;
        role: string;
    }[];
    join_policy?: string;
    tags?: string[];
}): V3GroupContractDiff;
/**
 * Build the full role list to write on a reconcile: the contract's existing
 * roles (preserved verbatim — the owner's roles are never removed or rewritten)
 * + the spec's missing roles, with the spec's missing permission ops UNIONED
 * into the matching existing roles. Pure; the result is what `updateGroup`
 * should be given (it replaces the whole role set, so the full merged list is
 * required). A role that is already complete is passed through unchanged.
 */
export declare function mergeGroupRolesForReconcile(currentRoles: V3GroupRole[] | undefined, specRoles: V3GroupRole[], diff: V3GroupContractDiff): V3GroupRole[];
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
export declare function findDanglingGrants(roles: V3GroupRole[] | undefined, members: {
    member_key: string;
    role: string;
}[] | undefined): {
    member_key: string;
    role: string;
}[];
export interface V3InviteResponse {
    group_id: string;
    invited_key: string;
    status: string;
}
export interface V3JoinRequest {
    requester_key: string;
    status: string;
    requested_at: string;
}
export interface V3ServiceContract {
    allowed_origin: string;
    permissions: Record<string, string[]>;
}
/** Options for `w.oauth.authorize()` — the consent entry point. */
export interface V3OauthAuthorizeOptions {
    /** The registered app's client_id (from the node's oauth_clients registry). */
    clientId: string;
    /** An exact-match redirect URI from the client's registered set. In a
     *  browser this is where the user lands after consent (the code arrives in
     *  its query string); for a server-side connector it's the callback the
     *  connector itself handles. */
    redirectUri: string;
    /** What the app asks for, as "service:operation" pairs separated by spaces,
     *  e.g. 'posts:create posts:readAll'. Approving grants exactly this. */
    scope: string;
    /** Opaque value returned verbatim on completion (CSRF protection, the
     *  connector's own use). */
    state?: string;
    /** Origin of the authenticator that renders the consent screen
     *  (e.g. 'https://auth.web10.app'). Defaults to the API origin's host with
     *  the first label swapped to `auth`. */
    authOrigin?: string;
    /** Browser only: open the consent screen in a popup and resolve when the
     *  user approves (code) or denies/closes (error). Default true when a
     *  window exists; pass false — or run server-side — to get just the URL. */
    openPopup?: boolean;
    /** Popup wait budget before giving up (default 60s — consent can take a
     *  while; the code itself only lives 60s once minted). */
    timeoutMs?: number;
}
/** The result of an approved consent: the single-use authorization code
 *  (redeem within 60s via `exchangeCode`) + the echoed `state`. */
export interface V3OauthCodeResult {
    code: string;
    state?: string | null;
}
/** The node's `/v3/oauth/token` response (both grants share the shape). */
export interface V3OauthTokenResponse {
    access_token: string;
    token_type: string;
    expires_in: number;
    refresh_token: string;
}
/** The delegated-access surface on the v3 client (`w.oauth`). */
export interface V3OauthClient {
    /** Build the consent URL (and open it in a popup by default in a browser).
     *  Resolves `{ code, state }` when the user approves; rejects with a
     *  Web10Error when they deny / close / time out, or when `openPopup` is
     *  false (then it resolves the URL object instead — see return type). */
    authorize(options: V3OauthAuthorizeOptions): Promise<V3OauthCodeResult | {
        url: string;
    }>;
    /** Exchange a single-use authorization code for tokens (grant_type
     *  `authorization_code`). Requires the client_secret (confidential clients
     *  only, per the spec). Stores the access token (setToken) + the refresh
     *  token. Rejects on invalid_client (401) / invalid_grant (400). */
    exchangeCode(code: string, redirectUri: string, opts: {
        clientSecret: string;
    }): Promise<V3OauthTokenResponse>;
    /** Rotate the stored refresh token (grant_type `refresh_token`). Mints a
     *  fresh access + refresh pair; the old refresh token is dead (replaying it
     *  invalidates the whole family server-side). Requires the client_secret. */
    refresh(opts: {
        clientSecret: string;
    }): Promise<V3OauthTokenResponse>;
    /** The stored refresh token, or null. Persist it yourself if the cookie
     *  store isn't enough (server-side connectors). */
    getRefreshToken(): string | null;
    /** Store a refresh token (e.g. restored from your own persistence). */
    setRefreshToken(token: string | null): void;
}
export interface V3QueryResult {
    rows: Record<string, unknown>[];
    count: number;
    /** Present with `explain: true`: what the node read, and how to read less. */
    stats?: {
        rows_read: number;
        bytes_read: number;
        duration_ms: number;
        hints: string[];
    };
}
/** One index: up to two fields to look up by, and optionally a number to add up. */
export interface V3KeyIndexSpec {
    by: (string | {
        field: string;
        type: 'text' | 'number';
    })[];
    sum?: string;
}
/** A word index: up to four body fields whose words can be searched. */
export interface V3WordIndexSpec {
    text: string[];
}
export type V3IndexSpec = V3KeyIndexSpec | V3WordIndexSpec;
export interface V3BlockStatus {
    status: 'old' | 'copying' | 'swapped' | 'done' | 'unknown';
    rows_per_block: number;
}
export interface V3NodeIndexStatus {
    enabled: boolean;
    tables: Record<string, 'ready' | 'building' | 'pending' | 'unavailable'>;
    blocks: Record<string, V3BlockStatus>;
}
export interface V3Index extends Partial<V3KeyIndexSpec>, Partial<V3WordIndexSpec> {
    name: string;
    /** A ranking lists its knobs and how many settings it keeps instead of `by`. */
    knobs?: string[];
    settings?: number;
    status: 'ready' | 'building';
    builtin: boolean;
}
export interface V3PrepareFace {
    /** The column holding the (JOINed) face body, e.g. `profile_body`. */
    bodyField: string;
    /** The field in it that is a media ref, e.g. `avatar_ref`. */
    mediaField: string;
    /** The author to scope the presign to (default: the row's `author_key`). */
    authorColumn?: string;
    /** The row field to set with the presigned URL (default: `avatar_url`). */
    urlField?: string;
}
export interface V3Prepare {
    /**
     * Add each row's current body, tags and dates, checking access again. For rows
     * picked from an index; each needs `doc_id` and `author_key`. A row whose
     * document is gone or no longer readable is dropped.
     */
    documents?: boolean;
    /** Presign `body.media_refs` (author-scoped) + mint per-reader HLS sigs. */
    media?: boolean;
    /** Attach the pinned ad (`ad_mode`/`ad_target`) + the node ad. */
    ads?: boolean;
    /** Resolve the author's face media (e.g. the JOINed profile's avatar). */
    face?: V3PrepareFace;
}
export interface V3FeedPost {
    doc_id: string;
    author_key: string;
    body: Record<string, unknown>;
    tags?: string[];
    created_at: string;
    ref_value?: string;
    ad_mode?: string;
    ad_target?: string;
    likes: number;
    comments: number;
    score: number;
    ad?: V3Document;
    node_ad?: V3Document;
    profile?: Record<string, unknown>;
    avatar_url?: string | null;
}
export interface V3GroupRole {
    name: string;
    permissions: Record<string, string[]>;
}
export interface V3GroupMemberCR {
    member_key: string;
    role: string;
}
export interface V3AppCR {
    kind: 'app';
    /** Website origin requesting access */
    app_origin: string;
    /** Per-service permissions */
    permissions: Record<string, string[]>;
}
export interface V3GroupCR {
    kind: 'group';
    /** Website origin making the request */
    app_origin: string;
    /** Operation: create_group, update_group, join_group, etc. */
    action: string;
    /** Group name (create_group) */
    name?: string;
    /** Join policy: open, request, invite_only */
    join_policy?: string;
    /** Roles with service-specific permissions */
    roles?: V3GroupRole[];
    /** Initial members */
    members?: V3GroupMemberCR[];
    /** Existing group ID (update_group) */
    group_id?: string;
}
export type V3CR = V3AppCR | V3GroupCR;
export interface V3User {
    username: string;
    phone?: string;
    email?: string;
    phone_verified?: boolean;
    email_verified?: boolean;
}
export interface V3LoginResponse {
    token: string;
}
export interface V3DirectoryUser {
    username: string;
    created_at?: string;
    follower_count: number;
    profile: Record<string, unknown>;
}
export interface V3PeoplePage {
    users: V3DirectoryUser[];
    sort?: 'popular' | 'newest';
    limit: number;
    offset: number;
}
export interface V3UserGroupMembership {
    group_id: string;
    name: string;
    owner: string;
    slug: string;
    role: string;
    joined_at: string;
    join_policy: string;
    discoverable: boolean;
    tags: string[];
}
export interface V3UserGroupsPage {
    groups: V3UserGroupMembership[];
    limit: number;
    offset: number;
    /** With `count`: how many groups there are over every page, by role. */
    roles?: Record<string, number>;
}
export interface V3GroupCount {
    /** People by role, without the group's creator and the `anyone` style rows. */
    joined: Record<string, number>;
    my_role: string | null;
    /** How many of the given `members` are in the group. */
    matching: number;
}
/** Overall verdict. `inconclusive` = a check couldn't run (store unreadable)
 *  and nothing is decisively wrong — the client takes no action, retries later. */
export type AccessStatus = 'ok' | 'degraded' | 'invalid' | 'inconclusive';
/** Token state. `missing` = no token (not signed in). `expired` = the custom
 *  `expires` claim is in the past. `invalid` = bad signature / malformed / anon. */
export type AccessTokenState = 'valid' | 'expired' | 'invalid' | 'missing';
/** User state. Only checkable with a valid token; `unknown` otherwise or when
 *  the users store is unreadable. */
export type AccessUserState = 'exists' | 'not_found' | 'unknown';
/** Contract state. `not_checked` = the app declared no services (health
 *  probe) — excluded from the verdict. `partial` = some declared services
 *  granted, `missing_services` names the rest. */
export type AccessContractState = 'granted' | 'partial' | 'missing' | 'unknown' | 'not_checked';
/** Ordered recovery actions the client should execute. `reauth` = re-derive
 *  the session through the rooted authenticator (fresh token + contract).
 *  `signout` = terminal (a deleted account can't be re-authed) — clear the
 *  session and show login. Generic by design (D60): no app-specific actions
 *  (e.g. the social app's followers-group heal is the app's own job). */
export type AccessAction = 'reauth' | 'signout';
export interface AccessVerdict {
    status: AccessStatus;
    token: AccessTokenState;
    user: AccessUserState;
    contract: {
        state: AccessContractState;
        missing_services: string[];
    };
    actions: AccessAction[];
    /** Who we verified (only when the token is valid). */
    username: string | null;
    provider: string | null;
}
export interface VerifyAccessOptions {
    /** The services the calling app needs (it declares its own — the signal is
     *  platform-level, the policy is per-app). Omit for a health probe. */
    services?: string[];
    /** The operations each service must grant to count as "granted" (all must
     *  be permitted). Defaults to ["readAll"]. */
    operations?: string[];
}
/**
 * Create a v3 client instance.
 */
export declare function createV3Client(options?: V3ClientOptions): V3Client;
/**
 * The v3 client interface.
 */
export interface V3Client {
    documentAttachment(docId: string, groupId: string, opts?: {
        author_as?: string;
        attached?: boolean;
    }): Promise<{
        doc_id: string;
        group_id: string;
        attached: boolean;
        pending_groups?: string[];
    }>;
    state: {
        apiOrigin: string;
        token: string | null;
        rtcServer: string;
        iceServers?: {
            urls: string | string[];
            username?: string;
            credential?: string;
        }[];
    };
    setToken(token: string): void;
    scrubToken(): void;
    readToken(): TokenPayload | null;
    isSignedIn(): boolean;
    signOut(): void;
    login(username: string, password: string, site?: string): Promise<V3LoginResponse>;
    signup(username: string, password: string, phone?: string, email?: string, analytics_context?: string): Promise<V3User>;
    getProfile(): Promise<V3User>;
    verifyAccess(options?: VerifyAccessOptions): Promise<AccessVerdict>;
    changePassword(currentPassword: string, newPassword: string): Promise<{
        status: string;
    }>;
    changePhone(phone: string): Promise<{
        phone: string;
    }>;
    setEmail(email: string): Promise<{
        email: string;
    }>;
    verifyPhone(code: string): Promise<{
        phone_verified: boolean;
    }>;
    verifyEmail(code: string): Promise<{
        email_verified: boolean;
    }>;
    sendCode(): Promise<{
        sent: boolean;
    }>;
    setRecoveryPhone(phone: string): Promise<{
        phone_number: string;
    }>;
    oauth: V3OauthClient;
    create(collection: string, body: Record<string, unknown>, opts?: {
        groups?: string[];
        ad_preference?: V3AdPreference;
        ref_value?: string;
        author_as?: string;
    }): Promise<V3Document>;
    read(collection: string, opts: {
        groups: string[];
        limit?: number;
        offset?: number;
        ref?: string | string[];
        sort?: PowerMeanSort;
        tags?: string[];
        cursor?: string;
        order?: "asc" | "desc";
        surface?: string;
    }): Promise<V3Document[]>;
    readRefCounts(collection: string, opts: {
        groups: string[];
        ref: string | string[];
    }): Promise<Record<string, number>>;
    trackContentEvent(docId: string, opts: {
        service: string;
        surface: string;
        type: string;
        payload?: string;
    }): Promise<{
        doc_id: string;
        recorded: boolean;
    }>;
    contentAnalytics(opts: {
        service: string;
        windowDays?: number;
    }): Promise<{
        rows: V3ContentEventRow[];
        count: number;
    }>;
    contentViews(opts: {
        service: string;
        docIds: string[];
        groups: string[];
    }): Promise<Record<string, {
        impressions: number;
        reach: number;
    }>>;
    readById(docId: string, collection: string, opts?: {
        surface?: string;
    }): Promise<V3Document>;
    query(sql: string, opts?: {
        groups?: string[];
        prepare?: V3Prepare;
        withGroupMeta?: boolean;
        surface?: string;
        contentService?: string;
        explain?: boolean;
    }): Promise<V3QueryResult>;
    declareIndexes(service: string, indexes: Record<string, V3IndexSpec | V3RankingSpec>): Promise<V3Index[]>;
    listIndexes(service: string): Promise<V3Index[]>;
    removeIndex(service: string, name: string): Promise<V3Index[]>;
    nodeIndexStatus(): Promise<V3NodeIndexStatus>;
    indexed<T>(name: string, fast: () => Promise<T>, plain: () => Promise<T>): Promise<T>;
    listPeopleDirectory(opts?: {
        limit?: number;
        offset?: number;
        sort?: 'popular' | 'newest';
        q?: string;
    }): Promise<V3PeoplePage>;
    update(docId: string, body: Record<string, unknown>, opts?: {
        groups?: string[];
        ad_preference?: V3AdPreference;
        author_as?: string;
    }): Promise<V3Document>;
    delete(docId: string, opts?: {
        author_as?: string;
    }): Promise<{
        doc_id: string;
        status: string;
    }>;
    addAppContract(allowedOrigin: string, permissions: Record<string, string[]>): Promise<V3ServiceContract>;
    listAppContracts(): Promise<V3ServiceContract[]>;
    revokeAppContract(allowedOrigin?: string): Promise<{
        status: string;
    }>;
    contractRequest(contracts: V3CR[], authOrigin: string, callback?: (response: {
        status: string;
        errors?: string[];
    }) => void): void;
    contractOnReady(contracts: V3CR[], callback?: (response: {
        status: string;
        errors?: string[];
    }) => void, authOrigin?: string): void;
    createGroup(name: string, joinPolicy: string, roles: Record<string, unknown>[], members: {
        member_key: string;
        role?: string;
    }[], opts?: {
        discoverable?: boolean;
        tags?: string[];
        membership_visibility?: string;
    }): Promise<{
        group_id: string;
    }>;
    getGroup(groupId: string): Promise<V3Group>;
    getMyGroups(opts?: {
        tags?: string[];
        author_as?: string;
        service?: string;
    }): Promise<V3Group[]>;
    getGroupsManages(): Promise<V3Group[]>;
    updateGroup(groupId: string, opts?: {
        join_policy?: string;
        roles?: Record<string, unknown>[];
        discoverable?: boolean;
        tags?: string[];
        membership_visibility?: string;
    }): Promise<V3Group>;
    /** Reconcile a group contract against a canonical spec — additive, non-
     *  clobbering, idempotent. The "the app owns its own contracts" primitive. */
    reconcileGroupContract(groupId: string, spec: V3GroupContractSpec): Promise<{
        inSync: boolean;
        diff: V3GroupContractDiff;
        healed: boolean;
    }>;
    deleteGroup(groupId: string): Promise<{
        group_id: string;
        status: string;
    }>;
    healGroupOwner(groupId: string): Promise<{
        group_id: string;
        status: string;
    }>;
    joinGroup(groupId: string, opts?: {
        author_as?: string;
    }): Promise<V3GroupMember | {
        group_id: string;
        status: string;
    }>;
    listIdentities(): Promise<V3IdentityGrant>;
    createAccount(account: V3NewAccount): Promise<{
        username: string;
        created_by: string;
    }>;
    requestJoin(groupId: string): Promise<{
        group_id: string;
        status: string;
    }>;
    leaveGroup(groupId: string, opts?: {
        author_as?: string;
    }): Promise<V3GroupMember>;
    getGroupMembers(groupId: string, opts?: {
        limit?: number;
        offset?: number;
    }): Promise<V3GroupMember[]>;
    byUserGroups(user: string, opts?: {
        tag?: string;
        limit?: number;
        offset?: number;
        count?: boolean;
    }): Promise<V3UserGroupsPage>;
    countGroupMembers(groupIds: string[], opts?: {
        members?: string[];
    }): Promise<Record<string, V3GroupCount>>;
    addGroupMember(groupId: string, memberKey: string, role: string): Promise<V3GroupMember>;
    removeGroupMember(groupId: string, memberKey: string): Promise<V3GroupMember>;
    inviteMember(groupId: string, memberKey: string, role: string): Promise<V3InviteResponse>;
    acceptInvite(groupId: string): Promise<V3GroupMember>;
    declineInvite(groupId: string): Promise<{
        group_id: string;
        status: string;
    }>;
    reviewQueue(opts?: {
        group_id?: string;
        service?: string;
        status?: V3ReviewStatus;
        limit?: number;
        offset?: number;
    }): Promise<V3ReviewPage>;
    decideReview(docId: string, groupIds: string[], decision: V3ReviewDecision, opts?: {
        version?: string;
        note?: string;
    }): Promise<{
        doc_id: string;
        groups: Record<string, V3ReviewStatus | {
            error: string;
        }>;
    }>;
    myReviews(opts?: {
        service?: string;
        status?: V3ReviewStatus;
        limit?: number;
        offset?: number;
    }): Promise<V3ReviewPage>;
    getJoinRequests(groupId: string): Promise<V3JoinRequest[]>;
    approveJoinRequest(groupId: string, requesterKey: string): Promise<{
        group_id: string;
        requester_key: string;
        status: string;
    }>;
    denyJoinRequest(groupId: string, requesterKey: string): Promise<{
        group_id: string;
        requester_key: string;
        status: string;
    }>;
    blockUser(blockedKey: string): Promise<{
        user_key: string;
        blocked_key: string;
    }>;
    unblockUser(blockedKey: string): Promise<{
        user_key: string;
        blocked_key: string;
    }>;
    blockUserInGroup(blockedKey: string, groupId: string): Promise<{
        user_key: string;
        group_id: string;
        blocked_key: string;
    }>;
    unblockUserInGroup(blockedKey: string, groupId: string): Promise<{
        user_key: string;
        group_id: string;
        blocked_key: string;
    }>;
    setSharing(groupId: string, enabled: boolean): Promise<{
        user_key: string;
        group_id: string;
        sharing_enabled: boolean;
    }>;
    requestMediaUploadUrl(params: {
        filename: string;
        mimeType?: string;
        sizeBytes?: number;
    }): Promise<{
        upload_url: string;
        fields: Record<string, string>;
        object_key: string;
        content_type: string;
    }>;
    getMediaReadUrl(objectKey: string): Promise<{
        read_url: string;
        expires_in: number;
    }>;
    confirmMediaUpload(metadata: Record<string, unknown>): Promise<V3Document>;
    listMedia(opts?: {
        limit?: number;
        offset?: number;
        doc_ids?: string[];
    }): Promise<V3Document[]>;
    deleteMedia(docId: string): Promise<{
        doc_id: string;
        status: string;
    }>;
    /** Generic thumbnail (KB: media/thumbnailing.md) — the doc's own picture,
     *  access-checked (I3). `null` when the doc has no usable media; the app
     *  decides the fallback. */
    getThumbnail(docId: string): Promise<{
        thumbnail: V3Thumbnail | null;
    }>;
    getNodeStats(): Promise<{
        users: number;
        documents: number;
        groups: number;
    }>;
    /**
     * The node's ICE server config for WebRTC P2P (STUN always; TURN with a
     * freshly-minted time-limited credential when the node runs a relay).
     * Requires a token — the node mints the TURN credential for authenticated
     * users only. The rtc module calls this at initP2P when no explicit
     * `iceServers` were passed to the client.
     */
    getIceServers(): Promise<{
        urls: string | string[];
        username?: string;
        credential?: string;
    }[]>;
    registerApp(app: {
        url: string;
        name?: string;
        description?: string;
        icon_url?: string;
        screenshots?: unknown[];
    }): Promise<{
        url: string;
        review_state: string;
    }>;
    getApps(): Promise<{
        url: string;
        name: string;
        description: string;
        icon_url: string;
        screenshots: unknown[];
        review_state: string;
        metadata_version: number;
    }[]>;
    rateApp(appId: string, rating: number): Promise<{
        author: string;
        target_app_id: string;
        rating: number;
    }>;
    getAppRatings(appId: string): Promise<{
        author: string;
        rating: number;
        provider: string;
        created_at: string;
    }[]>;
    contractOnReady(contracts: V3CR[], callback?: (response: {
        status: string;
        errors?: string[];
    }) => void): void;
}
//# sourceMappingURL=v3.d.ts.map