// The shared discover card's data model (D73). These are the shapes the
// presentational card consumes — the apps map their own data-layer records
// onto these. Keeping them here (not in an app's data layer) is what lets one
// card serve both web10-social and marketing-ui.

/** A transcoded rendition (the node preserves the source ratio across them). */
export interface TranscodingVariant {
  width: number;
  height: number;
  fps?: number;
  bitrate_kbps?: number;
  codec?: string;
  duration_seconds?: number;
}

/**
 * The media doc's `transcoding_settings` (D44). On a read, the API carries it
 * into the resolved media ref and mints a per-reader `manifest_url` (a 10-min
 * sig bound to (reader, doc, hls prefix)). Path-only URL: the consumer
 * prepends its API origin.
 */
export interface TranscodingSettings {
  enabled?: boolean;
  status?: 'processing' | 'done' | 'failed';
  variants?: TranscodingVariant[];
  manifest_url?: string;
  error?: string;
}

/**
 * A media item as the card's player consumes it (the social app's MediaRecord
 * shape, narrowed to the fields the player + carousel read). `url` is the raw
 * source file (HEVC/AV1 — undecodable in mobile Chrome); a transcoded video
 * plays through `transcoding_settings.manifest_url` (H.264/AAC HLS) instead.
 */
export interface MediaItem {
  _id?: string;
  url: string;
  object_key?: string;
  created_at?: string;
  mime_type?: string;
  size_bytes?: number;
  width?: number;
  height?: number;
  duration_seconds?: number;
  thumbnail_url?: string;
  alt_text?: string;
  transcoding_settings?: TranscodingSettings;
}

/** A comment as the thread renders it (the social app's CommentRecord shape).
 *
 * The threading model (comments.md, the Facebook shape): `parent_id` is set on
 * a reply (the parent comment's doc_id); a top-level comment has none. The
 * reader is PAGED — it returns one page of top-level comments (the server
 * filters `ref_value = postId`, orders by `created_at`, applies the keyset
 * cursor) + a `nextCursor` for "view more comments". A comment's replies are
 * a separate paged read (`readReplies`, the "view more replies" page).
 * `likeCount` / `likedByMe` are resolved by the app from the reactions read;
 * absent → the thread renders no like UI.
 */
export interface CommentItem {
  author_name?: string;
  author_href?: string;
  posted_by?: string;
  _id?: string;
  text: string;
  author_username?: string;
  author_provider?: string;
  created_at: string;
  /** Set on a reply: the parent comment's doc_id. */
  parent_id?: string;
  /** The comment's like count (the app resolves it; absent → no like UI). */
  likeCount?: number;
  /** Whether the reader liked this comment (the app resolves it). */
  likedByMe?: boolean;
  /** Whether the reader authored this comment (the app resolves it from the
   *  token). Gates the Edit / Delete actions — absent/`false` → read-only. */
  isOwn?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  /** The comment's photos, resolved to displayable media (the app maps its
   *  resolved `media_refs` onto `MediaItem`). Absent/empty → no media renders. */
  media?: MediaItem[];
}

/** One keyset-cursor page of comments + the cursor for the next page (null
 *  when the thread is exhausted). `replyCounts` (optional, the social app
 *  provides it) maps each top-level comment's doc_id to its total reply
 *  count — the thread uses it to pre-fetch each comment's first reply page
 *  and to show "view more replies" only where there is more. Absent (e.g.
 *  the marketing public-ledger reader, which returns the whole flat
 *  conversation) → the thread builds the tree from the returned comments
 *  alone. */
export interface CommentPageResult {
  comments: CommentItem[];
  nextCursor: string | null;
  replyCounts?: Record<string, number>;
}

/** The top-level comment reader the thread calls (injected by the app — the
 *  data seam). Paged: returns one page + a `nextCursor` for "view more
 *  comments". */
export type ReadComments = (
  postId: string,
  groups?: string[],
  opts?: { cursor?: string; limit?: number },
) => Promise<CommentPageResult>;

/** The reply reader the thread calls for "view more replies" (injected; the
 *  server filters `ref_value = commentId`). Paged like ReadComments. */
export type ReadReplies = (
  commentId: string,
  groups?: string[],
  opts?: { cursor?: string; limit?: number },
) => Promise<CommentPageResult>;

/** The comment writer the thread calls (injected; absent in `remote` mode).
 * `parentId` present = a reply to that comment (refs the parent); absent =
 * top-level (refs the post). `mediaRefs` = the doc_ids of photos the app
 * already uploaded (the thread uploads them through `uploadMedia` first). */
export type CreateComment = (args: {
  postId: string;
  text: string;
  parentId?: string;
  postAuthor?: string;
  postService?: string;
  groups?: string[];
  mediaRefs?: string[];
  identity?: string | null;
}) => Promise<CommentItem | null>;

/**
 * Uploads one comment photo and returns its doc_id + a displayable preview.
 * The app owns the upload (presigned form + confirm, the same `uploadMedia` a
 * post uses); the shared thread only needs the resulting `docId` (for the
 * write) and a `url` (the local preview, for the tray). Absent → the thread
 * hides the attach control and degrades to text-only.
 */
export type UploadCommentMedia = (file: File) => Promise<{
  docId: string;
  url: string;
  thumbUrl?: string;
  width?: number;
  height?: number;
  mimeType?: string;
}>;

/**
 * An ad attached to a post (the `ad_preference` / node read-time attach). The
 * apps map their ad records onto this; the card renders it via the injected
 * `renderAd` seam (the shared package is presentational and doesn't know the
 * app's ad components). Structurally compatible with the social app's
 * `AdRecord`. `format` is how the attached ad renders (`inline` = the compact
 * block, `post` = a full post-like card) — the app's `renderAd` decides.
 */
export interface DiscoverAd {
  _id?: string;
  /** The ad's headline (D82) — an ad is a `posts` doc, so it carries the same
   *  optional `title` as any post. The post-format card shows it as its
   *  headline; the inline block uses it as its line. */
  title?: string;
  text?: string;
  media_refs?: unknown[];
  /** The ad doc's created_at — the post-format ad's standalone card shows it
   *  in the post header (an ad is a `posts` doc, so it has one). */
  created_at?: string;
  offer?: {
    kind?: string;
    partner?: string;
    link?: string;
    cta?: string;
    disclosure?: string;
  };
  status?: string;
  author_username?: string;
  /** `creator` (default) or `node` — drives the provenance dressing. */
  variant?: 'creator' | 'node';
  /** `inline` (default) or `post` — how the attached ad renders. */
  format?: 'inline' | 'post';
  albums?: string[];
}

/**
 * The discover card's post. The apps map their feed/discover records onto this.
 * `id` is the post's doc_id (the comment/reaction target).
 */
export interface DiscoverPost {
  id: string;
  author: string;
  author_username?: string;
  /** The display name (the marketing card's post.name; the social app's
   *  profile display_name). Falls back to the username-derived name. */
  display_name?: string;
  /** The post's headline (D82) — the short, punchy line that leads the card.
   *  Optional: a post with no title renders caption-only. `text` is the
   *  caption (the longer body). */
  title?: string;
  text?: string;
  tags?: string[];
  content_kind?: 'shiur' | 'music' | 'general';
  created_at: string;
  likes?: number;
  dislikes?: number;
  comments?: number;
  reposts?: number;
  /** Impressions (D86) — total delivery events. The video wall (HomeCard) shows
   *  it YouTube-style in the metadata line ("N views"). */
  impressions?: number;
  /** Reach (D86) — distinct readers who saw the post. */
  reach?: number;
  score?: number;
  media?: MediaItem[];
  /**
   * A repost (reposts.md): when set, this post is a REPOST of the post whose
   * doc_id is `repost_of`. It is a real post doc that carries the reposter's
   * optional comment in `text` and references the original by doc_id. The card
   * renders it as a "reposted" card with the original embedded (fetched via the
   * `readRepostOriginal` seam). Absent on a normal post.
   */
  repost_of?: string;
  /** The creator's pinned ad (the read serves it inline, I3-checked). */
  ad?: DiscoverAd;
  /** The node's ad (attached at the operator's percentage, D57). */
  node_ad?: DiscoverAd;
}

/**
 * The original post a repost embeds (reposts.md). The app resolves it by
 * `repost_of` doc_id (I3: the reader must be able to read the original — a post
 * the reader can't read degrades to the "unavailable" placeholder). The shared
 * card renders it as a nested, read-only block (author, text, media).
 */
export interface RepostOriginal {
  /** The original's author username (the handle). */
  author_username?: string;
  /** The original's display name (falls back to the username-derived name). */
  display_name?: string;
  /** The original's avatar (a displayable URL; absent → the initial fallback). */
  avatar_url?: string;
  /** The original's caption (the longer body). */
  text?: string;
  /** The original's media, resolved to displayable items. */
  media?: MediaItem[];
  /** The original's creation time (the embed's "· 3h" line). */
  created_at?: string;
}

/**
 * Resolves the original a repost embeds (the `repost_of` doc_id → the original's
 * author / text / media). Injected by the app (the data seam) — the shared card
 * is presentational and knows nothing about wapi or the public ledger. Returns
 * `null` when the reader can't read the original (I3 — the embed degrades to
 * "unavailable"). Absent (e.g. a surface that doesn't resolve reposts) → the
 * card renders no embed.
 */
export type ReadRepostOriginal = (repostOf: string) => Promise<RepostOriginal | null>;
