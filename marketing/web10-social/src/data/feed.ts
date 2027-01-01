import { getV3Client } from './v3';
import type { PowerMeanSort } from './v3';
import { getDiscoverGroupId, getMyGroups, getFeedGroups, followersGroupId } from './groups';
import { getActingAuthor, actingPostGroups } from './actingIdentity';
import { fromV3DocToPost, fromV3DocToProfile, fromV3FeedPost, extractUsername, mediaRefId, dropAdPosts, type PostRecord, type ResolvedMediaRef } from './types';
import { isPostShortMedia, shortMediaRefs } from '@/lib/shortCrop';
import { resolveMediaRefs, resolvePostAuthors } from './posts';
import { boardSql, indexed, readOwnMarks, readPostTotals, sqlList, wordsSql } from './indexed';
import type { MediaRecord } from './types';
import { knobStateToSort } from '@/lib/powerMean';
import { musicTrackFromPost, type ListeningTag, type MusicTrack } from './musicTrack';
import { peopleFaceSql, facePrepare } from '@web10/discover/face';
export type { MusicTrack } from './musicTrack';

// ── Feed / Discover data layer (v3) ──────────────────────────────────────────
// v3 feed: read from groups, not inbox. Discover: read from discover group.

// ── Discover feed ────────────────────────────────────────────────────────────

/**
 * Read the discovery feed from the discover group.
 *
 * `sort` (the D36 power-mean config, server-side): when present, the node
 * scores every readable post and returns pre-sorted results — a knob twist
 * is a re-read, not a client-side shuffle of the same 50.
 *
 * `tags` (the generic server-side tag filter, `has(tags, …)`): when present,
 * the node returns only docs carrying every given tag. A platform primitive —
 * the Shorts feed passes `["short"]` so the read pulls only shorts (shorts.md
 * v1.5). The render-time 9:16 gate stays the backstop that drops fakes.
 */
export async function readDiscoverFeed(
  sort: PowerMeanSort | null = null,
  limit = 50,
  tags?: string[],
  offset = 0,
  surface?: string,
): Promise<PostRecord[]> {
  const w = getV3Client();
  try {
    // A ranked board scores totals in the query engine. Newest-first and tagged
    // boards need nothing from here: the node already reads those by index.
    const ranked = async () => {
      const { rows } = await w.query(buildIndexedPosts({ sort: { recency: 0, likes: 0, comments: 0, half_life_ms: 0, character: -1, ...sort }, limit, offset, tags }), {
        groups: [getDiscoverGroupId()], prepare: { documents: true, media: true, ads: true },
        ...(surface ? { surface, contentService: 'posts' } : {}),
      });
      return rows as unknown as import('./v3').V3Document[];
    };
    const read = () => w.read('posts', {
      groups: [getDiscoverGroupId()],
      limit,
      offset,
      ...(sort ? { sort } : {}),
      ...(tags ? { tags } : {}),
      // The D86 surface label: when present, the node logs a delivery
      // impression per returned post (the read path's delivery capture — the
      // discover/shorts "view"). The on-surface "N views" is the reach over
      // these deliveries.
      ...(surface ? { surface } : {}),
    });
    // Every knob position is already sorted. A tag is not, so it is scored on the spot.
    const sorted = async () => {
      const { rows } = await w.query(
        boardSql(sort!, limit, offset),
        { groups: [getDiscoverGroupId()], prepare: { documents: true, media: true, ads: true }, ...(surface ? { surface, contentService: 'posts' } : {}) },
      );
      return rows as unknown as import('./v3').V3Document[];
    };
    const scored = () => indexed('board', ranked, read);
    const docs = !sort ? await read() : tags?.length ? await scored() : await indexed('hot', sorted, scored);
    const posts = docs.map(fromV3DocToPost);
    // Without a server sort, keep the chronological default (newest first).
    // With a server sort the node already returned pre-sorted results —
    // re-sorting client-side would clobber the ranking.
    if (!sort) {
      posts.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    }
    // Ad docs are attached to posts via the join, not standalone feed posts.
    return resolvePostAuthors(dropAdPosts(posts));
  } catch {
    return [];
  }
}

/**
 * Posts on the whole board with these words, or none on a node without the word index. Up to
 * `limit` videos, shorts and other posts each, so one read serves every section of a search.
 */
export async function searchDiscoverPosts(query: string, limit: number): Promise<PostRecord[]> {
  const sql = wordsSql(query, limit);
  if (!sql) return [];
  try {
    const { rows } = await indexed('words', () => getV3Client().query(sql, {
      groups: [getDiscoverGroupId()], prepare: { documents: true, media: true },
    }), async () => ({ rows: [], count: 0 }));
    return resolvePostAuthors(dropAdPosts((rows as unknown as import('./v3').V3Document[]).map(fromV3DocToPost)));
  } catch (e) {
    console.log('[discover] word search failed:', e);
    return [];
  }
}

/** Optional batched personal identities; callers distinguish pending from absent. */
export async function resolveDiscoverProfiles(posts: PostRecord[]): Promise<PostRecord[]> {
  const keys = [...new Set(posts.filter((post) => !post.author_key?.includes('/groups/'))
    .map((post) => post.author_key || post.author_username || '').filter(Boolean))];
  if (!keys.length) return posts;
  const groups = [...new Set(keys.map((key) => {
    const parts = key.split('/users/');
    return followersGroupId(parts.length === 2 ? parts[1] : key, parts.length === 2 ? parts[0] : undefined);
  }))];
  console.log('[discover] profile batch started', { authors: keys.length });
  try {
    const { rows } = await getV3Client().query(peopleFaceSql(keys), {
      groups, prepare: { face: facePrepare('avatar_ref', 'avatar_url') },
    });
    const profiles = new Map(rows.map((row) => [String(row.author_key), row]));
    console.log('[discover] profile batch completed', { readable: profiles.size });
    return posts.map((post) => {
      if (post.author_key?.includes('/groups/')) return post;
      const row = profiles.get(post.author_key || post.author_username || '');
      if (!row) return post;
      return { ...post, profile: fromV3DocToProfile(row as unknown as import('./v3').V3Document),
        avatar_url: typeof row.avatar_url === 'string' ? row.avatar_url : undefined };
    });
  } catch {
    console.warn('[discover] profile batch unavailable; retaining author fallbacks');
    return posts;
  }
}

// ── Shorts feed (shorts.md) ──────────────────────────────────────────────────

/** A short: a discover post whose single media is a real 9:16 video. */
export interface ShortPost {
  post: PostRecord;
  /** The one resolved media record (the vertical video). */
  media: MediaRecord;
}

/**
 * Read the Shorts feed: the discover board filtered to genuine shorts.
 *
 * A short is a post with exactly one media that is a **real 9:16 video** —
 * `mime_type` starts with `video/` AND `width < height`. This is the
 * render-time gate (shorts.md): the `short` tag is client-asserted and can be
 * faked by a direct API caller, so the feed re-derives 9:16 from the resolved
 * media rather than trusting the tag. A post tagged `short` whose media is an
 * image, or a lying ratio, simply does not render as a short.
 *
 * The read is two-layered (shorts.md, defense in depth):
 *   1. **Server-side** — `readDiscoverFeed(…, ["short"])` sends the generic
 *      tag filter (`has(tags, 'short')`), so the node pulls only tagged shorts
 *      instead of the whole board (the v1.5 follow-up — cheap + indexable).
 *   2. **Render-time** — the 9:16 re-derive below (the backstop that drops
 *      fakes: a doc tagged `short` whose media isn't a real vertical video).
 */
export interface ShortsPage {
  shorts: ShortPost[];
  /** True when the board returned a full page of tagged shorts — there may be
   *  another page. A short page is the last one. (The 9:16 gate can drop some
   *  of a full page, so hasMore keys off the BOARD page size, not the filtered
   *  count — otherwise a page of fakes would stop paging early.) */
  hasMore: boolean;
}

/**
 * One PAGE of the Shorts feed (the paged read — the wall's infinite scroll).
 * Returns the genuine 9:16 shorts for the page + `hasMore` (the board page
 * size, before the 9:16 gate). See {@link readShortsFeed} for the two-layer
 * filter; this is the same read, paged.
 */
export async function readShortsPage(limit = 50, offset = 0, found?: PostRecord[]): Promise<ShortsPage> {
  // surface: 'shorts' — the D86 delivery capture for the shorts wall (the
  // on-surface "N views" is the reach over these deliveries).
  const posts = found?.filter((p) => p.tags?.includes('short')) ?? await readDiscoverFeed(null, limit, ['short'], offset, 'shorts');
  // The board page size (before the render-time gate) — the paging signal.
  const hasMore = posts.length >= limit;
  const withMedia = posts.filter((p) => shortMediaRefs(p).length === 1);
  if (!withMedia.length) return { shorts: [], hasMore };

  const token = getV3Client().readToken();
  const byAuthor = new Map<string, { posts: PostRecord[]; refs: (string | ResolvedMediaRef)[] }>();
  for (const p of withMedia) {
    const key = `${p.author_username}@${p.author_provider}`;
    const entry = byAuthor.get(key);
    if (entry) {
      entry.posts.push(p);
      entry.refs.push(...shortMediaRefs(p));
    } else {
      byAuthor.set(key, { posts: [p], refs: [...shortMediaRefs(p)] });
    }
  }

  const mediaByPost: Record<string, MediaRecord[]> = {};
  for (const [key, entry] of byAuthor) {
    const [username, provider] = key.split('@');
    const isOwn = token && username === token.username && provider === token.provider;
    const seen = new Set<string>();
    const uniqueRefs = entry.refs.filter((r) => {
      const id = mediaRefId(r);
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    if (!uniqueRefs.length) continue;
    try {
      const media = await resolveMediaRefs(uniqueRefs, { username, provider }, isOwn ? 'media' : 'public_media');
      for (const p of entry.posts) {
        const refIds = new Set(shortMediaRefs(p).map(mediaRefId));
        mediaByPost[p._id || ''] = media.filter((m) => m._id && refIds.has(m._id));
      }
    } catch {
      // Media resolution failed for this author — degrade (no shorts from them).
    }
  }

  const shorts: ShortPost[] = [];
  for (const p of withMedia) {
    // The render-time gate: a real portrait video (shorts.md).
    const media = mediaByPost[p._id || ''] || [];
    if (media.length === 1 && isPostShortMedia(p, media[0])) {
      shorts.push({ post: p, media: media[0] });
    }
  }
  // Group faces were resolved by readDiscoverFeed. Personal profile names
  // are separate documents, not fields on posts: read them once per page.
  const keys = [...new Set(shorts.filter((s) => !s.post.author_key?.includes('/groups/') && s.post.author_username)
    .map((s) => s.post.author_key || s.post.author_username!))];
  if (!keys.length) return { shorts, hasMore };
  const groups = [...new Set(keys.map((key) => {
    const parts = key.split('/users/');
    return followersGroupId(parts.length === 2 ? parts[1] : key, parts.length === 2 ? parts[0] : undefined);
  }))];
  console.log('[shorts] profile read started', { authors: keys.length });
  try {
    const { rows } = await getV3Client().query(peopleFaceSql(keys), {
      groups, prepare: { face: facePrepare('avatar_ref', 'avatar_url') },
    });
    const profiles = new Map(rows.map((row) => [String(row.author_key), row]));
    console.log('[shorts] profile read completed', { readable: profiles.size });
    return { hasMore, shorts: shorts.map((short) => {
      if (short.post.author_key?.includes('/groups/')) return short;
      const row = profiles.get(short.post.author_key || short.post.author_username || '');
      if (!row) return short;
      const body = row.body as Record<string, unknown> | undefined;
      return { ...short, post: { ...short.post,
        profile: { ...short.post.profile, display_name: typeof body?.display_name === 'string' ? body.display_name : short.post.profile?.display_name },
        avatar_url: typeof row.avatar_url === 'string' ? row.avatar_url : short.post.avatar_url,
      } };
    }) };
  } catch (error) {
    console.warn('[shorts] profile read unavailable; keeping author fallbacks', error);
    return { shorts, hasMore };
  }
}

/**
 * The Shorts feed (the one-shot read — the lens + the search). Returns the
 * genuine 9:16 shorts for the first page. The paged variant (the wall's
 * infinite scroll) is {@link readShortsPage}, which also returns `hasMore`.
 */
export async function readShortsFeed(limit = 50, offset = 0, found?: PostRecord[]): Promise<ShortPost[]> {
  const { shorts } = await readShortsPage(limit, offset, found);
  return shorts;
}

// ── Music feed (music.md) ────────────────────────────────────────────────────

/** A music track: a discover post whose single media is a real audio file. */

export interface MusicPage {
  tracks: MusicTrack[];
  hasMore: boolean;
  nextOffset?: number;
}

/**
 * One PAGE of the Music feed (the paged read — the wall's infinite scroll).
 * Returns the genuine music tracks for the page + `hasMore`.
 *
 * A music track is a post tagged `music` whose single playable media is either:
 *   - a **real audio file** (`mime_type` starts with `audio/`), or
 *   - a **video file** (`mime_type` starts with `video/`) that the author
 *     explicitly marked as music (the "mark as music" toggle — a video CAN be
 *     music, e.g. a music video).
 * Supporting images are allowed; all attachments must resolve.
 *
 * The two-layer model (music.md):
 *   1. **Server-side** — `readDiscoverFeed(…, ["music"])` sends the generic
 *      tag filter (`has(tags, 'music')`), so the node pulls only tagged tracks.
 *   2. **Render-time** — the audio/* or video/* re-derive below (the backstop
 *      that drops fakes: a doc tagged `music` whose media is neither a real
 *      audio nor a video file).
 */
export async function readMusicPage(limit = 50, offset = 0, tag: ListeningTag = 'music'): Promise<MusicPage> {
  const docs = await getV3Client().read('posts', {
    groups: [getDiscoverGroupId()], limit, offset, tags: [tag], ...(tag === 'music' ? { surface: 'music' } : tag === 'shiur' ? { surface: 'shiurim' } : {}),
  });
  const hasMore = docs.length >= limit;
  const nextOffset = offset + docs.length;
  const resolvedAuthors = await resolvePostAuthors(dropAdPosts(docs.map(fromV3DocToPost)));
  const posts = await resolveDiscoverProfiles(resolvedAuthors);
  posts.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  const withMedia = posts.filter((p) => p.media_refs?.length);
  if (!withMedia.length) return { tracks: [], hasMore, nextOffset };

  const token = getV3Client().readToken();
  const byAuthor = new Map<string, { posts: PostRecord[]; refs: (string | ResolvedMediaRef)[] }>();
  for (const p of withMedia) {
    const key = `${p.author_username}@${p.author_provider}`;
    const entry = byAuthor.get(key);
    if (entry) {
      entry.posts.push(p);
      entry.refs.push(...(p.media_refs || []));
    } else {
      byAuthor.set(key, { posts: [p], refs: [...(p.media_refs || [])] });
    }
  }

  const mediaByPost: Record<string, MediaRecord[]> = {};
  for (const [key, entry] of byAuthor) {
    const [username, provider] = key.split('@');
    const isOwn = token && username === token.username && provider === token.provider;
    const seen = new Set<string>();
    const uniqueRefs = entry.refs.filter((r) => {
      const id = mediaRefId(r);
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    if (!uniqueRefs.length) continue;
    try {
      const media = await resolveMediaRefs(uniqueRefs, { username, provider }, isOwn ? 'media' : 'public_media');
      for (const p of entry.posts) {
        const refIds = new Set((p.media_refs || []).map(mediaRefId));
        mediaByPost[p._id || ''] = media.filter((m) => m._id && refIds.has(m._id));
      }
    } catch (error) {
      console.error('[music-feed] media resolution failed', error);
      throw error;
    }
  }

  const tracks: MusicTrack[] = [];
  for (const p of withMedia) {
    const track = musicTrackFromPost(p, mediaByPost[p._id || ''] || [], tag);
    if (track) tracks.push(track);
  }
  console.log('[music-feed] attachment gate', { candidates: withMedia.length, tracks: tracks.length });
  return { tracks, hasMore, nextOffset };
}

/**
 * The Music feed (the one-shot read — the search). Returns the
 * genuine audio tracks for the first page.
 */
export async function readMusicFeed(limit = 50, offset = 0): Promise<MusicTrack[]> {
  const { tracks } = await readMusicPage(limit, offset);
  return tracks;
}

// ── Suggested users ──────────────────────────────────────────────────────────

export interface SuggestedUser {
  username: string;
  provider: string;
  display_name?: string;
  bio?: string;
  avatar_ref?: string;
  followers_count?: number;
  posts_count?: number;
}

/**
 * Fetch suggested accounts — users in discover group who aren't followed yet.
 */
export async function fetchSuggestedUsers(limit = 20): Promise<SuggestedUser[]> {
  const w = getV3Client();
  // Suggested users are authors of posts on THIS node's discover group, so they
  // share the current user's provider (the node identity, e.g. api.web10.app).
  // The profile route uses this to derive the followers group_id for follow —
  // a wrong provider here 404s the follow (the group is looked up by
  // {provider}/groups/users/{username}/followers).
  const provider = w.readToken()?.provider || '';
  try {
    const groups = await getMyGroups();
    const followedUsernames = new Set(
      groups
        .filter((g) => g.group_id.endsWith('/followers'))
        .map((g) => g.group_id.split('/').slice(-2, -1)[0]),
    );

    // Read posts from discover, collect unique authors
    const docs = await w.read('posts', {
      groups: [getDiscoverGroupId()],
      limit: limit * 3, // Oversample to find unique authors
    });

    const authorMap = new Map<string, { postIds: Set<string>; profile?: ReturnType<typeof fromV3DocToProfile> }>();
    for (const doc of docs) {
      const username = doc.author_key.split('/').pop() || '';
      if (followedUsernames.has(username) || authorMap.has(username)) continue;

      const entry = authorMap.get(username) || { postIds: new Set() };
      entry.postIds.add(doc.doc_id);
      authorMap.set(username, entry);
    }

    // Fetch profiles for suggested users
    const suggested: SuggestedUser[] = [];
    for (const [username, entry] of authorMap) {
      if (suggested.length >= limit) break;
      let profile = null;
      try {
        profile = await import('./profile').then((m) => m.readUserProfile(username));
      } catch {
        // Skip
      }

      suggested.push({
        username,
        provider,
        display_name: profile?.display_name || username,
        bio: profile?.bio,
        avatar_ref: profile?.avatar_ref,
        followers_count: undefined,
        posts_count: entry.postIds.size,
      });
    }

    return suggested;
  } catch {
    return [];
  }
}

// ── Feed (group-based, not inbox) ────────────────────────────────────────────

import type { FeedSort } from './types';

/**
 * Read the feed — all groups except discover, sorted.
 */
export async function readFeed(sort: FeedSort = 'newest', limit = 50): Promise<PostRecord[]> {
  const w = getV3Client();
  const feedGroups = await getFeedGroups();
  console.log('[social-feed] readFeed — feed groups (minus discover):', JSON.stringify(feedGroups));

  if (!feedGroups.length) {
    console.log('[social-feed] readFeed — no feed groups yet, returning []');
    return [];
  }

  const docs = await w.read('posts', {
    groups: feedGroups,
    limit,
  });
  console.log('[social-feed] readFeed — got', docs.length, 'docs from', feedGroups.length, 'groups');

  const posts = docs.map(fromV3DocToPost);
  const direction = sort === 'newest' ? -1 : 1;
  posts.sort((a, b) => (new Date(a.created_at).getTime() - new Date(b.created_at).getTime()) * direction);
  console.log('[social-feed] readFeed — sorted', posts.length, 'posts by', sort);
  // Ad docs are attached to posts via the join, not standalone feed posts.
  return dropAdPosts(posts);
}

// ── Feed page (D73) — the feed as a query over the flexible-read engine ──────
//
// The feed is no longer a bespoke node endpoint: it is a query the app writes
// over the query engine (`w.query`), with the engine's prepare pass minting the
// result rows (media + HLS + ads + the author's face). The node hardcodes
// nothing — the app's query names the `profile` service (the app knows its own
// face). Same output as the retired `POST /v3/feed` (query-engine.md, D73).

export interface FeedPage {
  posts: PostRecord[];
  has_more: boolean;
  next_cursor: FeedCursor | null;
}

export type FeedCursor = { created_at?: string; score?: number; author_key?: string; doc_id?: string };
export type FeedQueryOptions = { stable?: boolean; rankingClockMs?: number; tags?: string[]; hashtags?: string[] };
export type FeedRanking = { recency: number; likes: number; comments: number; half_life_ms: number; character: number };

/** Full keyset anchors are opt-in: legacy callers retain their cursor shape. */
export function feedCursorFromPost(post: PostRecord): FeedCursor {
  if (!post._id || !post.author_key || !Number.isFinite(Date.parse(post.created_at)) ||
    (post.score != null && !Number.isFinite(post.score))) throw new Error('Invalid feed row anchor');
  return { created_at: new Date(post.created_at).toISOString(), score: post.score, author_key: post.author_key, doc_id: post._id };
}

function feedSqlString(value: string): string {
  if (typeof value !== 'string' || !value || value.length > 2048 || /[\u0000-\u001f]/.test(value)) throw new Error('Invalid feed cursor key');
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;
}

/**
 * The power-mean score as a ClickHouse SQL expression — mirrors the node's
 * `_power_mean_score_sql` exactly (the same saturating normalizers, signal
 * floor, p=0 geometric mean, recency-only reverse-chron shortcut) so the query
 * ranks identically to the old `/v3/feed`. The values are inlined (the engine
 * runs raw SQL, no named params). `createdMs` / `reactions` / `comments` are
 * SQL expressions for the post's created_at, reaction count, comment count.
 */
function powerMeanScoreSql(createdMs: string, reactions: string, comments: string, sort: FeedRanking, clockMs?: number): string {
  const wr = sort.recency;
  const wl = sort.likes;
  const wc = sort.comments;
  const p = sort.character;
  const hl = sort.half_life_ms;
  const clock = clockMs == null ? 'toUnixTimestamp64Milli(now64(3))' : String(clockMs);
  const age = `greatest(0, ${clock} - toUnixTimestamp64Milli(${createdMs}))`;
  // Recency-only shortcut: the "Newest" preset → pure reverse-chron.
  if (wr > 0 && wl <= 0 && wc <= 0) return `-(${age})`;
  // No weighted signal at all → score 0 (the caller falls back to chronological).
  if (wr <= 0 && wl <= 0 && wc <= 0) return '0';
  // Signal floor (parity with the node + powerMean.ts SIGNAL_FLOOR): a dead
  // weighted signal counts 0.05 on the normalized scale, not ~0 — in the
  // geometric mean a 1e-12 floor was a near-veto that no recency weight could
  // outrank.
  const eps = 0.05;
  const r = `least(1, greatest(${eps}, if(${hl} <= 0, 1, exp(-(${age}) / ${hl}))))`;
  const likesN = `least(1, greatest(${eps}, ln(1 + (${reactions})) / (1 + ln(1 + (${reactions})))))`;
  const c = `least(1, greatest(${eps}, 0.5 * ln(1 + (${comments})) / (1 + 0.5 * ln(1 + (${comments})))))`;
  const tw = `(if(${wr} > 0, ${wr}, 0) + if(${wl} > 0, ${wl}, 0) + if(${wc} > 0, ${wc}, 0))`;
  if (Math.abs(p) < 1e-9) {
    const num = `(if(${wr} > 0, ${wr} * ln(${r}), 0) + if(${wl} > 0, ${wl} * ln(${likesN}), 0) + if(${wc} > 0, ${wc} * ln(${c}), 0))`;
    return `exp(${num} / ${tw})`;
  }
  const num = `(if(${wr} > 0, ${wr} * pow(${r}, ${p}), 0) + if(${wl} > 0, ${wl} * pow(${likesN}, ${p}), 0) + if(${wc} > 0, ${wc} * pow(${c}, ${p}), 0))`;
  return `pow(${num} / ${tw}, 1 / ${p})`;
}

/**
 * One page of posts picked from the index: identities, order and score only. The
 * bodies come from `prepare.documents`. `except` leaves out a group whose
 * reactions and comments count but whose posts do not belong on this page.
 */
export function buildIndexedPosts(opts: {
  sort: FeedRanking | null; limit: number; offset?: number; tags?: string[]; except?: string;
  cursor?: FeedCursor | null; stable?: boolean; rankingClockMs?: number;
}): string {
  const { sort, cursor } = opts;
  for (const value of [opts.limit, opts.offset ?? 0]) if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid feed limit');
  if (sort && Object.values(sort).some((value) => typeof value !== 'number' || !Number.isFinite(value))) throw new Error('Invalid feed ranking');
  const newest = !sort || (sort.likes <= 0 && sort.comments <= 0);
  const score = newest ? '0' : powerMeanScoreSql('p.created_at', 'coalesce(r.n, 0)', 'coalesce(c.n, 0)', sort, opts.rankingClockMs);
  const where = ["NOT has(p.tags, 'ad')", "NOT has(p.tags, 'product')", ...(opts.tags ?? []).map((tag) => `has(p.tags, ${sqlList([tag])})`)];
  if (opts.except) where.push(`p.group_id != ${sqlList([opts.except])}`);
  if (cursor) {
    const ms = cursor.created_at ? Date.parse(cursor.created_at) : NaN;
    if ((newest || opts.stable) && !Number.isFinite(ms)) throw new Error('Invalid feed cursor timestamp');
    if (!newest && (typeof cursor.score !== 'number' || !Number.isFinite(cursor.score))) throw new Error('Invalid feed cursor score');
    if (opts.stable) {
      where.push(`tuple(${newest ? '' : `(${score}), `}-p.newest_first, p.author_key, p.doc_id) < tuple(${newest ? '' : `${cursor.score}, `}${ms}, ${sqlList([cursor.author_key!, cursor.doc_id!])})`);
    } else where.push(newest ? `p.newest_first > ${-ms}` : `(${score}) < ${cursor.score}`);
  }
  const totals = newest ? '' :
    "LEFT JOIN (SELECT ref_value, sum(n) AS n FROM reactions.by_target_totals WHERE type IN ('like', 'dislike') GROUP BY ref_value) r ON r.ref_value = p.doc_id " +
    'LEFT JOIN (SELECT post_id, sum(n) AS n FROM comments.by_post_totals GROUP BY post_id) c ON c.post_id = p.doc_id ';
  const order = `${newest ? '' : `${score} DESC, `}p.newest_first${opts.stable ? ', p.author_key DESC, p.doc_id DESC' : ''}`;
  return `SELECT p.doc_id AS doc_id, p.author_key AS author_key, p.group_id AS group_id, (${score}) AS score FROM posts.newest p ${totals}` +
    `WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ${opts.limit}${opts.offset ? ` OFFSET ${opts.offset}` : ''}`;
}

/**
 * The feed query (D73): a page of posts, ranked in SQL, keyset-cursor paged,
 * with exact reaction + comment counts and the author's profile body. The
 * engine wraps `posts` / `reactions` / `comments` / `profile` in boundary CTEs
 * (the group filter + block/sharing/hidden) — the same visibility as the old
 * board base. `sort` is null for the Newest preset (chronological, cursor on
 * created_at); a tuned sort ranks in SQL (cursor on the score).
 */
export function buildFeedQuery(sort: FeedRanking | null, cursor: FeedCursor | null, limit: number, options: FeedQueryOptions = {}): string {
  if (!Number.isSafeInteger(limit) || limit < 0 || (options.stable && (limit < 1 || limit > 1000))) throw new Error('Invalid feed limit');
  if (sort && Object.values(sort).some((value) => typeof value !== 'number' || !Number.isFinite(value))) throw new Error('Invalid feed ranking');
  if (options.rankingClockMs != null && (!Number.isSafeInteger(options.rankingClockMs) || options.rankingClockMs < 0 || options.rankingClockMs > 8640000000000000)) throw new Error('Invalid feed clock');
  if (cursor?.score != null && (typeof cursor.score !== 'number' || !Number.isFinite(cursor.score))) throw new Error('Invalid feed cursor score');
  const s: FeedRanking = sort ?? { recency: 0, likes: 0, comments: 0, half_life_ms: 0, character: -1 };
  // The score's "reactions" signal is the TOTAL reaction count (likes + dislikes)
  // — the pre-3.101.0 `reaction_count`. 3.101.0 split the join into like_count /
  // dislike_count but left this reference pointing at the old column name, so any
  // tuned preset with a likes weight emitted a query referencing a non-existent
  // `eng.reaction_count` → ClickHouse error → the whole feed failed to load.
  const score = powerMeanScoreSql('p.created_at', '(coalesce(eng.like_count, 0) + coalesce(eng.dislike_count, 0))', 'coalesce(cmt.comment_count, 0)', s, options.rankingClockMs);
  // Newest (all-zero, or recency-only) → the cursor rides on created_at; a
  // tuned sort → the cursor rides on the score.
  const newest = (s.recency <= 0 && s.likes <= 0 && s.comments <= 0) || (s.recency > 0 && s.likes <= 0 && s.comments <= 0);
  // Ad docs (tagged `ad` — personal or node ads) are ad inventory, not feed
  // content. They are excluded at the SQL level (before the LIMIT), not just
  // dropped after it: a page that is all ads would otherwise return zero posts
  // even though real posts sit just below the ad block (the "feed is empty
  // because I made 30 ads" bug — the 32 ads a creator batch-created outrank
  // every real post in the newest-first page). `dropAdPosts` stays as the
  // backstop for the attached-ad join. Product docs (tagged `product`, D89)
  // are inventory too — the storefront is their public face, not a feed tile.
  const conditions = ["not has(p.tags, 'ad')", "not has(p.tags, 'product')"];
  if (options.tags?.length) conditions.push(...options.tags.map(tag => `has(p.tags, ${feedSqlString(tag)})`));
  // Hashtags (D110): the body-derived index, NOT the doc `tags` column (the
  // machine's vocabulary). The write layer stores `body.hashtags` (a
  // lowercase-deduped string array); the board filters on it through JSONExtract
  // (the D73 app's-own-SELECT — the node walls it to the caller's groups).
  if (options.hashtags?.length) {
    conditions.push(
      ...options.hashtags.map(tag => `has(JSONExtract(p.body, 'hashtags', 'Array(String)'), ${feedSqlString(tag)})`),
    );
  }
  if (options.stable && cursor) {
    if (typeof cursor.created_at !== 'string') throw new Error('Invalid feed cursor timestamp');
    const cursorMs = Date.parse(cursor.created_at ?? '');
    if (!Number.isFinite(cursorMs)) throw new Error('Invalid feed cursor timestamp');
    if (!newest && cursor.score == null) throw new Error('Invalid feed cursor score');
    const keys = `toUnixTimestamp64Milli(p.created_at), p.author_key, p.doc_id`;
    const values = `${cursorMs}, ${feedSqlString(cursor.author_key!)}, ${feedSqlString(cursor.doc_id!)}`;
    conditions.push(`tuple(${newest ? '' : `(${score}), `}${keys}) < tuple(${newest ? '' : `${cursor.score}, `}${values})`);
  } else if (newest) {
    if (cursor?.created_at) {
      // ClickHouse requires DateTime64, not a String, in toUnixTimestamp64Milli.
      // Compare its millisecond integer with the cursor's UTC epoch directly.
      const cursorMs = Date.parse(cursor.created_at);
      if (!Number.isFinite(cursorMs)) throw new Error('Invalid feed cursor timestamp');
      conditions.push(`toUnixTimestamp64Milli(p.created_at) < ${cursorMs}`);
    }
  } else if (cursor?.score != null) {
    conditions.push(`(${score}) < ${cursor.score}`);
  }
  const whereClause = `WHERE ${conditions.join(' AND ')} `;
  const orderBy = (newest ? 'toUnixTimestamp64Milli(p.created_at) DESC' : `${score} DESC`) +
    (options.stable ? `${newest ? '' : ', toUnixTimestamp64Milli(p.created_at) DESC'}, p.author_key DESC, p.doc_id DESC` : '');
  // Every selected column carries an explicit alias. ClickHouse names a
  // result column after the qualified expression (`p.body`) whenever another
  // joined table in scope exposes a same-named column (the `eng`/`cmt`
  // subqueries expose `ref_value`, the `pr` subquery exposes `author_key` +
  // `body`) — the row keys would arrive as `p.body` and the prepare pass +
  // the client (which duck-type on `body` / `author_key`) would silently see
  // nothing. An explicit `AS body` pins the name regardless of scope.
  return (
    'SELECT p.doc_id AS doc_id, p.author_key AS author_key, p.posted_by AS posted_by, p.group_id AS group_id, p.body AS body, p.tags AS tags, ' +
    'p.created_at AS created_at, p.ref_value AS ref_value, p.ad_mode AS ad_mode, p.ad_target AS ad_target, ' +
    'coalesce(eng.like_count, 0) AS likes, coalesce(eng.dislike_count, 0) AS dislikes, coalesce(rp.repost_count, 0) AS reposts, coalesce(cmt.comment_count, 0) AS comments, ' +
    `(${score}) AS score, pr.body AS profile_body ` +
    'FROM posts p ' +
    "LEFT JOIN (SELECT ref_value, countIf(JSONExtractString(body, 'type') = 'like') AS like_count, " +
    "countIf(JSONExtractString(body, 'type') = 'dislike') AS dislike_count FROM reactions WHERE ref_value != '' GROUP BY ref_value) eng ON eng.ref_value = p.doc_id " +
    // A repost (reposts.md) is a real post doc whose body.repost_of points at
    // the original — the count is the number of such posts the reader can read
    // (I3: scoped to the reader's groups, so a private post's repost tally is
    // not visible to non-members).
    "LEFT JOIN (SELECT JSONExtractString(body, 'repost_of') AS repost_of, count() AS repost_count FROM posts WHERE JSONExtractString(body, 'repost_of') != '' GROUP BY repost_of) rp ON rp.repost_of = p.doc_id " +
    // The TOTAL comment count (top-level + replies): a reply's `ref_value` is
    // its parent comment (comments.md, 3.107.0), so keying on `ref_value`
    // counts top-level only. Every comment carries `body.post_id`.
    "LEFT JOIN (SELECT JSONExtractString(body, 'post_id') AS post_id, count() AS comment_count FROM comments WHERE JSONExtractString(body, 'post_id') != '' GROUP BY post_id) cmt ON cmt.post_id = p.doc_id " +
    'LEFT JOIN (SELECT author_key, body FROM profile QUALIFY row_number() OVER (PARTITION BY author_key ORDER BY updated_at DESC) = 1) pr ON pr.author_key = p.author_key ' +
    whereClause +
    'ORDER BY ' + orderBy + ' ' +
    `LIMIT ${limit + 1}`
  );
}

/**
 * Map a prepared feed-query row to a PostRecord. The row carries the post doc
 * (doc_id/author_key/body/tags/created_at/ref_value/ad_mode/ad_target — `body`
 * parsed, media resolved + ads attached by the prepare pass), the computed
 * `likes`/`comments`/`score`, the author's `profile_body` (a JSON string — an
 * aliased body column the row serializer doesn't parse), and `avatar_url`
 * (minted by the prepare pass). Reuses `fromV3FeedPost` by shaping the row into
 * a V3FeedPost.
 */
export function fromFeedQueryRow(row: Record<string, unknown>): PostRecord {
  const profileBody =
    typeof row.profile_body === 'string' && row.profile_body
      ? (JSON.parse(row.profile_body) as Record<string, unknown>)
      : (row.profile_body as Record<string, unknown> | undefined);
  const feedPost = {
    doc_id: row.doc_id,
    author_key: row.author_key,
    posted_by: row.posted_by,
    groups: row.group_id ? [String(row.group_id)] : undefined,
    body: row.body,
    tags: row.tags,
    created_at: row.created_at,
    ref_value: row.ref_value,
    ad_mode: row.ad_mode,
    ad_target: row.ad_target,
    ad: row.ad,
    node_ad: row.node_ad,
    likes: row.likes,
    dislikes: row.dislikes,
    reposts: row.reposts,
    comments: row.comments,
    score: row.score,
    profile: profileBody,
    avatar_url: row.avatar_url,
  };
  return fromV3FeedPost(feedPost as unknown as import('./v3').V3FeedPost);
}

interface FeedCounts {
  likes: Record<string, number> | null;
  dislikes: Record<string, number> | null;
  comments: Record<string, number> | null;
}

/**
 * Read the real engagement tallies (likes, dislikes, comments) for a page of
 * feed posts.
 *
 * Why a separate query: the feed query's `reactions` / `comments` joins are
 * filtered to the feed's follower groups (the `groups` the query runs with),
 * but reactions and comments are WRITTEN to the discover group (the default
 * reaction/comment group — createReaction / createComment write there). So the
 * in-query joins see no data and return 0, and every feed post rendered with
 * blank like / dislike / comment counts (the "like counts didn't even load"
 * bug). This reads the discover group — where the data actually lives — the
 * same place the DiscoverScreen counts from.
 *
 * The group list is `[...feedGroups, discover]` (the same union
 * readFeedReactions uses) so a reaction / comment that landed in either place
 * is counted. `ref_value` keys the tally to the post's doc_id, which is stable
 * regardless of which group the post lives in. The `GROUP BY ref_value` runs
 * through the safe-query engine, so the count is exact for the readable groups
 * (no cap) and scoped to the page's posts only. Shared beyond the feed: the
 * Shorts lens loads its engagement state through this same exact read
 * (passing no extra groups — the lens's reactions live in the discover
 * group alone).
 */
export async function readFeedEngagementCounts(
  postIds: string[],
  feedGroups: string[],
): Promise<FeedCounts> {
  const empty = { likes: {}, dislikes: {}, comments: {} };
  if (!postIds.length) return empty;
  const groups = [...new Set([...feedGroups, getDiscoverGroupId()])];
  try {
    return await indexed<FeedCounts>('totals', () => readPostTotals(postIds, groups), () => countPlain(postIds, groups));
  } catch (e) {
    console.warn('[social-feed] counts unavailable; keeping what the page has:', e);
    return { likes: null, dislikes: null, comments: null };
  }
}

async function countPlain(postIds: string[], groups: string[]): Promise<FeedCounts> {
  const w = getV3Client();
  const quoted = postIds.map((id) => `'${id.replace(/'/g, "''")}'`).join(', ');
  const [reactionRows, commentRows] = await Promise.all([
    w.query(
      'SELECT ref_value, ' +
        "countIf(JSONExtractString(body, 'type') = 'like') AS like_count, " +
        "countIf(JSONExtractString(body, 'type') = 'dislike') AS dislike_count " +
        `FROM reactions WHERE ref_value IN (${quoted}) GROUP BY ref_value`,
      { groups },
    ).catch((e) => {
      console.warn('[social-feed] reaction counts failed (preserving prepared counts):', e);
      return null;
    }),
    // The TOTAL count (top-level + replies): a reply's `ref_value` is its
    // parent comment (comments.md, 3.107.0), so `ref_value IN (postIds)` sees
    // only top-level comments. Every comment carries `body.post_id`, so the
    // count keys on that — the badge matches the thread's total.
    w.query(
      "SELECT JSONExtractString(body, 'post_id') AS post_id, count() AS comment_count " +
        `FROM comments WHERE JSONExtractString(body, 'post_id') IN (${quoted}) GROUP BY post_id`,
      { groups },
    ).catch((e) => {
      console.warn('[social-feed] comment counts failed (preserving prepared counts):', e);
      return null;
    }),
  ]);
  const likes: Record<string, number> = {};
  const dislikes: Record<string, number> = {};
  for (const row of reactionRows?.rows ?? []) {
    const ref = String(row.ref_value);
    likes[ref] = Number(row.like_count) || 0;
    dislikes[ref] = Number(row.dislike_count) || 0;
  }
  const comments: Record<string, number> = {};
  for (const row of commentRows?.rows ?? []) {
    comments[String(row.post_id)] = Number(row.comment_count) || 0;
  }
  console.log(
    '[social-feed] readFeedEngagementCounts —',
    Object.values(likes).reduce((a, b) => a + b, 0), 'likes +',
    Object.values(dislikes).reduce((a, b) => a + b, 0), 'dislikes +',
    Object.values(comments).reduce((a, b) => a + b, 0), 'comments',
  );
  return {
    likes: reactionRows ? likes : null,
    dislikes: reactionRows ? dislikes : null,
    comments: commentRows ? comments : null,
  };
}

/**
 * Read one page of the feed (D73) — one `w.query()` over the flexible-read
 * engine, with the prepare pass minting the rows. Same output as the retired
 * `POST /v3/feed`: ranked posts with resolved media + HLS, the pinned + node ad
 * joins, exact likes/comments, the author's profile + avatar_url, plus the
 * `has_more` / `next_cursor` pagination state.
 *
 * `knobState` is the feed's ranking knobs (the D36 rack). The Newest preset
 * (no likes/comments weight) → chronological (the cursor rides on created_at);
 * a tuned preset → ranked in SQL (the cursor rides on the score).
 * `cursor` is the previous page's `next_cursor` (omit for page one).
 */
export async function readFeedPage(opts: {
  limit?: number;
  cursor?: FeedCursor | null;
  knobState?: import('@/lib/powerMean').KnobState;
  stable?: boolean;
  rankingClockMs?: number;
  isCurrent?: () => boolean;
  groups?: string[];
  tags?: string[];
  /** Hashtags (D110) — filter on the body-derived `hashtags` index. */
  hashtags?: string[];
  /** The D86 surface label (the feed's is `feed`; the hashtag board is `hashtag`). */
  surface?: string;
  /** Track rows use media/artist attribution and ranking, not feed ads or extra totals. */
  trackList?: boolean;
}): Promise<FeedPage> {
  const current = () => { if (opts.isCurrent && !opts.isCurrent()) throw new Error('Feed scope ended'); };
  current();
  const w = getV3Client();
  const feedGroups = opts.groups ?? await getFeedGroups();
  current();
  console.log('[social-feed] readFeedPage — feed groups:', feedGroups.length, 'cursor:', JSON.stringify(opts.cursor ?? null));

  if (!feedGroups.length) {
    console.log('[social-feed] readFeedPage — no feed groups yet, returning empty page');
    return { posts: [], has_more: false, next_cursor: null };
  }

  const sort = opts.knobState ? knobStateToSort(opts.knobState) : null;
  const limit = opts.limit ?? 20;
  const newest = !sort || (sort.likes <= 0 && sort.comments <= 0);
  const discover = getDiscoverGroupId();
  // Hashtags live in the body, which the index does not carry.
  const fast = async () => {
    const page = await w.query(
      buildIndexedPosts({ sort, cursor: opts.cursor, limit: limit + 1, tags: opts.tags, stable: opts.stable, rankingClockMs: opts.rankingClockMs,
        // Reactions and comments are written to discover, so a ranked page reads both.
        except: newest || feedGroups.includes(discover) ? undefined : discover }),
      { groups: newest || feedGroups.includes(discover) ? feedGroups : [...feedGroups, discover], surface: opts.surface ?? 'feed',
        contentService: 'posts', prepare: { documents: true, media: true, ads: !opts.trackList } },
    );
    return { rows: page.rows, faces: false };
  };
  const sql = buildFeedQuery(sort, opts.cursor ?? null, limit, opts);
  // The prepare pass (D73): mint media + HLS + ads + the author's face so the
  // query returns render-ready rows in one round-trip. The D86 surface label +
  // content service: the node logs a delivery impression per returned post
  // (the server-side, un-gameable floor) — the feed-as-query's delivery capture.
  const plain = async () => ({ faces: true, rows: (await w.query(sql, {
    groups: feedGroups,
    surface: opts.surface ?? 'feed',
    contentService: 'posts',
    prepare: {
      media: true,
      ads: !opts.trackList,
      face: { bodyField: 'profile_body', mediaField: 'avatar_ref', authorColumn: 'author_key', urlField: 'avatar_url' },
    },
  })).rows });
  const result = opts.hashtags?.length ? await plain() : await indexed('feed', fast, plain);
  current();
  const posts = dropAdPosts(result.rows.map(fromFeedQueryRow));
  // The in-query reaction / comment joins are filtered to the feed's follower
  // groups, but the data lives in the discover group — so they return 0. Read
  // the real tallies from the discover group and merge them over the posts
  // (the same place the DiscoverScreen counts from). The view count (D86) is
  // the engine's reach over the discover group — the same object the dashboard
  // shows, not a client-written counter.
  const postIds = posts.map((p) => p._id || '').filter(Boolean);
  const faces = result.faces ? Promise.resolve(posts) : resolveDiscoverProfiles(posts);
  if (postIds.length && !opts.trackList) {
    const [counts, viewCounts] = await Promise.all([
      readFeedEngagementCounts(postIds, feedGroups),
      // The view metrics (D86): impressions + reach over the discover group —
      // the same object the dashboard shows, not a client-written counter.
      // I3-scoped server-side (a post the reader can't read returns no metrics).
      w
        .contentViews({ service: 'posts', docIds: postIds, groups: [getDiscoverGroupId()] })
        .catch((e) => {
          console.warn('[social-feed] contentViews failed (degrading to {}):', e);
          return {} as Record<string, { impressions: number; reach: number }>;
        }),
    ]);
    current();
    for (const p of posts) {
      const id = p._id || '';
      if (counts.likes) p.likes = counts.likes[id] ?? 0;
      if (counts.dislikes) p.dislikes = counts.dislikes[id] ?? 0;
      if (counts.comments) p.comments = counts.comments[id] ?? 0;
      p.impressions = viewCounts[id]?.impressions ?? 0;
      p.reach = viewCounts[id]?.reach ?? 0;
    }
  }
  // Faces and counts travel together; a face result is a copy, so take its fields.
  (await faces).forEach((post, i) => { posts[i].profile = post.profile; posts[i].avatar_url = post.avatar_url; });
  current();
  const has_more = posts.length > limit;
  const page = posts.slice(0, limit);
  // The next cursor rides on the last row: created_at (Newest) or score (tuned).
  let next_cursor: FeedCursor | null = null;
  if (has_more && page.length) {
    const last = page[page.length - 1];
    next_cursor = opts.stable ? feedCursorFromPost(last) : sort ? { score: last.score ?? undefined } : { created_at: last.created_at };
  }
  console.log('[social-feed] readFeedPage — got', page.length, 'posts, has_more:', has_more);
  current();
  const resolved = await resolvePostAuthors(page, opts.isCurrent);
  current();
  return { posts: resolved, has_more, next_cursor };
}

/**
 * Engagement counts for the feed's posts (the ref pattern — the same one
 * DiscoverScreen runs). The server-side count shape: `readRefCounts` runs
 * `GROUP BY ref_value` through the safe-query engine for the feed's groups —
 * exact, no cap. Replaces the old "read a capped sample, count client-side"
 * (which undercounted past the cap). Returns per-doc_id counts; a missing post
 * is simply absent (the caller treats absent as 0).
 */
export async function readFeedEngagement(
  feedGroups: string[],
  postIds: string[],
): Promise<{ likes: Record<string, number>; comments: Record<string, number> }> {
  const w = getV3Client();
  console.log('[social-feed] readFeedEngagement — server-side count for', postIds.length, 'posts over', feedGroups.length, 'groups');
  if (!postIds.length) return { likes: {}, comments: {} };
  const quoted = postIds.map((id) => `'${id.replace(/'/g, "''")}'`).join(', ');
  const [likes, commentRows] = await Promise.all([
    w.readRefCounts('reactions', { groups: feedGroups, ref: postIds }),
    // The TOTAL comment count (top-level + replies) — a reply's `ref_value` is
    // its parent comment (comments.md, 3.107.0), so the count keys on
    // `body.post_id`, which every comment carries.
    w.query(
      "SELECT JSONExtractString(body, 'post_id') AS post_id, count() AS comment_count " +
        `FROM comments WHERE JSONExtractString(body, 'post_id') IN (${quoted}) GROUP BY post_id`,
      { groups: feedGroups },
    ),
  ]);
  const comments: Record<string, number> = {};
  for (const row of commentRows.rows) {
    comments[String(row.post_id)] = Number(row.comment_count) || 0;
  }
  console.log(
    '[social-feed] readFeedEngagement — counted',
    Object.values(likes).reduce((a, b) => a + b, 0), 'reactions +',
    Object.values(comments).reduce((a, b) => a + b, 0), 'comments',
  );
  return { likes, comments };
}

/**
 * Read the READER'S OWN reactions on a set of feed posts — the initial-state
 * load the feed's like/dislike maps need. The feed payload (D69) carries the
 * like COUNT (`likes`) but not whether the *reader* liked the post, so on a
 * cold load every heart rendered empty even on a post the reader had already
 * liked — and the next tap created a second doc (the "liked it, it shows 2,
 * refresh shows 0" bug). This closes that gap: one batched ref read over the
 * feed's groups (the same groups the feed's posts come from), filtered to the
 * reader's own docs.
 *
 * v3 ownership is by username alone: a reaction's author_key is the bare
 * username (the node's provider is implicit), so `author_provider` is the v2
 * fallback ('web10') and never equals the token's real provider — matching it
 * made "mine" unfindable (the 28-likes bug, 3.87.2). We match username only.
 *
 * A failure degrades to empty maps (the feed's 3.25.x pattern: one bad read
 * degrades to zero, never the whole view) — the hearts just stay unfilled
 * rather than the feed failing to load.
 */
export async function readFeedReactions(
  postIds: string[],
  /** Where to look, when the caller knows. Default: every group in the feed. */
  scope?: string[],
): Promise<{ liked: Record<string, boolean>; disliked: Record<string, boolean>; reposted: Record<string, boolean> }> {
  const empty = { liked: {}, disliked: {}, reposted: {} };
  if (!postIds.length) return empty;
  const w = getV3Client();
  const token = w.readToken();
  if (!token) return empty;
  // The reactions live in the discover group (the default reaction group —
  // createReaction writes there), NOT in the followers groups the feed's posts
  // come from. The feed is followers-minus-discover, but a reaction on a feed
  // post is attached to the discover group (the board), so the "did I like
  // this?" read must look at the discover group — otherwise a like made in the
  // feed is invisible on refresh (the "refresh my like is gone" bug). The
  // reader is a member of the discover group (auto-joined on signup), so the
  // read sees their own reactions there.
  try {
    const identity = getActingAuthor();
    const own = identity ? await actingPostGroups(identity) : [followersGroupId(token.username)];
    const groups = [...new Set([...(scope ?? await getFeedGroups()), ...own, getDiscoverGroupId()])];
    const { liked, disliked, reposted } = await readOwnMarks(postIds, groups);
    console.log(
      '[social-feed] readFeedReactions —',
      Object.keys(liked).length, 'liked +',
      Object.keys(disliked).length, 'disliked +',
      Object.keys(reposted).length, 'reposted of', postIds.length, 'posts',
    );
    return { liked, disliked, reposted };
  } catch (e) {
    console.error('[social-feed] readFeedReactions — failed, degrading to empty:', e);
    return empty;
  }
}

// ── Backward compat for discovery types ──────────────────────────────────────

/** @deprecated use PostRecord for discover posts */
export interface DiscoveryPost {
  author: string;
  provider: string;
  post_id: string;
  text?: string;
  tags?: string[];
  media_refs?: string[];
  created_at: string;
  likes: number;
  comments: number;
  reposts: number;
  score?: number;
}

/** @deprecated map PostRecord to DiscoveryPost if needed */
export function postToDiscoveryPost(post: PostRecord): DiscoveryPost {
  return {
    author: '',
    provider: 'web10',
    post_id: post._id || '',
    text: post.text,
    tags: post.tags,
    media_refs: post.media_refs?.map(mediaRefId),
    created_at: post.created_at,
    likes: 0,
    comments: 0,
    reposts: 0,
  };
}

// ── Backward compat exports (v2 → v3 migration) ─────────────────────────────

/** @deprecated no-op, v3 doesn't use schema registry */
export async function registerDefaultSchemas(): Promise<unknown[]> {
  return [];
}

/** @deprecated no-op, v3 doesn't use schema cache */
export function clearSchemaCache(): void {}

/** @deprecated no-op, v3 doesn't use schema cache */
export function getCachedSchema(_name: string): unknown {
  return undefined;
}

/** @deprecated no-op, v3 doesn't use public ledger */
export async function createPublicEntry(_entry: unknown): Promise<unknown> {
  return {};
}

/** @deprecated no-op, v3 doesn't use public ledger */
export async function queryPublicEntries(_params: unknown): Promise<unknown[]> {
  return [];
}

/** @deprecated no-op, v3 doesn't use public ledger */
export async function deletePublicEntry(_entryId: string): Promise<void> {}

/** @deprecated no-op, v3 doesn't use inbox */
export async function markInboxRead(_id: string): Promise<void> {}

/** @deprecated no-op, v3 doesn't use inbox */
export async function countUnread(): Promise<number> {
  return 0;
}

/** @deprecated mapRawDiscoveryPost — v3 doesn't use raw discovery */
export function mapRawDiscoveryPost(_raw: unknown): DiscoveryPost {
  return {
    author: '',
    provider: 'web10',
    post_id: '',
    created_at: new Date().toISOString(),
    likes: 0,
    comments: 0,
    reposts: 0,
  };
}

/** @deprecated fetchDiscoveryPost — v3 uses readPostById */
export async function fetchDiscoveryPost(
  _username: string,
  _service: string,
  _postId: string,
): Promise<DiscoveryPost | null> {
  return null;
}
