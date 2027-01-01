import { getV3Client } from './v3';
import { knobsKey, Web10Error, type V3IndexSpec, type V3NodeIndexStatus, type V3RankingSpec } from 'web10-npm';
import { RECENCY_WEIGHTS, WEIGHT_DETENTS, type PowerMeanSortConfig } from '@/lib/powerMean';
import { getDiscoverGroupId } from './groups';
import { getActingAuthor, matchesActingAuthor } from './actingIdentity';

// ── Fast indexes (knowledge-base/web10-v3/indexes.md) ───────────────────────
// Social's lookups and totals, declared like any other app's. Every read here
// has a plain query behind it, for nodes where the index is missing or building.

export const SOCIAL_INDEXES: Record<string, Record<string, V3IndexSpec>> = {
  reactions: { by_target: { by: ['ref_value', 'type'] } },
  comments: { by_post: { by: ['post_id'] } },
  posts: { by_repost: { by: ['repost_of'] }, words: { text: ['title', 'text'] } },
  profile: { names: { text: ['display_name'] } },
};

/**
 * Discover's mixer, sorted ahead of time at every knob position. The formula is
 * Social's own, the same as `scorePost`: a weighted geometric mean of freshness,
 * reactions and comments. The node only stores and sorts.
 *
 * Freshness is e^-age, and stops falling at 0.05 (about 3 days). No stored number can
 * hold that, but two can. A post's score is the higher of its place on the fresh list,
 * which never stops cooling, and on the all-time list, which never cools. So the best
 * posts of both lists, merged, are exactly the best posts.
 *
 * To change the knobs or the formula, use a new name and read the old one until the
 * new one is ready (knowledge-base/web10-v3/rankings.md).
 */
const FLOOR = 0.05;
const curve = (strength: number, count: string) =>
  `ln(greatest(${FLOOR}, ${strength} * ln(1 + ${count}) / (1 + ${strength} * ln(1 + ${count}))))`;
const round = (value: number) => Math.round(value * 1e6) / 1e6;

function boardSetting(sort: Partial<PowerMeanSortConfig>) {
  const likes = Math.max(0, sort.likes ?? 0), comments = Math.max(0, sort.comments ?? 0);
  // Only the balance between the knobs counts, so 1/1/1 and 2/2/2 are one list.
  const sum = likes + comments;
  return { likes_weight: round(likes / sum), comments_weight: round(comments / sum), freshness: round(Math.max(0, sort.recency ?? 0) / sum) };
}

export function boardRanking(): V3RankingSpec {
  const settings = new Map<string, Record<string, number>>();
  for (const likes of WEIGHT_DETENTS) for (const comments of WEIGHT_DETENTS) for (const recency of RECENCY_WEIGHTS) {
    if (!likes && !comments) continue; // newest first, which the node already keeps
    const setting = boardSetting({ likes, comments, recency });
    settings.set(knobsKey(setting), setting);
  }
  return {
    groups: [getDiscoverGroupId()],
    without: ['ad', 'product'],
    inputs: {
      likes: { total: 'reactions.by_target', where: 'like' },
      dislikes: { total: 'reactions.by_target', where: 'dislike' },
      comments: { total: 'comments.by_post' },
    },
    settings: [...settings.values()],
    score: `likes_weight * ${curve(1, '(likes + dislikes)')} + comments_weight * ${curve(0.5, 'comments')} + freshness * posted`,
  };
}

/** One page of the board, best first. */
export function boardSql(sort: Partial<PowerMeanSortConfig>, limit: number, offset = 0): string {
  const setting = boardSetting(sort);
  const most = limit + offset;
  const top = (knobs: Record<string, number>, score: string) =>
    `SELECT doc_id, author_key, group_id, newest_first, ${score} AS score FROM (SELECT doc_id, author_key, group_id, newest_first, rank ` +
    `FROM posts.hot WHERE knobs = ${sqlList([knobsKey(knobs)])} ORDER BY rank LIMIT ${most})`;
  const allTime = top({ ...setting, freshness: 0 }, `-rank / 1000000000 + ${setting.freshness * Math.log(FLOOR)}`);
  const lists = setting.freshness
    ? `${top(setting, `-rank / 1000000000 - ${setting.freshness} * toUnixTimestamp64Milli(now64(3)) / 86400000`)} UNION ALL ${allTime}`
    : allTime;
  return `SELECT doc_id, author_key, group_id, max(score) AS best FROM (${lists}) GROUP BY doc_id, author_key, group_id, newest_first ` +
    `ORDER BY best DESC, newest_first LIMIT ${limit}${offset ? ` OFFSET ${offset}` : ''}`;
}

const quote = (value: string) => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;
export const sqlList = (values: string[]) => values.map(quote).join(', ');

/** Read through an index, or the plain way when this node cannot yet. */
export function indexed<T>(name: string, fast: () => Promise<T>, plain: () => Promise<T>): Promise<T> {
  const w = getV3Client();
  return w.indexed ? w.indexed(name, fast, plain) : plain();
}

/**
 * Discover posts with these words in the title or caption, newest first, without ads. One
 * read covers every kind: the limit applies to videos, shorts and other posts separately.
 * The word still being typed matches anywhere once it has four letters. Shorter ones must
 * match a whole word.
 */
export function wordsSql(query: string, limit: number): string | null {
  const words = query.toLowerCase().split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean).slice(0, 8);
  if (!words.length) return null;
  const whole = words.at(-1)!.length < 4 ? words : words.slice(0, -1);
  const tests = [
    ...(whole.length ? [`hasAllTokens(text, ${sqlList([whole.join(' ')])})`] : []),
    ...(whole.length < words.length ? [`lowerUTF8(text) LIKE ${sqlList([`%${words.at(-1)}%`])}`] : []),
    "NOT has(tags, 'ad')", "NOT has(tags, 'product')",
  ];
  return `SELECT doc_id, author_key, group_id FROM posts.words WHERE ${tests.join(' AND ')} ` +
    `ORDER BY newest_first LIMIT ${limit} BY has(tags, 'video'), has(tags, 'short')`;
}

export const SOCIAL_INDEX_ENTRIES = [
  { service: 'posts', name: 'hot', label: 'Discover ranking' },
  { service: 'posts', name: 'words', label: 'Post search' },
  { service: 'posts', name: 'by_repost', label: 'Repost counts' },
  { service: 'reactions', name: 'by_target', label: 'Like counts' },
  { service: 'comments', name: 'by_post', label: 'Comment counts' },
  { service: 'profile', name: 'names', label: 'Profile name search' },
] as const;

export type SocialListState = 'ready' | 'building' | 'missing' | 'error';

export interface SocialListStatus {
  service: string;
  name: string;
  label: string;
  status: SocialListState;
}

export interface SocialSpeedStatus {
  /** Built-in fast tables and read-block layout; null on older nodes without /v3/indexes/status. */
  node: V3NodeIndexStatus | null;
  lists: SocialListStatus[];
}

export interface DeclareIndexesResult {
  ok: boolean;
  errors: string[];
}

export function isSpeedStatusBuilding(status: SocialSpeedStatus): boolean {
  const nodeBuilding = status.node ? Object.values(status.node.tables).includes('building') : false;
  return nodeBuilding || status.lists.some((item) => item.status === 'building');
}

export async function readSocialSpeedStatus(): Promise<SocialSpeedStatus> {
  const w = getV3Client();
  const nodePromise: Promise<V3NodeIndexStatus | null> = w.nodeIndexStatus
    ? w.nodeIndexStatus().catch((error) => {
        if (error instanceof Web10Error && (error.status === 404 || error.status === 405)) {
          console.log('[social:indexes] node status unavailable on this node:', error.status);
          return null;
        }
        throw error;
      })
    : Promise.resolve(null);
  const services = [...new Set(SOCIAL_INDEX_ENTRIES.map((entry) => entry.service))];
  const [node, serviceRows] = await Promise.all([
    nodePromise,
    Promise.all(
      services.map(async (service) => {
        try {
          return [service, await w.listIndexes(service)] as const;
        } catch (error) {
          console.error('[social:indexes] list failed:', service, error);
          return [service, null] as const;
        }
      }),
    ),
  ]);
  const byService = new Map(serviceRows);
  const lists: SocialListStatus[] = SOCIAL_INDEX_ENTRIES.map((entry) => {
    const rows = byService.get(entry.service);
    if (!rows) return { ...entry, status: 'error' };
    const found = rows.find((row) => row.name === entry.name);
    if (!found) return { ...entry, status: 'missing' };
    return { ...entry, status: found.status === 'ready' ? 'ready' : 'building' };
  });
  return { node, lists };
}

let declared = '';

/** Called when a node admin opens the app or taps Set up. The node ignores repeats. */
export async function declareSocialIndexes(opts?: { force?: boolean }): Promise<DeclareIndexesResult> {
  const w = getV3Client();
  const token = w.readToken();
  const key = `${token?.provider}/${token?.username}`;
  if (!opts?.force && declared === key) return { ok: true, errors: [] };
  declared = key;
  // The ranking counts the totals above it, so it comes last.
  const all: [string, Record<string, V3IndexSpec | V3RankingSpec>][] = [...Object.entries(SOCIAL_INDEXES), ['posts', { hot: boardRanking() }]];
  const errors: string[] = [];
  for (const [service, indexes] of all) {
    try {
      await w.declareIndexes(service, indexes);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      errors.push(`${service}: ${message}`);
      console.warn('[social:indexes] declare failed; plain queries stay in use:', service, e);
    }
  }
  console.log('[social:indexes] declared', { ok: errors.length === 0, errors });
  return { ok: errors.length === 0, errors };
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
