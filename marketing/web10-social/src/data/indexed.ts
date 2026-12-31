import { getV3Client } from './v3';
import { powerMeanRanking, type V3IndexSpec, type V3RankingSpec } from 'web10-npm';
import { RECENCY_WEIGHTS, WEIGHT_DETENTS, type PowerMeanSortConfig } from '@/lib/powerMean';
import { getDiscoverGroupId } from './groups';
import { getActingAuthor, matchesActingAuthor } from './actingIdentity';

// ── Fast indexes (knowledge-base/web10-v3/indexes.md) ───────────────────────
// Social's lookups and totals, declared like any other app's. Every read here
// has a plain query behind it, for nodes where the index is missing or building.

export const SOCIAL_INDEXES: Record<string, Record<string, V3IndexSpec>> = {
  reactions: { by_target: { by: ['ref_value', 'type'] } },
  comments: { by_post: { by: ['post_id'] } },
  posts: { by_repost: { by: ['repost_of'] } },
};

/**
 * Discover's mixer, sorted ahead of time at every knob position. The formula is
 * Social's own and comes from the library; the node only stores and sorts.
 * To change the knobs or the formula, use a new name and read the old one until the
 * new one is ready (knowledge-base/web10-v3/rankings.md).
 */
export const boardRanking = () => powerMeanRanking({
  groups: [getDiscoverGroupId()],
  without: ['ad', 'product'],
  mix: { likes: { total: 'reactions.by_target', where: 'like' }, comments: { total: 'comments.by_post' } },
  steps: WEIGHT_DETENTS.length,
  freshness: RECENCY_WEIGHTS,
});

export const boardKey = (sort: Partial<PowerMeanSortConfig>) =>
  boardRanking().key({ likes: sort.likes ?? 0, comments: sort.comments ?? 0, freshness: sort.recency ?? 0 });

const quote = (value: string) => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;
export const sqlList = (values: string[]) => values.map(quote).join(', ');

/** Read through an index, or the plain way when this node cannot yet. */
export function indexed<T>(name: string, fast: () => Promise<T>, plain: () => Promise<T>): Promise<T> {
  const w = getV3Client();
  return w.indexed ? w.indexed(name, fast, plain) : plain();
}

let declared = '';

/** Called when a node admin opens the app. The node ignores repeats. */
export async function declareSocialIndexes(): Promise<void> {
  const w = getV3Client();
  const token = w.readToken();
  const key = `${token?.provider}/${token?.username}`;
  if (declared === key) return;
  declared = key;
  // The ranking counts the totals above it, so it comes last.
  const all: [string, Record<string, V3IndexSpec | V3RankingSpec>][] = [...Object.entries(SOCIAL_INDEXES), ['posts', { hot: boardRanking().spec }]];
  for (const [service, indexes] of all) {
    try {
      await w.declareIndexes(service, indexes);
    } catch (e) {
      console.warn('[social:indexes] declare failed; plain queries stay in use:', service, e);
    }
  }
  console.log('[social:indexes] declared');
}

export interface PostTotals {
  likes: Record<string, number>;
  dislikes: Record<string, number>;
  comments: Record<string, number>;
}

/** Shared totals for these posts. Someone who blocked the reader still counts. */
export async function readPostTotals(postIds: string[], groups: string[]): Promise<PostTotals> {
  const w = getV3Client();
  const ids = sqlList(postIds);
  const [reactions, comments] = await Promise.all([
    w.query(`SELECT ref_value, type, sum(n) AS n FROM reactions.by_target_totals WHERE ref_value IN (${ids}) GROUP BY ref_value, type`, { groups }),
    w.query(`SELECT post_id, sum(n) AS n FROM comments.by_post_totals WHERE post_id IN (${ids}) GROUP BY post_id`, { groups }),
  ]);
  const totals: PostTotals = { likes: {}, dislikes: {}, comments: {} };
  for (const row of reactions.rows) {
    if (row.type === 'like') totals.likes[String(row.ref_value)] = Number(row.n);
    else if (row.type === 'dislike') totals.dislikes[String(row.ref_value)] = Number(row.n);
  }
  for (const row of comments.rows) totals.comments[String(row.post_id)] = Number(row.n);
  return totals;
}

/**
 * What the reader did to these posts. Naming the author keeps this small however
 * many reactions the posts have, with or without an index.
 */
export async function readOwnMarks(postIds: string[], groups: string[]): Promise<{
  liked: Record<string, boolean>; disliked: Record<string, boolean>; reposted: Record<string, boolean>;
}> {
  const marks = { liked: {} as Record<string, boolean>, disliked: {} as Record<string, boolean>, reposted: {} as Record<string, boolean> };
  const w = getV3Client();
  const token = w.readToken();
  if (!token || !postIds.length) return marks;
  const me = getActingAuthor() || token.username;
  // Older personal records may carry the provider.
  const authors = sqlList(getActingAuthor() ? [me] : [me, `${token.provider}/${me}`, `${token.provider}/users/${me}`]);
  const ids = sqlList(postIds);
  const [reactions, reposts] = await Promise.all([
    w.query(`SELECT DISTINCT author_key, ref_value, JSONExtractString(body, 'type') AS type FROM reactions WHERE author_key IN (${authors}) AND ref_value IN (${ids})`, { groups }),
    w.query(`SELECT DISTINCT author_key, JSONExtractString(body, 'repost_of') AS repost_of FROM posts WHERE author_key IN (${authors}) AND JSONExtractString(body, 'repost_of') IN (${ids})`, { groups })
      .catch((e) => {
        console.warn('[social:indexes] own reposts failed (non-fatal):', e);
        return { rows: [] as Record<string, unknown>[] };
      }),
  ]);
  for (const row of reactions.rows) {
    if (!matchesActingAuthor(String(row.author_key), token.username)) continue;
    const ref = String(row.ref_value);
    if (row.type === 'dislike') marks.disliked[ref] = true;
    else if (row.type === 'repost') marks.reposted[ref] = true; // before reposts were posts
    else marks.liked[ref] = true;
  }
  for (const row of reposts.rows) {
    if (matchesActingAuthor(String(row.author_key), token.username)) marks.reposted[String(row.repost_of)] = true;
  }
  return marks;
}
