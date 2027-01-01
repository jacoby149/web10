import { parseContentKind, type ContentKind } from '../lib/contentProfile';
import type { V3Document, V3FeedPost } from './v3';
import type { KnobState } from '@/lib/powerMean';
import { partitionShortMedia } from '@web10/discover/feed-query';

// ── V3 document mapping ────────────────────────────────────────────────────
// The v3 API returns V3Document (doc_id, author_key, collection_name, body,
// ref_value, tags, created_at, updated_at, groups). The app-level types
// (V3Post, V3Comment, etc.) are the shapes the UI components expect.
// The `fromV3Doc` helpers extract the typed body from the V3Document envelope.

// ── Post ────────────────────────────────────────────────────────────────────

export type Origin = 'web10' | 'instagram' | 'facebook' | 'youtube' | 'twitter' | 'tiktok' | 'other';
export type Visibility = 'public' | 'friends' | 'private';

export interface PostLocation {
  name?: string;
  lat?: number;
  lon?: number;
}

export interface PostMention {
  username: string;
  provider: string;
}

export interface PostRecord {
  /** Client-owned read provenance; never take these fields from a document body. */
  source_origin?: string;
  source_key?: string;
  /** UI-only: identity lookup is pending, not a confirmed missing avatar. */
  author_face_pending?: boolean;
  _id?: string;
  /** The post's headline (D82) — the short, punchy line that leads a card /
   *  watch header / short overlay. Optional: a post with no title renders
   *  caption-only (the pre-D82 shape). `text` is the caption (the longer body). */
  title?: string;
  text?: string;
  // A media ref is either a bare doc_id (string — the write path, or a
  // pre-resolution read) or a resolved object (the API read path's
  // resolve_media_urls rewrites media_refs to {doc_id, object_key,
  // mime_type, filename, size_bytes, read_url} with a fresh presigned
  // read_url on every read).
  media_refs?: (string | ResolvedMediaRef)[];
  /** Optional 9:16 rendition, excluded from the ordinary post carousel. */
  short_media_ref?: string | ResolvedMediaRef;
  /** A paired post uses the existing portrait upload, not a 9:16 re-encode. */
  short_media_original?: boolean;
  /** A linked cut was declared but is absent from this authorized response. */
  short_media_unavailable?: boolean;
  /** Write-only random marker for read-back after an ambiguous publish response. */
  client_publish_id?: string;
  created_at: string;
  updated_at?: string;
  origin?: Origin;
  origin_id?: string;
  visibility?: Visibility;
  location?: PostLocation;
  tags?: string[];
  /**
   * Hashtags (D110, social/hashtags.md): the post's `#tag` prose, derived into
   * a lowercase-deduped index by the write layer (`body.hashtags` — NOT the
   * doc `tags` column, which is the machine's vocabulary). The read side maps
   * it back here so the Discover topic union + the `/tag/:hashtag` board can
   * filter on it. Absent on pre-D110 posts (the empty set of syntax).
   */
  hashtags?: string[];
  /** Optional content kind stored on media posts (`shiur` | `music` | `general`). */
  content_kind?: ContentKind;
  mentions?: PostMention[];
  encrypted?: boolean;
  /**
   * A repost (reposts.md): when set, this post is a REPOST of the post whose
   * doc_id is `repost_of`. It is a real post doc (in the reposter's followers
   * group) that carries the reposter's optional comment in `text` and
   * references the original by doc_id. The feed renders it as a "reposted"
   * card with the original embedded. The original's repost count is the number
   * of posts whose `repost_of` points at it.
   */
  repost_of?: string;
  // A product (D89): a `posts` doc tagged `product` whose body IS the product
  // attributes (leaf-typed name/link/kind + pics). Parsed by `fromV3DocToPost`
  // so every detail surface (permalink, lightbox, feed card) can render it —
  // the Products tab + the storefront are the management faces, the post
  // detail is the public face.
  product?: AdProduct;
  // Author info extracted from V3Document.author_key — needed by DiscoverScreen, FeedScreen, etc.
  author_key?: string;
  groups?: string[];
  author_username?: string;
  author_provider?: string;
  // Engagement counts (populated by discover/feed queries)
  likes?: number;
  dislikes?: number;
  comments?: number;
  reposts?: number;
  /** Impressions (D86) — total delivery events for this post (the eye icon).
   *  A passive reach metric (not a ranking signal). Sourced from the D86
   *  engine's contentViews read, the same object the creator dashboard uses. */
  impressions?: number;
  /** Reach (D86) — distinct readers who saw this post (the person icon). */
  reach?: number;
  score?: number;
  // The v3 pinned ad (ads-dissemination.md): the read serves a pinned post with
  // its ad inline; the ad block renders it under the post.
  ad?: AdRecord;
  // The node-level ad (D57): the read attaches an active node ad at the
  // operator's percentage. Both `ad` and `node_ad` can be present on the
  // same post — the renderer shows both, neither suppressing the other.
  node_ad?: AdRecord;
  // The post's pinned-ad target (the ad's doc_id) — the raw `ad_preference`
  // pointer. Exposed so the edit flow's "Pin an ad" picker can pre-select the
  // current pin even when the ad body isn't resolved for the reader.
  ad_target?: string;
  // The feed read (D69) carries the author's profile + resolved avatar URL
  // inline (the server's batched author read — no per-author fan-out).
  profile?: ProfileRecord;
  avatar_url?: string;
  // Group-as-author: the human who authored the post. Always populated —
  // for a normal post it equals author_username; for a group-authored post
  // it is the JWT username while author_key is the group_id. Server-set,
  // unforgeable. Shown as "posted by {username}" under the group's name.
  posted_by?: string;
  /** Groups where this post is held pending approval (D133). */
  pending_groups?: string[];
  // Group-as-author: the group's face (name, avatar_ref, banner_ref) from
  // the `web10-social-group-identity` service, joined by the feed query when
  // author_key is a group_id. When present, the post header renders the
  // group's face instead of the user's profile.
  group_identity?: {
    name?: string;
    description?: string;
    avatar_ref?: string;
    banner_ref?: string;
    website?: string;
    tags?: string[];
    kind?: string;
  };
  // Aliases for backward compat with DiscoveryPost
  author?: string;
  provider?: string;
  post_id?: string;
}

/**
 * Drop ad-inventory docs (tagged `ad` — creator or `node_ad`) and product docs
 * (tagged `product`, D89) from a standalone post list. Ad docs show only when
 * ATTACHED to a post via the read-time join (`doc.ad` / `doc.node_ad`), never
 * as standalone ranked posts. Product docs' public face is the storefront +
 * the product card on their own permalink, not a feed/profile tile.
 */
export function dropAdPosts(posts: PostRecord[]): PostRecord[] {
  return posts.filter((p) => !p.tags?.includes('ad') && !p.tags?.includes('product'));
}

export function fromV3DocToPost(doc: V3Document): PostRecord {
  const body = doc.body as Record<string, unknown>;
  const username = extractUsername(doc.author_key);
  const provider = extractProvider(doc.author_key);
  const refs = body.media_refs as PostRecord['media_refs'];
  const tags = doc.tags || (body.tags as string[]) || undefined;
  return {
    _id: doc.doc_id,
    title: (body.title as string) || undefined,
    text: (body.text as string) || undefined,
    // The API read path (resolve_media_urls) rewrites media_refs to resolved
    // objects (presigned read_url + thumbnail_url + dimensions + HLS settings)
    // — preserve them. A surface that paints from the one read (the Video
    // wall) renders thumbnails straight from these without a second media
    // round-trip; a write-path doc still carries bare doc_id strings.
    ...partitionShortMedia(Array.isArray(refs) ? refs : undefined, tags, body.short_media_ref, body.short_media_original),
    created_at: doc.created_at,
    updated_at: doc.updated_at,
    origin: (body.origin as Origin) || undefined,
    origin_id: (body.origin_id as string) || undefined,
    visibility: (body.visibility as Visibility) || undefined,
    location: (body.location as PostLocation) || undefined,
    tags,
    // The hashtag index (D110): app-derived body content (the write layer
    // parsed the markdown), opaque to the node — mapped exactly like the
    // body-carried fields (never from the doc `tags` column).
    hashtags: Array.isArray(body.hashtags) ? body.hashtags.filter((tag): tag is string => typeof tag === 'string' && /^[a-z0-9_]{1,30}$/.test(tag)) : undefined,
    content_kind: parseContentKind(body.content_kind),
    mentions: (body.mentions as PostMention[]) || undefined,
    encrypted: body.encrypted as boolean,
    // A repost (reposts.md): the doc_id of the post this one reposts. Absent
    // on a normal post.
    repost_of: (body.repost_of as string) || undefined,
    // A product (D89): a `posts` doc tagged `product` whose body IS the product
    // attributes (leaf-typed name/link/kind + pics). Parsed here so every
    // detail surface (permalink, lightbox, feed card) can render it — the
    // Products tab + the storefront are the management faces, the post detail
    // is the public face.
    product: parseProductFields(body),
    author_username: username,
    author_key: doc.author_key,
    groups: doc.groups,
    author_provider: provider,
    // The v3 pinned ad (ads-dissemination.md): the read serves a pinned post
    // with its ad inline under `ad` (I3-checked). Mapped to an AdRecord for
    // the ad block renderer.
    ad: doc.ad ? fromV3DocToAd(doc.ad) : undefined,
    // The node-level ad (D57): the read attaches an active node ad at the
    // operator's percentage. Mapped the same way; the renderer dresses it
    // as a "Sponsored" block naming the node.
    node_ad: doc.node_ad ? fromV3DocToAd(doc.node_ad) : undefined,
    // The raw ad_preference pointer (the pinned ad's doc_id) — for the edit
    // flow's pin picker to pre-select the current pin.
    ad_target: doc.ad_target || undefined,
    // Group-as-author: the human who authored the post (server-set from the
    // JWT). Always populated — for a normal post it equals author_username;
    // for a group-authored post it is the username while author_key is the
    // group_id.
    posted_by: doc.posted_by || undefined,
    pending_groups: doc.pending_groups?.length ? doc.pending_groups : undefined,
    // Backward compat aliases for DiscoveryPost consumers
    author: username,
    provider,
    post_id: doc.doc_id,
  };
}

/**
 * Map a feed post (D69) to a PostRecord. The feed read carries everything the
 * feed needs inline — resolved media + HLS (in `body.media_refs`), the pinned
 * ad (`ad`) + node ad (`node_ad`), exact `likes`/`comments`, the rank `score`,
 * and the author's `profile` + resolved `avatar_url` — so the client never
 * re-fetches any of it (the N+1 the 267-requests diagnosis named).
 */
export function fromV3FeedPost(doc: V3FeedPost): PostRecord {
  const base = fromV3DocToPost(doc as unknown as V3Document);
  return {
    ...base,
    likes: doc.likes,
    dislikes: (doc as { dislikes?: number }).dislikes,
    reposts: (doc as { reposts?: number }).reposts,
    comments: doc.comments,
    impressions: (doc as { impressions?: number }).impressions,
    reach: (doc as { reach?: number }).reach,
    score: doc.score,
    profile: doc.profile ? fromV3DocToProfile({ ...doc, body: doc.profile } as unknown as V3Document) : undefined,
    avatar_url: doc.avatar_url ?? undefined,
  };
}

// ── Ad (the v3 ad object, D55) ──────────────────────────────────────────────
// An ad is a `posts` doc tagged `ad`: the creative (text + media_refs) plus a
// leaf-typed `offer` (the link that pays) plus a `status`. The read serves a
// pinned post with its ad inline (`doc.ad`); the app renders it as an ad block
// (creative + offer + disclosure — the disclosure is never hidden).

export interface AdOffer {
  kind?: string;
  partner?: string;
  link?: string;
  cta?: string;
  disclosure?: string;
}

/**
 * The product (D89 — the first-class entity). A `posts` doc tagged `product`
 * in the creator's followers group. It is the *stable* thing the ad is about:
 * the affiliate `link` / `partner` / `kind` (moved from the ad's `offer` in
 * D89 — the product is the single source of truth for the link) + the
 * `name` / `price` / `commission` (the projection inputs) + the `pics` (the
 * base layer) + the private business metrics (`actuals` / `calibration`). An
 * ad references it by `product_id` (the variable thing — the creative).
 *
 * Also the shape of an ad's *resolved* product (from the `product_id`, or the
 * legacy embedded `product` section on older ads). Leaf-typed on the doc body
 * (`price`/`commission`/`actuals`/`calibration` are `number` leaves so they're
 * sortable/filterable; the rest are `text`).
 */
export interface AdProduct {
  /** What the ad advertises: a product / a collection / a storefront / nothing. */
  target?: 'product' | 'collection' | 'storefront' | 'none';
  name?: string;
  /** The product's price (the "cost of the item"). */
  price?: number;
  /** The commission the affiliate program pays — a % (0–100) or a flat $. */
  commission?: number;
  commission_is_percent?: boolean;
  /** The product's own photos (the base layer, separate from the creative). */
  pics?: string[];
  /** The actuals box (focus #4): the operator logs the payout from their
   *  affiliate dashboard — the "how much did this actually make?" number. */
  actuals?: number;
  /** Self-calibration (focus #4): the operator's own click→purchase % (0–100),
   *  set from their own clicks + actuals. Overrides the assumed rate. */
  calibration?: number;
  /** The affiliate link (D89 — moved from the ad's `offer`; the product is the
   *  single source of truth for the link). */
  link?: string;
  /** The affiliate partner ("Amazon" / "PartnerStack" / etc.). */
  partner?: string;
  /** The offer kind: `affiliate` | `direct` | `own_store` | `none`. */
  kind?: string;
}

/**
 * The ad's provenance — who made it. Drives the ad block's color scheme +
 * the disclosure line (design: ads-as-posts, creator vs node dressing).
 * - `creator`: a web10 account's own monetization (tagged `ad`). The
 *   disclosure names the creator's web10 account (`author_username`).
 * - `node`: the node operator's inventory (tagged `ad` + `node_ad`, D57).
 *   The disclosure names the node site.
 */
export type AdVariant = 'creator' | 'node';

/**
 * The ad's format (ad-improvements.md) — how an attached ad RENDERS. The
 * attachment is the same for both (the post's `ad_preference` / the node's
 * read-time attach); only the rendering differs:
 * - `inline` (default): the compact `AdBlock` under the post (square thumbnail
 *   + offer CTA + disclosure).
 * - `post`: a full post card (media, likes, comments) + ad dressing, under the
 *   post it's attached to.
 * App-owned rendering shape (D75) — the node doesn't read it.
 */
export type AdFormat = 'inline' | 'post';

export interface AdRecord {
  _id?: string;
  /** The ad's headline (D82) — an ad is a `posts` doc, so it carries the same
   *  optional `title` as any post. The post-format ad's card shows it as its
   *  headline; the inline ad uses it as its line. */
  title?: string;
  text?: string;
  media_refs?: (string | ResolvedMediaRef)[];
  /** The ad doc's created_at — the post-format ad's standalone card shows it
   *  in the post header (an ad is a `posts` doc, so it has one). */
  created_at?: string;
  offer?: AdOffer;
  status?: 'active' | 'paused';
  /** The web10 account that made the ad (from author_key). */
  author_username?: string;
  /** `creator` (default) or `node` — derived from the `node_ad` tag. */
  variant?: AdVariant;
  /** `inline` (default) or `post` — how the attached ad renders. */
  format?: AdFormat;
  /** album doc_ids this ad belongs to (from its `album:<id>` tags) */
  albums?: string[];
  /** The ad's product_id (D89) — the ref to the product doc (a `posts` doc
   *  tagged `product`). Present on new-model ads; the `product` below is the
   *  resolved product (from the product_id, or the legacy embedded section). */
  product_id?: string;
  /** The ad's product (D89) — the resolved product (from the `product_id`, or
   *  the legacy embedded `product` section on older ads). The storefront +
   *  Products tab render these. */
  product?: AdProduct;
}

/** Extract a leaf-typed value: {type, value} → value, string → itself. */
function leafValue(v: unknown): string | undefined {
  if (typeof v === 'string') return v || undefined;
  if (v && typeof v === 'object' && 'value' in v) {
    const s = String((v as { value?: unknown }).value ?? '') || undefined;
    return s;
  }
  return undefined;
}

/** Extract a leaf-typed number: {type:'number', value} → number, number → itself. */
function numValue(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (v && typeof v === 'object' && 'value' in v) {
    const n = Number((v as { value?: unknown }).value);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

/** Parse the product attributes (D89) from a raw product object — the embedded
 *  `product` section on an ad, or a product doc's body. `undefined` when there
 *  are no product fields. */
export function parseProductFields(raw: unknown): AdProduct | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const target = leafValue(r.target) as AdProduct['target'];
  const name = leafValue(r.name);
  const price = numValue(r.price);
  const commission = numValue(r.commission);
  const pics = Array.isArray(r.pics)
    ? r.pics.map((x) => (typeof x === 'string' ? x : leafValue(x))).filter((x): x is string => !!x)
    : undefined;
  const actuals = numValue(r.actuals);
  const calibration = numValue(r.calibration);
  const isPct = r.commission_is_percent === true || leafValue(r.commission_is_percent) === 'true';
  const link = leafValue(r.link);
  const partner = leafValue(r.partner);
  const kind = leafValue(r.kind);
  // A product is "present" if it has any of its fields.
  if (!target && !name && price === undefined && commission === undefined && !pics?.length && actuals === undefined && calibration === undefined && !link && !partner && !kind) {
    return undefined;
  }
  return {
    target: target || (name || price !== undefined || commission !== undefined || link ? 'product' : 'none'),
    name,
    price,
    commission,
    commission_is_percent: isPct,
    pics: pics?.length ? pics : undefined,
    actuals,
    calibration,
    link,
    partner,
    kind,
  };
}

/** Parse the ad's embedded product section (the legacy model — the product as
 *  a section on the ad, pre-D89) from the doc body. */
export function parseProduct(body: Record<string, unknown>): AdProduct | undefined {
  return parseProductFields(body.product);
}

/** Parse a product doc (a `posts` doc tagged `product`, D89) — the doc's body
 *  IS the product attributes. */
export function parseProductDoc(doc: V3Document): AdProduct | undefined {
  return parseProductFields((doc.body || {}) as Record<string, unknown>);
}

export function fromV3DocToAd(doc: V3Document): AdRecord {
  const body = doc.body as Record<string, unknown>;
  const offerRaw = (body.offer || {}) as Record<string, unknown>;
  const tags = doc.tags || [];
  return {
    _id: doc.doc_id,
    title: (body.title as string) || undefined,
    text: (body.text as string) || undefined,
    media_refs: (body.media_refs as (string | ResolvedMediaRef)[]) || undefined,
    created_at: doc.created_at || undefined,
    offer: {
      kind: leafValue(offerRaw.kind),
      partner: leafValue(offerRaw.partner),
      link: leafValue(offerRaw.link),
      cta: leafValue(offerRaw.cta),
      disclosure: leafValue(offerRaw.disclosure),
    },
    status: body.status === 'paused' ? 'paused' : 'active',
    author_username: extractUsername(doc.author_key),
    // D57: a node ad is tagged `ad` + `node_ad` — the node operator's
    // inventory. The renderer dresses it differently + names the node.
    variant: tags.includes('node_ad') ? 'node' : 'creator',
    // The ad's format (ad-improvements.md): `inline` (default) renders as the
    // compact AdBlock; `post` renders as a full post. App-owned (D75).
    format: body.format === 'post' ? 'post' : 'inline',
    albums: tags.filter((t) => t.startsWith('album:')).map((t) => t.slice('album:'.length)),
    // The ad's product ref (D89) — the product_id (the new model). The `product`
    // below is the resolved product (from the product_id, or the legacy
    // embedded section); the projection reads price/commission.
    product_id: leafValue(body.product_id) || undefined,
    // The ad's product (D89) — the resolved product (from the product_id, or
    // the legacy embedded `product` section on older ads).
    product: parseProduct(body),
  };
}

// ── Media ───────────────────────────────────────────────────────────────────

/**
 * A transcoded rendition (D44 — transcoding-foundation.md). The node is
 * ratio-agnostic: width derives from the source ratio, height is the target.
 */
export interface TranscodingVariant {
  width: number;
  height: number;
  fps?: number;
  bitrate_kbps?: number;
  codec?: string;
  duration_seconds?: number;
  url?: { type: string; value: string };
}

/**
 * The media doc's `transcoding_settings` — the document is the status
 * surface (status: processing → done | failed). On a post read, the API
 * carries it into the resolved media ref and mints a per-reader
 * `manifest_url` (a 10-min sig bound to (reader, doc, hls prefix) — the
 * expiry is the group-membership re-check cadence). Path-only URL: the
 * client prepends its API origin.
 */
export interface TranscodingSettings {
  enabled?: boolean;
  status?: 'processing' | 'done' | 'failed';
  variants?: TranscodingVariant[];
  thumbnails?: { width: number; height: number; timestamp_seconds?: number; url?: { type: string; value: string } }[];
  manifest_url?: string;
  error?: string;
}

export interface MediaRecord {
  _id?: string;
  url: string;
  object_key?: string;
  created_at: string;
  mime_type?: string;
  size_bytes?: number;
  width?: number;
  height?: number;
  duration_seconds?: number;
  thumbnail_url?: string;
  thumbnail_object_key?: string;
  /** Present on transcoded video (D44) — the hls.js player picks on
   *  `status === 'done'` + `manifest_url`; anything else plays the
   *  native <video> path (the Phase-2 import path plays raw MP4s). */
  transcoding_settings?: TranscodingSettings;
  caption?: string;
  alt_text?: string;
  origin?: Origin;
  origin_id?: string;
  encrypted?: boolean;
}

/**
 * A media ref as returned by the API read path (`resolve_media_urls`):
 * the post's `media_refs` arrive pre-resolved with a fresh presigned
 * `read_url` (minted from the metadata's object_key on every read).
 */
export interface ResolvedMediaRef {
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
  /** The media doc's transcoding_settings (status + variants + the
   *  read-minted manifest_url) — carried so the feed can pick the hls.js
   *  player for transcoded video without a second read. */
  transcoding_settings?: TranscodingSettings;
}

/** The doc_id a media ref addresses — strings are doc_ids, resolved objects carry it. */
export function mediaRefId(ref: string | ResolvedMediaRef): string {
  return typeof ref === 'string' ? ref : ref.doc_id || '';
}

/** Map an API-resolved media ref (read path) to a MediaRecord. */
export function fromResolvedMediaRef(r: ResolvedMediaRef): MediaRecord {
  return {
    _id: r.doc_id || undefined,
    url: r.read_url || '',
    object_key: r.object_key || undefined,
    created_at: '',
    mime_type: r.mime_type || undefined,
    size_bytes: r.size_bytes || undefined,
    width: r.width || undefined,
    height: r.height || undefined,
    duration_seconds: r.duration_seconds || undefined,
    thumbnail_url: r.thumbnail_url || undefined,
    transcoding_settings: r.transcoding_settings,
  };
}

export function fromV3DocToMedia(doc: V3Document): MediaRecord {
  const body = doc.body as Record<string, unknown>;
  return {
    _id: doc.doc_id,
    url: (body.url as string) || '',
    object_key: (body.object_key as string) || undefined,
    created_at: doc.created_at,
    mime_type: (body.mime_type as string) || undefined,
    size_bytes: (body.size_bytes as number) || undefined,
    width: (body.width as number) || undefined,
    height: (body.height as number) || undefined,
    duration_seconds: (body.duration_seconds as number) || undefined,
    thumbnail_url: (body.thumbnail_url as string) || undefined,
    thumbnail_object_key: (body.thumbnail_object_key as string) || undefined,
    transcoding_settings: (body.transcoding_settings as TranscodingSettings) || undefined,
    caption: (body.caption as string) || undefined,
    alt_text: (body.alt_text as string) || undefined,
    origin: (body.origin as Origin) || undefined,
    origin_id: (body.origin_id as string) || undefined,
    encrypted: body.encrypted as boolean,
  };
}

export interface MediaUploadRequest {
  file: File;
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
  width?: number;
  height?: number;
  durationSeconds?: number;
  thumbnailFile?: File;
  altText?: string;
  service?: 'media' | 'public_media';
}

// ── Profile ─────────────────────────────────────────────────────────────────

export interface ProfileAffiliation {
  name: string;
  directoryId?: string;
}

export function normalizeProfileAffiliation(value: unknown): ProfileAffiliation | null {
  if (!value || typeof value !== 'object') return null;
  const { name, directoryId } = value as Partial<ProfileAffiliation>;
  if (typeof name !== 'string' || !name.trim()) return null;
  return {
    name: name.trim().slice(0, 160),
    ...(typeof directoryId === 'string' && /^(?:ror:[a-z0-9]{9}|sec:\d{1,10})$/.test(directoryId) ? { directoryId } : {}),
  };
}

export interface ProfileRecord {
  _id?: string;
  display_name?: string;
  avatar_ref?: string;
  banner_ref?: string;
  bio?: string;
  website?: string;
  location?: string;
  workplace?: ProfileAffiliation | null;
  school?: ProfileAffiliation | null;
  /** The post doc_ids pinned to the top of the owner's profile Posts tab
   *  (social/profile-pins.md). Order = display order (index 0 = top); at most
   *  3 (MAX_PROFILE_PINS, profilePins.ts). A doc-id-only list — never an
   *  access grant: each pinned post still passes its own read gate (I3). */
  pinned_post_ids?: string[];
  updated_at?: string;
}

export function fromV3DocToProfile(doc: V3Document): ProfileRecord {
  const body = doc.body as Record<string, unknown>;
  return {
    _id: doc.doc_id,
    display_name: (body.display_name as string) || undefined,
    avatar_ref: (body.avatar_ref as string) || undefined,
    banner_ref: (body.banner_ref as string) || undefined,
    bio: (body.bio as string) || undefined,
    website: (body.website as string) || undefined,
    location: (body.location as string) || undefined,
    workplace: normalizeProfileAffiliation(body.workplace) ?? undefined,
    school: normalizeProfileAffiliation(body.school) ?? undefined,
    // The wire is not trusted to be tidy: string ids only, deduped, capped at
    // the pin limit (the same normalization the data layer applies — keep the
    // two in step, profile-pins.md).
    pinned_post_ids: normalizePinsField(body.pinned_post_ids),
    updated_at: doc.updated_at,
  };
}

/** The parse-side pin normalization (types stays dependency-free — the
 *  behavior twin of profilePins.normalizePinnedPostIds, pinned by tests in
 *  both directions). */
function normalizePinsField(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of value) {
    if (typeof v !== 'string' || !v || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
    if (out.length === 3) break;
  }
  return out.length ? out : undefined;
}

// ── Comments (refs) ─────────────────────────────────────────────────────────

export interface CommentRecord {
  author_key?: string;
  posted_by?: string;
  author_name?: string;
  author_href?: string;
  _id?: string;
  post_id: string;
  text: string;
  created_at: string;
  updated_at?: string;
  parent_id?: string;
  author_username?: string;
  author_provider?: string;
  origin?: Origin;
  origin_id?: string;
  /** The comment's photos (comments.md "Photos in comments") — media doc_ids
   *  on the write path, resolved `{read_url, …}` objects on the read path (the
   *  node's `resolve_media_urls_in_docs` rewrites them, the post's own
   *  convention). */
  media_refs?: (string | ResolvedMediaRef)[];
}

export function fromV3DocToComment(doc: V3Document): CommentRecord {
  const body = doc.body as Record<string, unknown>;
  return {
    _id: doc.doc_id,
    author_key: doc.author_key,
    posted_by: doc.posted_by,
    author_href: doc.author_key?.includes('/groups/') ? `/groups/${encodeURIComponent(doc.author_key)}` : undefined,
    // ref_value is the immediate parent (a COMMENT for replies), never the
    // owning post when body.post_id is available.
    post_id: (body.post_id as string) || doc.ref_value || '',
    text: (body.text as string) || '',
    created_at: doc.created_at,
    updated_at: doc.updated_at,
    parent_id: (body.parent_id as string) || undefined,
    author_username: extractUsername(doc.author_key),
    author_provider: extractProvider(doc.author_key),
    origin: (body.origin as Origin) || undefined,
    origin_id: (body.origin_id as string) || undefined,
    media_refs: (body.media_refs as (string | ResolvedMediaRef)[]) || undefined,
  };
}

// ── Reactions (refs) ────────────────────────────────────────────────────────

export interface ReactionRecord {
  author_key?: string;
  posted_by?: string;
  _id?: string;
  target_service: 'posts' | 'comments';
  target_id: string;
  type: string;
  created_at: string;
  author_username?: string;
  author_provider?: string;
}

export function fromV3DocToReaction(doc: V3Document): ReactionRecord {
  const body = doc.body as Record<string, unknown>;
  return {
    _id: doc.doc_id,
    author_key: doc.author_key,
    posted_by: doc.posted_by,
    target_service: (body.target_service as 'posts' | 'comments') || 'posts',
    target_id: doc.ref_value || (body.target_id as string) || '',
    type: (body.type as string) || 'like',
    created_at: doc.created_at,
    author_username: extractUsername(doc.author_key),
    author_provider: extractProvider(doc.author_key),
  };
}

// ── DMs (group-based) ───────────────────────────────────────────────────────

export interface DmRecipient {
  username: string;
  provider: string;
}

export interface DmRecord {
  _id?: string;
  message: string;
  sent_at: string;
  updated_at?: string;
  sender_username: string;
  sender_provider: string;
  recipient_username: string;
  recipient_provider: string;
  media_refs?: string[];
  encrypted?: boolean;
  subject?: string;
  to?: DmRecipient[];
  cc?: DmRecipient[];
  bcc?: DmRecipient[];
}

export function fromV3DocToDm(doc: V3Document): DmRecord {
  const body = doc.body as Record<string, unknown>;
  return {
    _id: doc.doc_id,
    message: (body.message as string) || '',
    sent_at: doc.created_at,
    updated_at: doc.updated_at,
    sender_username: extractUsername(doc.author_key) || (body.sender_username as string) || '',
    sender_provider: extractProvider(doc.author_key) || (body.sender_provider as string) || '',
    recipient_username: (body.recipient_username as string) || '',
    recipient_provider: (body.recipient_provider as string) || '',
    media_refs: (body.media_refs as string[]) || undefined,
    encrypted: body.encrypted as boolean,
    subject: (body.subject as string) || undefined,
    to: (body.to as DmRecipient[]) || undefined,
    cc: (body.cc as DmRecipient[]) || undefined,
    bcc: (body.bcc as DmRecipient[]) || undefined,
  };
}

// ── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Extract username from author_key.
 * V3 author_key format: "web10.app/users/username" or "provider/username"
 */
export function extractUsername(authorKey: string): string {
  const parts = authorKey.split('/');
  return parts[parts.length - 1] || authorKey;
}

/**
 * Extract provider from author_key.
 */
export function extractProvider(authorKey: string): string {
  const parts = authorKey.split('/');
  if (parts.length >= 2) {
    // "web10.app/users/username" → "web10.app"
    // "provider/username" → "provider"
    return parts[0];
  }
  return 'web10';
}

// ── Feed sort ───────────────────────────────────────────────────────────────

export type FeedSort = 'newest' | 'oldest' | 'most_reacted';
export type DiscoverSort = 'recent' | 'trending';

// ── Settings ────────────────────────────────────────────────────────────────

export interface AppSettings {
  defaultVisibility?: 'public' | 'private';
  /**
   * Real-time messages (WebRTC P2P). When on, the app opens a P2P peer on
   * sign-in: messages are delivered instantly over a data channel when both
   * parties are online, and the user shows as online. When off, no P2P peer
   * is opened — messages still work via CRUD (poll/read), but there's no
   * instant nudge and the user shows as offline. Default: on.
   */
  p2pEnabled?: boolean;
  /** The feed's knob tuning (the D36 power-mean state) — persisted so the
    *  app remembers how the user tuned their feed across sessions/devices. */
  feedKnobs?: KnobState;
  /** The watch page's "What's next" relatedness preset (watch-page.md) — how
    *  hard the queue tilts toward the current video (mixed / more-like-this /
    *  same-creator / just-the-feed). Persisted so the tuning survives across
    *  sessions (URL > saved > default). */
  watchRelatedness?: string;
  /**
   * Per-conversation read cursors for the Messages unread badge. Keyed by the
   * conversation key (e.g. `api.localhost/bob--api.localhost/alice`), value is
   * the ISO timestamp of the last message the user has read in that
   * conversation. A conversation is unread when its latest message from the
   * OTHER party is newer than its cursor. Persisted so the badge survives
   * across sessions/devices (the same pattern as the notifications `last_seen`
   * cursor). DMs are NOT a notification — they have their own badge on the
   * Messages icon (messagesUnread.ts).
   */
  dmReadCursors?: Record<string, string>;
}

// ── Legacy types (backward compat) ──────────────────────────────────────────

export type CrmStatus = 'green' | 'yellow' | 'red';

export interface ContactRecord {
  _id?: string;
  username: string;
  provider: string;
  display_name?: string;
  labels?: string[];
  added_at?: string;
  note?: string;
  spam_flagged?: boolean;
  crm_status?: CrmStatus;
  email?: string;
  phone?: string;
  company?: string;
  role?: string;
  links?: string;
  custom_fields?: Record<string, string>;
}

export type FollowStatus = 'pending' | 'active' | 'rejected' | 'blocked';

export interface FollowRecord {
  _id?: string;
  username: string;
  provider: string;
  status: FollowStatus;
  followed_at?: string;
  notify?: boolean;
}

export interface InboxRecord {
  _id?: string;
  author_username: string;
  author_provider: string;
  post_id: string;
  delivered_at: string;
  post_body?: Record<string, unknown>;
  read?: boolean;
  score?: number;
  origin?: string;
}
