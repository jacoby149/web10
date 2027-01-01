import { fetchPeoplePage, filterPeople, type PersonCard } from './people';
import { readGroupDirectory, type GroupDirectoryEntry } from './groups';
import { readDiscoverFeed, readShortsFeed, searchDiscoverPosts, type ShortPost } from './feed';
import { getV3Client, readTokenCookie } from './v3';
import type { PostRecord } from './types';

const LOG = (...args: unknown[]) => console.log('[social:search]', ...args);

// The per-section cap (the plan: "top ~5 each").
const DEFAULT_LIMIT = 5;
// The node searches everyone and every post. This many are read before the browser
// filters, which also covers a node without the search indexes.
const POOL_SIZE = 50;

// In-flight coalescing only (V2-06): searchPosts and searchVideo read the exact
// same discover board pool concurrently. Keyed by credential/origin scope and
// pool size so account/token switches never share a request; cleared on settle
// so subsequent searches always read fresh data.
const inFlightBoardPools = new Map<string, Promise<PostRecord[]>>();

function boardPoolScopeKey(limit: number): string {
  const client = typeof getV3Client === 'function' ? getV3Client() : undefined;
  const apiOrigin = client?.state?.apiOrigin ?? '';
  const stateToken = client?.state?.token ?? '';
  const cookieToken = typeof readTokenCookie === 'function' ? (readTokenCookie() ?? '') : '';
  return JSON.stringify([apiOrigin, stateToken, cookieToken, limit]);
}

function readSharedDiscoverPool(limit = POOL_SIZE): Promise<PostRecord[]> {
  const key = boardPoolScopeKey(limit);
  const existing = inFlightBoardPools.get(key);
  if (existing) {
    LOG('readSharedDiscoverPool — reusing in-flight pool', { limit });
    return existing;
  }
  LOG('readSharedDiscoverPool — starting board pool read', { limit });
  const pending = readDiscoverFeed(null, limit).finally(() => {
    if (inFlightBoardPools.get(key) === pending) {
      inFlightBoardPools.delete(key);
    }
    LOG('readSharedDiscoverPool — cleared in-flight pool', { limit });
  });
  inFlightBoardPools.set(key, pending);
  return pending;
}

export interface SearchResults {
  people: PersonCard[];
  groups: GroupDirectoryEntry[];
  video: PostRecord[];
  shorts: ShortPost[];
  posts: PostRecord[];
}

/**
 * Is this post a video? The Video destination's render-time gate
 * (DiscoverScreen's `postHasVideo`, kept in lockstep): a post is a video if
 * it's tagged `video` OR its first resolved media is a video. The tag is
 * client-asserted (a direct API caller can fake it), so the resolved media
 * mime is the backstop — same logic, both surfaces.
 */
function postHasVideo(post: PostRecord): boolean {
  const refs = post.media_refs || [];
  const hasVideoRef = refs.some(
    (r) => typeof r === 'object' && r !== null && (r as { mime_type?: string }).mime_type?.startsWith('video/'),
  );
  return !!(post.tags?.includes('video') || hasVideoRef);
}

/** Matches from the whole node first, then the latest posts, which also match by author. */
function merge<T>(found: T[], recent: T[], id: (item: T) => string | undefined, limit: number): T[] {
  return [...new Map([...found, ...recent].map((item) => [id(item), item])).values()].slice(0, limit);
}

function normalize(query: string): string {
  return query.trim().toLowerCase();
}

/**
 * Search people by username or display name.
 *
 * The node's people directory searches everyone the reader may see, most followed
 * first. `filterPeople` repeats the match for a node that does not search.
 */
export async function searchPeople(query: string, limit = DEFAULT_LIMIT): Promise<PersonCard[]> {
  const q = query.trim();
  if (!q) return [];
  const { people: pool } = await fetchPeoplePage({ limit: POOL_SIZE, offset: 0, q });
  const filtered = filterPeople(pool, q);
  LOG('searchPeople —', q, '→', filtered.length, 'of', pool.length, 'pool');
  return filtered.slice(0, limit);
}

/**
 * Search groups by name, owner, or tags.
 *
 * v1: `readGroupDirectory` (the D53 public directory, anon) filtered
 * client-side. The directory already excludes non-discoverable groups, so
 * drafts never leak.
 */
export async function searchGroups(query: string, limit = DEFAULT_LIMIT): Promise<GroupDirectoryEntry[]> {
  const q = normalize(query);
  if (!q) return [];
  const pool = await readGroupDirectory(POOL_SIZE, 0, undefined, q);
  const filtered = pool.filter(
    (g) =>
      g.name.toLowerCase().includes(q) ||
      g.owner.toLowerCase().includes(q) ||
      (g.tags && g.tags.some((t) => t.toLowerCase().includes(q))),
  );
  LOG('searchGroups —', q, '→', filtered.length, 'of', pool.length, 'pool');
  return filtered.slice(0, limit);
}

/**
 * Does this post match a query? Checks the post's two bodies of text (D82) —
 * the `title` (the headline, the highest-signal string) + the `text` (the
 * caption) — or the author username.
 */
function postMatches(post: PostRecord, q: string): boolean {
  return (
    (post.title && post.title.toLowerCase().includes(q)) ||
    (post.text && post.text.toLowerCase().includes(q)) ||
    (post.author_username && post.author_username.toLowerCase().includes(q))
  );
}

/**
 * Search posts by title, caption, or author username.
 *
 * v1: `readDiscoverFeed` (the discover board) filtered client-side. This is
 * the app's existing `?q=` post search shape.
 */
export async function searchPosts(query: string, limit = DEFAULT_LIMIT): Promise<PostRecord[]> {
  const q = normalize(query);
  if (!q) return [];
  const [found, pool] = await Promise.all([searchDiscoverPosts(q, POOL_SIZE), readSharedDiscoverPool(POOL_SIZE)]);
  const filtered = merge(found, pool.filter((p) => postMatches(p, q)), (p) => p._id, limit);
  LOG('searchPosts —', q, '→', filtered.length, 'of', pool.length, 'pool');
  return filtered.slice(0, limit);
}

/**
 * Search VIDEO posts (the `/video` destination) by text or author.
 *
 * v1: the same discover-board pool as `searchPosts`, additionally gated to
 * video posts (`postHasVideo` — the Video destination's render-time gate, so
 * the dropdown shows exactly what the destination will show).
 */
export async function searchVideo(query: string, limit = DEFAULT_LIMIT): Promise<PostRecord[]> {
  const q = normalize(query);
  if (!q) return [];
  const [found, pool] = await Promise.all([searchDiscoverPosts(q, POOL_SIZE, 'video'), readSharedDiscoverPool(POOL_SIZE)]);
  const filtered = merge(found, pool.filter((p) => postHasVideo(p) && postMatches(p, q)), (p) => p._id, limit);
  LOG('searchVideo —', q, '→', filtered.length, 'of', pool.length, 'pool');
  return filtered.slice(0, limit);
}

/**
 * Search SHORTS (the `/shorts` destination) by text or author.
 *
 * v1: `readShortsFeed` (the discover board filtered to genuine 9:16 shorts —
 * the render-time gate, shorts.md) filtered client-side by the short's text
 * or author.
 */
export async function searchShorts(query: string, limit = DEFAULT_LIMIT): Promise<ShortPost[]> {
  const q = normalize(query);
  if (!q) return [];
  const [found, pool] = await Promise.all([readShortsFeed(POOL_SIZE, 0, q), readShortsFeed(POOL_SIZE)]);
  const filtered = merge(found, pool.filter((s) => postMatches(s.post, q)), (s) => s.post._id, limit);
  LOG('searchShorts —', q, '→', filtered.length, 'of', pool.length, 'pool');
  return filtered.slice(0, limit);
}

/**
 * The five-way fan-out: search people, groups, video, shorts, and posts in
 * parallel.
 *
 * Each section is independent — a failure in one read degrades that section
 * to an empty list, it never blanks the whole dropdown. The component uses
 * the individual `search*` functions for per-section loading (so the slowest
 * read doesn't block the others); this is the convenience wrapper for cases
 * that want all five at once (and for tests).
 */
export async function globalSearch(query: string, limit = DEFAULT_LIMIT): Promise<SearchResults> {
  const q = query.trim();
  if (!q) return { people: [], groups: [], video: [], shorts: [], posts: [] };

  const [people, groups, video, shorts, posts] = await Promise.all([
    searchPeople(q, limit).catch((e) => {
      LOG('people search failed (degrading to []):', e);
      return [] as PersonCard[];
    }),
    searchGroups(q, limit).catch((e) => {
      LOG('groups search failed (degrading to []):', e);
      return [] as GroupDirectoryEntry[];
    }),
    searchVideo(q, limit).catch((e) => {
      LOG('video search failed (degrading to []):', e);
      return [] as PostRecord[];
    }),
    searchShorts(q, limit).catch((e) => {
      LOG('shorts search failed (degrading to []):', e);
      return [] as ShortPost[];
    }),
    searchPosts(q, limit).catch((e) => {
      LOG('posts search failed (degrading to []):', e);
      return [] as PostRecord[];
    }),
  ]);

  return { people, groups, video, shorts, posts };
}
