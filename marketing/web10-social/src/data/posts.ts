import { indexed } from './indexed';
import { getV3Client } from './v3';
import { API_ORIGIN, gateFetchInit } from '../lib/origins';
import {
  getDiscoverGroupId,
  followersGroupId,
  closeFriendsGroupId,
  ensureFollowers,
} from './groups';
import type { PostRecord, MediaRecord, MediaUploadRequest, Visibility, ResolvedMediaRef, ProfileRecord } from './types';
import type { V3Document } from './v3';
import { fromV3DocToPost, fromV3DocToMedia, fromResolvedMediaRef, fromV3DocToProfile, mediaRefId, extractUsername, dropAdPosts } from './types';
import { getActingAuthor, actingPostGroups } from './actingIdentity';
import { resolveFaceMedia, GROUP_FACE_SQL } from '@web10/discover/face';
import { mentionedUsernames } from './mentions';
import { hashtagTexts } from './hashtags';
import { sendNotification } from './notifications';
import { postStorageForm, StorageUploadError, withAbortDeadline } from '../lib/storageUpload';
import { ensureDraftActive, postWriteWasRejected, UncertainPostPublish } from '../lib/publishRecovery';

/** Resolve group faces under their own readable groups, never as user profiles. */
export async function resolvePostAuthors(posts: PostRecord[], isCurrent?: () => boolean): Promise<PostRecord[]> {
  const current = () => { if (isCurrent && !isCurrent()) throw new Error('Author scope ended'); };
  current();
  const groups = [...new Set(posts.map((post) => post.author_key).filter((key): key is string => !!key?.includes('/groups/')))];
  if (!groups.length) return posts;
  const w = getV3Client();
  const faces = await resolveFaceMedia(async (sql, scope, prepare) => {
    current();
    const result = await w.query(sql, { groups: scope, prepare });
    current();
    return result.rows;
  }, GROUP_FACE_SQL, groups, 'group_id');
  current();
  return posts.map((post) => {
    if (!post.author_key?.includes('/groups/')) return post;
    const face = faces.get(post.author_key);
    const name = face?.name || post.author_key.split('/').pop() || 'Group';
    return { ...post, group_identity: { name }, profile: { display_name: name }, avatar_url: face?.avatar_url };
  });
}

// ── Post data layer (v3) ─────────────────────────────────────────────────────
// Posts live in the `posts` collection. Visibility is controlled by GROUPS:
//   - public posts: attached to discover group + followers group
//   - followers-only: attached to followers group only
//   - private: attached to close-friends group only
// No collection split — one `posts` collection, groups define access.

/**
 * Tags reserved for the ad machinery (ads.md / node-ads.md, D55/D57). A `posts`
 * doc carrying `ad` IS an ad (the catalog splits on it, the feed read drops it
 * from the standalone list, the read-time join serves it attached); `node_ad`
 * marks the operator's node inventory (found by `get_active_node_ads` on the
 * discover group); `ad_album` is an ad album. These are written ONLY by the ad
 * catalog (`ads-catalog.ts`), never by a user post. If a user could tag their
 * own post `#ad`, it would be misclassified as ad inventory (dropped from the
 * feed, or — worse — served as someone else's attached ad). The node stays
 * generic (D60) and doesn't police tags, so the app guards its own write path.
 */
export const RESERVED_POST_TAGS = ['ad', 'node_ad', 'ad_album'] as const;

/**
 * Throw if `tags` carry a reserved ad-machinery tag. The user-facing error
 * names the tag so the composer can show it ("not so fast — `#ad` is a web10
 * ads-only tag"). Returns the offending tags (empty when clean).
 */
export function reservedTagViolation(tags?: string[]): string[] {
  if (!tags?.length) return [];
  const reserved = RESERVED_POST_TAGS.filter((t) => tags.includes(t));
  return reserved;
}

/**
 * Create a new post record.
 * Media files should be uploaded first via uploadMedia(), then referenced
 * through media_refs.
 *
 * `adPreference` (the v3 ad preference, ads-dissemination.md): when set, the
 * post is created with its `ad_preference` column (`pinned` + the ad's doc_id,
 * or `none`). The read then serves the post with the pinned ad inline.
 *
 * `authorAs` (group-as-author): when set to a group_id, the post is authored
 * as the group — `author_key` = the group_id, `posted_by` = the JWT username.
 * The caller must hold a role in the group that grants `create` on `posts`
 * (owner/moderator), and the group must be able to write in each target group.
 * When set, `groups` MUST be provided (the group's groups, not the user's
 * personal followers).
 */
export async function createPost(
  post: Omit<PostRecord, '_id'>,
  groups?: string[],
  adPreference?: { mode: 'none' | 'pinned'; target?: string },
  authorAs?: string,
  signal?: AbortSignal,
): Promise<PostRecord> {
  ensureDraftActive(signal);
  const w = getV3Client();
  const token = w.readToken();
  if (!token) throw new Error('not authenticated');

  // Reserved ad-machinery tags (ad / node_ad / ad_album) are the ad catalog's
  // to write — a user post carrying one would be misclassified as ad inventory.
  const reserved = reservedTagViolation(post.tags);
  if (reserved.length) {
    throw new Error(
      `Not so fast — #${reserved.join(', #')} is a web10 ads-only tag. ` +
      'Ads are made in Monetization, not tagged on a post.',
    );
  }

  const body: Record<string, unknown> = {
    // The post's two bodies of text (D82): `title` (the optional headline) +
    // `text` (the caption). The node stores the body opaquely — zero node
    // surface (D60); the app writes + reads the field.
    title: post.title,
    text: post.text,
    media_refs: post.short_media_ref ? [...(post.media_refs || []), mediaRefId(post.short_media_ref)] : post.media_refs,
    short_media_ref: post.short_media_ref ? mediaRefId(post.short_media_ref) : undefined,
    short_media_original: post.short_media_ref && post.short_media_original ? true : undefined,
    ...(post.client_publish_id && { client_publish_id: post.client_publish_id }),
    origin: post.origin,
    origin_id: post.origin_id,
    visibility: post.visibility,
    location: post.location,
    mentions: post.mentions,
    mention_usernames: mentionedUsernames(post.text),
    // The hashtag index (D110): derived from the body's `#tag` prose — NOT the
    // doc `tags` column (the machine's vocabulary: short/video/music/ad/…).
    hashtags: hashtagTexts(post.text),
    encrypted: post.encrypted,
    // Tags are a first-class column the read side already maps (fromV3DocToPost).
    // The composer sets ['short'] for a 9:16 video post (shorts.md) — the
    // server-side feed filter keys off has(tags, 'short').
    tags: post.tags,
    ...(post.content_kind ? { content_kind: post.content_kind } : {}),
    // A repost (reposts.md): the doc_id of the post this one reposts. Only set
    // by createRepost — a normal post never carries it.
    repost_of: post.repost_of,
  };

  // Default groups based on visibility. When posting as a group (authorAs),
  // groups MUST be provided (the group's groups, not the user's personal
  // followers) — there is no sensible default for a group post.
  let targetGroups: string[];
  if (authorAs) {
    if (!groups?.length) {
      throw new Error('posting as a group requires explicit target groups');
    }
    targetGroups = groups;
  } else {
    const visibility = post.visibility || 'public';
    targetGroups = groups || determinePostGroups(visibility, token.username);
    // Public/friends posts attach to the user's OWN followers group — ensure
    // it exists (user as owner) so the post surfaces in the user's own feed
    // (the feed reads the user's groups minus discover). Best-effort: a
    // failure here must not block the post (it still lands on discover for
    // public).
    if (!groups && visibility !== 'private') {
      try {
        await ensureFollowers(token.username);
      } catch (e) {
        console.warn('[social-feed] createPost — ensureFollowers failed (non-fatal):', e);
      }
    }
  }

  console.log('[social-feed] createPost — authorAs:', authorAs ?? 'self', 'target groups:', JSON.stringify(targetGroups), 'ad_preference:', JSON.stringify(adPreference ?? null));

  const options = {
    groups: targetGroups,
    ...(adPreference ? { ad_preference: adPreference } : {}),
    ...(authorAs ? { author_as: authorAs } : {}),
  };
  let doc: V3Document;
  ensureDraftActive(signal);
  try {
    doc = await w.create('posts', body, options);
  } catch (error) {
    ensureDraftActive(signal);
    if (!post.client_publish_id || postWriteWasRejected(error)) throw error;
    const readBack = createPostReadBack(w, token, post.client_publish_id, targetGroups, authorAs);
    console.warn('[social-feed] post write response uncertain; checking read-only');
    const found = await readBack();
    if (!found) throw new UncertainPostPublish(async () => {
      const result = await readBack();
      return result && fromV3DocToPost(result);
    });
    doc = found;
  }
  ensureDraftActive(signal);
  console.log('[social-feed] createPost — success, doc_id:', doc.doc_id);
  for (const username of mentionedUsernames(post.text)) {
    sendNotification({ username, provider: token.provider }, { type: 'post_mention', from: authorAs || token.username, ref_doc_id: doc.doc_id });
  }
  return fromV3DocToPost(doc);
}

function createPostReadBack(
  w: ReturnType<typeof getV3Client>, owner: { username: string; provider: string }, marker: string, groups: string[], authorAs?: string,
) {
  const { username, provider } = owner;
  const stillSame = () => {
    const current = w.readToken();
    return current?.username === username && current?.provider === provider;
  };
  let pending: Promise<V3Document | undefined> | undefined;
  return async () => {
    if (!stillSame()) return undefined;
    // The SDK read is not cancelable. Keep one outstanding read rather than
    // piling up requests if the user checks again while it is still hung.
    pending ??= w.read('posts', { groups, limit: 50 }).then(rows => {
      if (!stillSame()) return undefined;
      const matches = rows.filter(doc => doc.body.client_publish_id === marker && (authorAs
        ? doc.author_key === authorAs && doc.posted_by === username
        : doc.author_key === username || doc.author_key === `${provider}/users/${username}`));
      const unique = new Map(matches.map(doc => [doc.doc_id, doc]));
      return unique.size === 1 ? [...unique.values()][0] : undefined;
    }).catch(() => undefined).finally(() => { pending = undefined; });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([pending, new Promise<undefined>(resolve => { timer = setTimeout(resolve, 5000); })]);
      return stillSame() ? result : undefined;
    } finally { clearTimeout(timer); }
  };
}

/**
 * Create a repost of `original` (reposts.md).
 *
 * A repost is a REAL post doc — not a reaction. It lands in the reposter's
 * followers group (the same groups a normal public post uses) so it shows up
 * in the reposter's followers' feed, rendered as a "reposted" card with the
 * original embedded. The reposter's optional comment rides in `text`; the
 * original is referenced by `repost_of` (its doc_id) — the repost carries no
 * copy of the original's content (I3: reading a repost never grants access to
 * the original beyond what the reader can already read).
 *
 * `comment` is optional — an empty comment is a plain repost (the X/Twitter
 * "retweet" without a quote).
 */
export async function createRepost(
  original: { _id?: string },
  comment: string,
  authorAs: string | null = getActingAuthor() || null,
  groups?: string[],
): Promise<PostRecord> {
  if (!original._id) throw new Error('cannot repost a post without an id');
  if (groups && !groups.length) throw new Error('Reposting requires at least one destination group.');
  return createPost({
    text: comment.trim() || undefined,
    media_refs: [],
    created_at: new Date().toISOString(),
    visibility: 'public',
    repost_of: original._id,
  }, groups ?? (authorAs ? [...new Set([...await actingPostGroups(authorAs), getDiscoverGroupId()])] : undefined), undefined, authorAs || undefined);
}

/**
 * Count reposts on a set of posts (reposts.md: a repost is a POST, not a
 * reaction). The count is the number of `posts` whose `body.repost_of` points
 * at each post — one per reposter, so it is self-healing (delete your repost
 * post and the tally drops). This is the surface-level analog of the feed
 * query's I3-scoped `repost_of` join (the D73 reference): the same `posts`
 * service, scoped to the caller's readable groups, so a private post's repost
 * tally is not visible to non-members.
 *
 * `groups` is the reader's readable set (the feed's followers groups + the
 * discover board, the same union the feed's engagement reads use). A post
 * attached to N readable groups surfaces N rows in the boundary CTE, so the
 * count is `count(DISTINCT doc_id)` — one per reposter, not one per (repost,
 * group) pair. Returns per-original counts; a post with no reposts is absent
 * (the caller treats absent as 0).
 */
export async function readRepostCounts(
  postIds: string[],
  groups: string[],
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  if (!postIds.length || !groups.length) return counts;
  const w = getV3Client();
  const quoted = postIds.map((id) => `'${id.replace(/'/g, "''")}'`).join(', ');
  try {
    const result = await indexed('reposts', () => w.query(
      `SELECT repost_of, count(DISTINCT doc_id) AS n FROM posts.by_repost WHERE repost_of IN (${quoted}) GROUP BY repost_of`, { groups },
    ), () => w.query(
      "SELECT JSONExtractString(body, 'repost_of') AS repost_of, count(DISTINCT doc_id) AS n " +
        `FROM posts WHERE JSONExtractString(body, 'repost_of') IN (${quoted}) ` +
        "GROUP BY JSONExtractString(body, 'repost_of')",
      { groups },
    ));
    for (const row of result.rows) {
      const ref = String(row.repost_of);
      if (ref) counts[ref] = Number(row.n) || 0;
    }
    console.log(
      '[social-post] readRepostCounts —',
      Object.values(counts).reduce((a, b) => a + b, 0), 'reposts over', postIds.length, 'posts',
    );
  } catch (e) {
    // A failed count degrades to zero (the feed's 3.25.x pattern) — the icon
    // just shows no tally rather than the surface failing to load.
    console.warn('[social-post] readRepostCounts — failed (degrading to zero):', e);
  }
  return counts;
}

/**
 * Read the set of post doc_ids the READER has reposted (reposts.md: the
 * "I reposted this" fill). A repost is a real post the reader authored whose
 * `body.repost_of` points at the original, so the fill is derived from the
 * reader's own posts — the surface-level analog of the feed's
 * `readFeedReactions` own-post read (the D73 reference). Reads the reader's
 * own followers group (where their posts live) and returns the set of
 * `repost_of` targets. A failure degrades to an empty set (the hearts just
 * stay unfilled rather than the surface failing to load).
 */
export async function readMyRepostedIds(): Promise<Set<string>> {
  const ids = new Set<string>();
  const w = getV3Client();
  const token = w.readToken();
  if (!token) return ids;
  try {
    const identity = getActingAuthor();
    const docs = await w.read('posts', { groups: identity ? await actingPostGroups(identity) : [followersGroupId(token.username)] });
    for (const doc of docs) {
      if (identity ? doc.author_key !== identity : doc.author_key.includes('/groups/') || extractUsername(doc.author_key) !== token.username) continue;
      const repostOf = (doc.body as Record<string, unknown>).repost_of as string | undefined;
      if (repostOf) ids.add(repostOf);
    }
  } catch (e) {
    console.warn('[social-post] readMyRepostedIds — failed (degrading to empty):', e);
  }
  return ids;
}

/**
 * Determine which groups a post should be attached to based on visibility.
 */
export function determinePostGroups(visibility: Visibility, username: string): string[] {
  switch (visibility) {
    case 'public':
      return [getDiscoverGroupId(), followersGroupId(username)];
    case 'friends':
      return [followersGroupId(username)];
    case 'private':
      return [closeFriendsGroupId(username)];
    default:
      return [getDiscoverGroupId(), followersGroupId(username)];
  }
}

/**
 * Read posts from specific groups.
 */
export async function readPosts(
  groups: string[],
  opts?: { limit?: number; offset?: number; surface?: string },
): Promise<PostRecord[]> {
  const w = getV3Client();
  const docs = await w.read('posts', {
    groups,
    limit: opts?.limit,
    offset: opts?.offset,
    // The D86 surface label: when present, the node logs a delivery impression
    // per returned post (the read path's delivery capture). A surface that
    // tracks dwell (profile) passes its label so the client-gated viewport
    // signals are gated on a same-surface delivery.
    ...(opts?.surface ? { surface: opts.surface } : {}),
  });
  return resolvePostAuthors(docs.map(fromV3DocToPost));
}

/**
 * Read the owner's OWN posts.
 *
 * A post is attached to the AUTHOR's groups (determinePostGroups): public +
 * friends posts go to the author's followers group, private posts to the
 * author's close-friends group. So the owner's own posts are exactly the
 * posts attached to the owner's OWN followers + close-friends groups — NOT
 * the owner's feed (every group they belong to, which is everyone they follow
 * + communities + DMs + app-storage groups). Reading the feed groups here was
 * the "my profile shows everybody's posts" bug.
 */
export async function readMyPosts(opts?: { limit?: number; surface?: string }): Promise<PostRecord[]> {
  const w = getV3Client();
  const token = w.readToken();
  if (!token) return [];
  const myGroups = [followersGroupId(token.username), closeFriendsGroupId(token.username)];
  console.log('[social-feed] readMyPosts — own groups:', JSON.stringify(myGroups));
  // Ad docs (tagged `ad`) + product docs (tagged `product`, D89) are inventory,
  // not content. They must be excluded at the SQL level (before the LIMIT), not
  // dropped after it: a creator who batch-creates ads has those ads as the
  // newest docs in the followers group, so a plain group read (LIMIT before the
  // client filter) returns a page full of inventory and zero real posts — the
  // profile shows one post (or none) even though real posts sit below the ad
  // block. Same bug class as the feed's 3.223.1 fix. The query engine (D73) is
  // the seam: the app writes its own SELECT over `posts` scoped to the owner's
  // groups, with the exclusion in the WHERE clause. `dropAdPosts` stays as the
  // backstop for the attached-ad join.
  const limit = opts?.limit ?? 50;
  const sql =
    'SELECT p.doc_id AS doc_id, p.author_key AS author_key, p.posted_by AS posted_by, p.body AS body, p.tags AS tags, ' +
    'p.created_at AS created_at, p.ref_value AS ref_value, p.ad_mode AS ad_mode, p.ad_target AS ad_target ' +
    "FROM posts p WHERE not has(p.tags, 'ad') AND not has(p.tags, 'product') " +
    'ORDER BY toUnixTimestamp64Milli(p.created_at) DESC ' +
    `LIMIT ${limit}`;
  try {
    const scope = { groups: myGroups, ...(opts?.surface ? { surface: opts.surface, contentService: 'posts' } : {}) };
    const result = await indexed('newest',
      () => w.query(newestPostsSql(limit), { ...scope, prepare: { documents: true, media: true, ads: true } }),
      () => w.query(sql, { ...scope, prepare: { media: true, ads: true } }));
    return dropAdPosts(result.rows.map((r) => fromV3DocToPost(r as unknown as V3Document)));
  } catch (e) {
    console.error('[social-feed] readMyPosts — query failed, falling back to group read:', e);
    const posts = await readPosts(myGroups, opts);
    return dropAdPosts(posts);
  }
}

/** The newest posts in these groups, without ads and products, looked up instead of searched for. */
const newestPostsSql = (limit: number) =>
  'SELECT p.doc_id AS doc_id, p.author_key AS author_key, p.group_id AS group_id FROM posts.newest p ' +
  `WHERE NOT has(p.tags, 'ad') AND NOT has(p.tags, 'product') ORDER BY p.newest_first LIMIT ${limit}`;

/**
 * Read posts for a specific user's followers group.
 * @param username - the user's username
 * @param optsOrProvider - optional limit opts, or a provider string (v2 compat, ignored in v3)
 */
export async function readUserPosts(username: string, optsOrProvider?: { limit?: number } | string): Promise<PostRecord[]> {
  const opts = typeof optsOrProvider === 'string' ? undefined : optsOrProvider;
  // Same server-side ad/product exclusion as readMyPosts — the profile grid
  // (visitor path) must not render the creator's ads (or products) as content
  // tiles. The query engine (D73) excludes them before the LIMIT.
  const limit = opts?.limit ?? 50;
  const sql =
    'SELECT p.doc_id AS doc_id, p.author_key AS author_key, p.posted_by AS posted_by, p.body AS body, p.tags AS tags, ' +
    'p.created_at AS created_at, p.ref_value AS ref_value, p.ad_mode AS ad_mode, p.ad_target AS ad_target ' +
    "FROM posts p WHERE not has(p.tags, 'ad') AND not has(p.tags, 'product') " +
    'ORDER BY toUnixTimestamp64Milli(p.created_at) DESC ' +
    `LIMIT ${limit}`;
  try {
    const w = getV3Client();
    const groups = [followersGroupId(username)];
    const result = await indexed('newest',
      () => w.query(newestPostsSql(limit), { groups, prepare: { documents: true, media: true, ads: true } }),
      () => w.query(sql, { groups, prepare: { media: true, ads: true } }));
    return dropAdPosts(result.rows.map((r) => fromV3DocToPost(r as unknown as V3Document)));
  } catch (e) {
    console.error('[social-feed] readUserPosts — query failed, falling back to group read:', e);
    const posts = await readPosts([followersGroupId(username)], opts);
    return dropAdPosts(posts);
  }
}

/**
 * Read a user's PUBLIC profile for a non-owner viewer (anon or a signed-in
 * non-follower) — the posts + the face (avatar / banner), render-ready.
 *
 * Why a dedicated read (the root of "anon can't see their posts or prof pic"):
 * the profile's old viewer path read the author's posts from their FOLLOWERS
 * group and resolved the face media via `listMedia`. Both are wrong for a
 * non-owner:
 *   - The followers group's `anyone` grant is `profile`-only (D41 + D58 point
 *     7 — "the face is public, the content stays member-gated"). A non-member
 *     (anon, or a signed-in non-follower) can read the `profile` service there
 *     but NOT `posts` — anon gets `[]`, a non-follower gets a 403. Public posts
 *     are instead attached to the DISCOVER group (anon-readable), which the
 *     old path never read.
 *   - `listMedia` is owner-scoped (`author_key = the viewer`), so a non-owner
 *     resolves 0 of the author's media — the avatar/banner never render for
 *     anyone but the owner.
 *
 * The D73 query engine is the fix (the same mechanism the feed uses for
 * app-specific reads): the app writes a SELECT over `posts` filtered to the
 * author, scoped to `[followers, discover]`, and the engine's prepare pass
 * mints the rows (media + HLS + ads + the author's face) in one round-trip.
 * It is anon-capable (a missing token reads as the node's `anon` — the public
 * board), author-scoped (the presign is bound to the author, not the viewer),
 * and I3-clean (the boundary CTEs + block/sharing/hidden anti-joins apply, so
 * a moderated / blocked / hidden post does not leak). A public post attached
 * to both discover + followers returns once (deduped by the author filter over
 * the readable groups); a follower additionally sees the author's
 * followers-only posts via the followers group.
 *
 * Returns the posts (media resolved inline) + the author's avatar / banner as
 * presigned URLs (the face-prepare). The face degrades to the fallback initials
 * when the author has no avatar (the screen renders `avatar_ref`'s fallback).
 */
export async function readUserPublicProfile(
  username: string,
  provider?: string,
  limit = 50,
  surface?: string,
): Promise<{ posts: PostRecord[]; avatarUrl?: string; bannerUrl?: string }> {
  const w = getV3Client();
  const groups = [followersGroupId(username, provider), getDiscoverGroupId()];
  // Escape the username for the SQL literal (usernames are [a-z0-9-_] but be
  // defensive — a quote would break out of the literal).
  const escaped = username.replace(/'/g, "''");
  // The posts, author-filtered, scoped to [followers, discover]. The prepare
  // pass mints the rows (media + HLS + ads) — the feed's render-ready shape.
  const postsSql =
    'SELECT p.doc_id AS doc_id, p.author_key AS author_key, p.posted_by AS posted_by, p.body AS body, p.tags AS tags, ' +
    'p.created_at AS created_at, p.ref_value AS ref_value, p.ad_mode AS ad_mode, p.ad_target AS ad_target ' +
    `FROM posts p WHERE p.author_key = '${escaped}' ` +
    "AND NOT has(p.tags, 'ad') AND NOT has(p.tags, 'product') " +
    'ORDER BY toUnixTimestamp64Milli(p.created_at) DESC ' +
    `LIMIT ${limit}`;
  // The face (avatar + banner) — two queries over the `profile` row, each with
  // a face prepare (the face-prepare resolves ONE media field per query). The
  // profile row is anon-readable (the followers group's `anyone` grant reads
  // `profile`), and the presign is author-scoped (bound to the author, not the
  // viewer) — so the face renders for any viewer, not just the owner.
  const faceSql = `SELECT author_key AS author_key, body AS body FROM profile WHERE author_key = '${escaped}' LIMIT 1`;

  const [postsRes, avatarRes, bannerRes] = await Promise.all([
    // The D86 surface label + content service: when present, the node logs a
    // delivery impression per returned post (the query path's delivery capture)
    // — the profile surface's delivery, which gates the card's dwell signals.
    w.query(postsSql, { groups, prepare: { media: true, ads: true }, ...(surface ? { surface, contentService: 'posts' } : {}) }),
    w.query(faceSql, { groups, prepare: { face: { bodyField: 'body', mediaField: 'avatar_ref', urlField: 'avatar_url' } } }).catch(() => {
      console.warn('[profile] optional avatar read failed; retaining posts');
      return { rows: [] };
    }),
    w.query(faceSql, { groups, prepare: { face: { bodyField: 'body', mediaField: 'banner_ref', urlField: 'banner_url' } } }).catch(() => {
      console.warn('[profile] optional banner read failed; retaining posts');
      return { rows: [] };
    }),
  ]);

  const posts = postsRes.rows.map((r) => fromV3DocToPost(r as unknown as import('./v3').V3Document));
  // A public post is attached to BOTH the followers group and the discover
  // group. The query's boundary CTE returns one row per (doc, group), so a
  // follower (who can read both groups) gets each public post twice. Dedupe by
  // doc_id — anon only reads discover (one group) so never dupes, but a
  // follower / the owner's followers do.
  const seenPostIds = new Set<string>();
  const uniquePosts = posts.filter((post) => {
    if (!post._id || seenPostIds.has(post._id)) return false;
    seenPostIds.add(post._id);
    return true;
  });
  // Ad docs (tagged `ad`) are ad inventory, not content — the same drop the
  // feed + the owner's profile reads apply. Without it, a visitor's profile
  // grid renders the creator's ads as content tiles. Product docs (tagged
  // `product`, D89) are inventory too — the storefront is their public face.
  const contentPosts = uniquePosts.filter((p) => !p.tags?.includes('ad') && !p.tags?.includes('product'));
  const avatarUrl = (avatarRes.rows[0] as { avatar_url?: string } | undefined)?.avatar_url;
  const bannerUrl = (bannerRes.rows[0] as { banner_url?: string } | undefined)?.banner_url;

  return { posts: contentPosts, avatarUrl, bannerUrl };
}

/**
 * Read a single post by ID.
 */
export async function readPostById(docId: string, surface?: string): Promise<PostRecord | null> {
  const w = getV3Client();
  try {
    // The D86 surface label: when present, the node logs a delivery impression
    // for this doc (the read path's delivery capture — the watch/short/permalink
    // "view"). The on-surface "N views" is the reach over these deliveries.
    const doc = await w.readById(docId, 'posts', surface ? { surface } : undefined);
    return (await resolvePostAuthors([fromV3DocToPost(doc)]))[0];
  } catch {
    return null;
  }
}

/**
 * Update a post by ID.
 *
 * `adPreference` (the v3 ad preference, ads-dissemination.md): when set, the
 * post's `ad_preference` column is updated (`pinned` + the ad's doc_id, or
 * `none`). This is what lets the edit flow swap / clear the pinned ad. Absent
 * → the existing ad preference is preserved (the node's update default).
 */
export async function updatePost(
  docId: string,
  updates: Partial<Omit<PostRecord, 'location'>> & { location?: PostRecord['location'] | null },
  adPreference?: { mode: 'none' | 'pinned'; target?: string },
  authorAs?: string,
): Promise<PostRecord> {
  const w = getV3Client();

  // Same reserved-tag guard as createPost — an edit can't smuggle an ad tag
  // onto a post (the ad catalog is the only writer of ad / node_ad / ad_album).
  const reserved = reservedTagViolation(updates.tags);
  if (reserved.length) {
    throw new Error(
      `Not so fast — #${reserved.join(', #')} is a web10 ads-only tag. ` +
      'Ads are made in Monetization, not tagged on a post.',
    );
  }

  const body: Record<string, unknown> = {};
  if (updates.title !== undefined) body.title = updates.title;
  if (updates.text !== undefined) body.text = updates.text;
  if (updates.text !== undefined) body.mention_usernames = mentionedUsernames(updates.text);
  // The hashtag index re-derives with the body (D110): an edit that drops the
  // `#` drops the tag; one that adds it gains the tag. Absent → preserved.
  if (updates.text !== undefined) body.hashtags = hashtagTexts(updates.text);
  if (updates.media_refs !== undefined) {
    body.media_refs = updates.short_media_ref ? [...updates.media_refs, mediaRefId(updates.short_media_ref)] : updates.media_refs;
    body.short_media_ref = updates.short_media_ref ? mediaRefId(updates.short_media_ref) : null;
    body.short_media_original = !!updates.short_media_ref && updates.short_media_original === true;
  }
  if (updates.visibility !== undefined) body.visibility = updates.visibility;
  if (updates.tags !== undefined) body.tags = updates.tags;
  if (updates.content_kind !== undefined) body.content_kind = updates.content_kind;
  if (updates.location !== undefined) body.location = updates.location;
  if (updates.mentions !== undefined) body.mentions = updates.mentions;

  const doc = await w.update(docId, body, authorAs || adPreference ? { ...(adPreference ? { ad_preference: adPreference } : {}), ...(authorAs ? { author_as: authorAs } : {}) } : undefined);
  return fromV3DocToPost(doc);
}

/**
 * Delete a post by ID (tombstone).
 */
export async function deletePost(docId: string, authorAs?: string): Promise<void> {
  const w = getV3Client();
  if (authorAs) await w.delete(docId, { author_as: authorAs });
  else await w.delete(docId);
}

/**
 * Move a post between visibility levels by updating groups.
 * In v3, this means updating the post body visibility field.
 * The group membership is managed by the API's hooks.
 */
export async function movePostVisibility(post: PostRecord): Promise<PostRecord> {
  if (post.author_key?.includes('/groups/')) throw new Error('Group post access is controlled by its destination groups.');
  if (!post._id) throw new Error('post has no ID');
  const newVisibility: Visibility = post.visibility === 'public' ? 'private' : 'public';
  return updatePost(post._id, { visibility: newVisibility });
}

// ── Media data layer (v3) ────────────────────────────────────────────────────

let mediaUploadSequence = 0;

/**
 * Upload a media file through the v3 media pipeline.
 * 1. Request presigned POST form (via the v3 API)
 * 2. Upload the file to object storage (MinIO) via the presigned form
 * 3. Confirm the upload — the media document's body carries the object_key
 *    (never a URL — the node presigns fresh read URLs on demand)
 */
export async function uploadMedia(request: MediaUploadRequest): Promise<MediaRecord> {
  return uploadMediaFile(request, false);
}

async function uploadMediaFile(request: MediaUploadRequest, thumbnail: boolean): Promise<MediaRecord> {
  const { signal } = request;
  ensureDraftActive(signal);
  const w = getV3Client();
  const owner = w.readToken();
  const attempt = ++mediaUploadSequence;
  console.log('[social-media] upload started', { attempt, bytes: request.file.size, hasThumbnail: !!request.thumbnailFile });

  // Upload thumbnail/poster first if provided
  let thumbnailObjectKey: string | null = null;
  if (request.thumbnailFile) {
    const thumbRecord = await uploadMediaFile({ file: request.thumbnailFile, service: request.service, signal }, true);
    thumbnailObjectKey = thumbRecord.object_key || null;
  }

  // 1. Presigned POST form
  ensureDraftActive(signal);
  console.log('[social-media] requesting upload form', { attempt });
  const presigned = await w.requestMediaUploadUrl({
    filename: request.file.name,
    mimeType: request.file.type || 'application/octet-stream',
    sizeBytes: request.file.size,
  });
  console.log('[social-media] upload form received', { attempt });
  ensureDraftActive(signal);

  // 2. Upload the file to object storage
  const formData = new FormData();
  for (const [key, value] of Object.entries(presigned.fields || {})) {
    formData.append(key, value);
  }
  formData.append('file', request.file, request.file.name);
  const started = performance.now();
  let progress = 0;
  const report = request.onProgress;
  console.log('[social-media] storage transfer started', { attempt, progressEnabled: !!report });
  try {
    const status = await postStorageForm(presigned.upload_url, formData, report && (fraction => {
      progress = fraction;
      report(fraction);
    }), thumbnail, signal);
    console.log('[social-media] storage transfer accepted', { attempt, status, elapsedMs: Math.round(performance.now() - started) });
  } catch (error) {
    const failure = error instanceof StorageUploadError ? error : undefined;
    console.warn('[social-media] storage transfer failed', {
      attempt, kind: failure?.kind ?? 'unknown', status: failure?.storageStatus,
      progressPercent: report ? Math.round(progress * 100) : undefined,
      elapsedMs: Math.round(performance.now() - started),
    });
    throw error;
  }

  // 3. Confirm — store the reference, not a URL
  const isVideo = request.file.type.startsWith('video/');
  const metadata: Record<string, unknown> = {
    object_key: presigned.object_key,
    filename: request.file.name,
    mime_type: request.file.type || 'application/octet-stream',
    size_bytes: request.file.size,
    width: request.width ?? null,
    height: request.height ?? null,
    duration_seconds: request.durationSeconds ?? null,
    thumbnail_object_key: thumbnailObjectKey,
    alt_text: request.altText ?? null,
    service: request.service || 'media',
  };
  // D44: the transcode worker reads the raw file from this leaf (the doc is
  // the status surface — transcoding_settings goes processing → done|failed).
  if (isVideo) {
    metadata.video = { type: 'minio', value: presigned.object_key };
  }
  console.log('[social-media] confirming uploaded media', { attempt });
  ensureDraftActive(signal);
  const doc = await confirmOrReadMedia(w, metadata, owner, attempt, signal);
  ensureDraftActive(signal);
  console.log('[social-media] media confirmed', { attempt });

  // Queue the HLS transcode (best-effort — a transcode failure must never
  // fail the upload; the direct read_url stays the playback fallback).
  if (isVideo) {
    await queueTranscode(doc.doc_id, signal);
  }

  ensureDraftActive(signal);
  return fromV3DocToMedia(doc);
}

async function confirmOrReadMedia(
  w: ReturnType<typeof getV3Client>, metadata: Record<string, unknown>, owner: ReturnType<ReturnType<typeof getV3Client>['readToken']>, attempt: number,
  signal?: AbortSignal,
): Promise<V3Document> {
  try {
    return await w.confirmMediaUpload(metadata);
  } catch (error) {
    ensureDraftActive(signal);
    const status = error && typeof error === 'object' && 'status' in error ? error.status : undefined;
    // Read back the exact new object once; never replay a write on an
    // ambiguous response. A definitely denied write keeps its normal recovery.
    if (!owner || (typeof status === 'number' && status >= 400 && status < 500 && status !== 408)) throw error;
    const stillOwner = () => {
      const current = w.readToken();
      return current?.provider === owner.provider && current?.username === owner.username;
    };
    if (!stillOwner()) throw error;
    console.log('[social-media] recovering unreadable media confirmation', { attempt });
    const recent = await w.listMedia({ limit: 50 }).catch(() => []);
    const matches = recent.filter(doc => doc.doc_id && doc.author_key === owner.username
      && Object.entries(metadata).every(([key, value]) => key === 'video' || doc.body[key] === value));
    if (!stillOwner() || matches.length !== 1) throw error;
    console.log('[social-media] recovered confirmed media by exact object and metadata', { attempt });
    return matches[0];
  }
}

/**
 * Queue a video document for HLS transcoding (D44). Best-effort: logs and
 * swallows every failure — the post still plays through the direct read_url
 * when the transcode never lands.
 */
export async function queueTranscode(docId: string, lifetime?: AbortSignal): Promise<void> {
  const web10 = (window as unknown as { web10?: { readTokenCookie?: () => string | null } }).web10;
  const token = web10?.readTokenCookie?.();
  if (!token) {
    console.log('[social-media] queueTranscode — no token cookie, skipping (doc_id:', docId, ')');
    return;
  }
  try {
    console.log('[social-media] requesting best-effort transcode');
    const transcodeUrl = `${API_ORIGIN}/v3/media/transcode`;
    const res = await withAbortDeadline(15_000, signal => fetch(transcodeUrl, gateFetchInit(transcodeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, doc_id: docId }),
      signal,
    })), lifetime);
    console.log('[social-media] queueTranscode — response status:', res.status, 'doc_id:', docId);
    if (!res.ok) {
      console.warn('[social-media] queueTranscode — non-ok (non-fatal):', res.status);
    }
  } catch (e) {
    console.warn('[social-media] transcode request failed (non-fatal)', {
      outcome: lifetime?.aborted ? 'draft-closed' : e instanceof Error && e.name === 'AbortError' ? 'deadline' : 'unreachable',
    });
  }
}

/**
 * Read media records for the current user.
 */
export async function readMedia(opts?: { limit?: number; offset?: number }): Promise<MediaRecord[]> {
  const w = getV3Client();
  const docs = await w.listMedia(opts);
  return docs.map(fromV3DocToMedia);
}

/**
 * Read a single media record by ID.
 */
export async function readMediaRecord(docId: string): Promise<MediaRecord | null> {
  const w = getV3Client();
  try {
    const doc = await w.readById(docId, 'media');
    return fromV3DocToMedia(doc);
  } catch {
    return null;
  }
}

/**
 * Delete a media record by ID.
 */
export async function deleteMedia(docId: string): Promise<void> {
  const w = getV3Client();
  await w.deleteMedia(docId);
}

/**
 * Resolve media_refs to full media records.
 *
 * Refs arrive in two shapes:
 * - resolved objects — the API read path (resolve_media_urls) rewrites a
 *   post's media_refs to {doc_id, object_key, mime_type, filename,
 *   size_bytes, read_url} with a fresh presigned read_url. These map
 *   straight to MediaRecord (this is the ONLY cross-user media path —
 *   listMedia is owner-scoped).
 * - bare doc_id strings — avatar_ref/banner_ref and write-path reads.
 *   Resolved against the user's own media documents (doc_ids filter),
 *   then presigned fresh.
 */
export async function resolveMediaRefs(
  refs: (string | ResolvedMediaRef)[],
  _owner?: { username: string; provider: string },
  _service?: 'media' | 'public_media',
): Promise<MediaRecord[]> {
  if (!refs.length) return [];
  const w = getV3Client();

  const direct = refs
    .filter((r): r is ResolvedMediaRef => typeof r !== 'string')
    .map(fromResolvedMediaRef);

  const docIds = refs.filter((r): r is string => typeof r === 'string');
  let fromDocs: MediaRecord[] = [];
  if (docIds.length) {
    console.log('[social-media] resolveMediaRefs — resolving', docIds.length, 'doc_id ref(s):', JSON.stringify(docIds));
    const media = await w.listMedia({ limit: docIds.length, doc_ids: docIds });
    const refSet = new Set(docIds);
    fromDocs = media
      .filter((m) => m.doc_id && refSet.has(m.doc_id))
      .map(fromV3DocToMedia);
    // Fresh presigned URLs for the records that carry an object_key
    fromDocs = await refreshMediaUrls(fromDocs);
  }
  console.log('[social-media] resolveMediaRefs — resolved', direct.length, 'direct +', fromDocs.length, 'from docs');
  return [...direct, ...fromDocs];
}

/**
 * Refresh a single media record's URLs. A record that carries an
 * object_key gets a fresh presigned read URL (the document never stores
 * a live URL — stored URLs go stale); records without one (legacy) are
 * returned unchanged.
 */
export async function refreshMediaUrl(
  record: MediaRecord,
  _owner?: { username: string; provider: string },
  _service?: 'media' | 'public_media',
): Promise<MediaRecord> {
  if (!record.object_key) return record;
  const w = getV3Client();
  try {
    const { read_url } = await w.getMediaReadUrl(record.object_key);
    const refreshed: MediaRecord = { ...record, url: read_url };
    if (record.thumbnail_object_key) {
      const { read_url: thumbUrl } = await w.getMediaReadUrl(record.thumbnail_object_key);
      refreshed.thumbnail_url = thumbUrl;
    }
    return refreshed;
  } catch (e) {
    console.error('[social-media] refreshMediaUrl — presign failed for', record.object_key, e);
    return record;
  }
}

/**
 * Refresh media URLs for a batch of records.
 */
export async function refreshMediaUrls(
  records: MediaRecord[],
  _owner?: { username: string; provider: string },
  _service?: 'media' | 'public_media',
): Promise<MediaRecord[]> {
  if (!records.length) return records;
  return Promise.all(records.map((r) => refreshMediaUrl(r)));
}

// ── Backward compat aliases ──────────────────────────────────────────────────

/** @deprecated use readPostById */
export const readPost = readPostById;

/** @deprecated use readUserPosts */
export const readUserPublicPosts = readUserPosts;
