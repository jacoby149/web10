import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { knobsKey, MAX_RANKING_SETTINGS, Web10Error } from 'web10-npm';
import { knobStateToSort, scorePost as scoreSocial } from '../../lib/powerMean';
import * as v3 from '../../data/v3';
import { buildIndexedPosts, readDiscoverFeed, readFeedPage } from '../../data/feed';
import { boardRanking, boardSql, declareSocialIndexes, isSpeedStatusBuilding, readSocialSpeedStatus, SOCIAL_INDEXES } from '../../data/indexed';
import { getDiscoverGroupId } from '../../data/groups';
import { engagementQueries } from '../helpers/engagementQueries';

const followers = (name: string) => `web10.app/groups/users/${name}/followers`;
const balanced = { recency: 2, likes: 0.6, comments: 0.4, half_life_ms: 86400000, character: 0 };

function client(answer: (sql: string) => Promise<{ rows: Record<string, unknown>[] }>) {
  const misses = new Set<string>();
  const w = {
    readToken: () => ({ username: 'alice', provider: 'web10.app' }),
    getMyGroups: vi.fn().mockResolvedValue([{ group_id: followers('bob') }]),
    query: vi.fn((sql: string, _options?: Record<string, unknown>) => answer(sql)),
    read: vi.fn().mockResolvedValue([]),
    contentViews: vi.fn().mockResolvedValue({}),
    declareIndexes: vi.fn().mockResolvedValue([]),
    indexed: async (name: string, fast: () => Promise<unknown>, plain: () => Promise<unknown>) => {
      if (misses.has(name)) return plain();
      try { return await fast(); } catch (e) {
        if (!(e instanceof Web10Error)) throw e;
        misses.add(name);
        return plain();
      }
    },
  };
  vi.spyOn(v3, 'getV3Client').mockReturnValue(w as never);
  return w;
}

const doc = (id: string) => ({ doc_id: id, author_key: 'bob', group_id: followers('bob'), body: { text: id }, tags: [], created_at: '2026-12-01T00:00:00Z', score: 0.5 });

describe('Social on the public indexes', () => {
  beforeEach(() => { vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('picks the newest feed page from the index, then counts only that page', async () => {
    const counts = engagementQueries({ likes: { p1: 260000 }, comments: { p1: 7 } });
    const w = client(async (sql) => sql.includes('posts.newest') ? { rows: [doc('p1')] }
      : sql.includes('FROM profile') ? { rows: [{ author_key: 'bob', body: { display_name: 'Bob' }, avatar_url: 'https://x/bob.png' }] } : counts(sql));
    const page = await readFeedPage({ limit: 20 });
    expect(page.posts[0]).toMatchObject({ _id: 'p1', likes: 260000, comments: 7, avatar_url: 'https://x/bob.png' });
    expect(page.posts[0].profile).toMatchObject({ display_name: 'Bob' });
    const [sql, options] = w.query.mock.calls[0];
    expect(sql).toMatch(/ORDER BY p\.newest_first LIMIT 21$/);
    expect(sql).not.toContain('totals');
    expect(options).toMatchObject({ groups: [followers('bob')], surface: 'feed', contentService: 'posts', prepare: { documents: true, media: true, ads: true } });
  });

  it('reads Discover from the lists for its knobs, and scores tags on the spot', async () => {
    const w = client(async () => ({ rows: [doc('p1')] }));
    await readDiscoverFeed(balanced, 50, undefined, 50, 'discover');
    const [sql, options] = w.query.mock.calls[0];
    expect(sql).toContain(`'{"comments_weight":0.4,"freshness":2,"likes_weight":0.6}' ORDER BY rank LIMIT 100`);
    expect(sql).toContain(`'{"comments_weight":0.4,"freshness":0,"likes_weight":0.6}' ORDER BY rank LIMIT 100`);
    expect(sql).toMatch(/LIMIT 50 OFFSET 50$/);
    expect(options).toMatchObject({ groups: [getDiscoverGroupId()], surface: 'discover', prepare: { documents: true } });
    await readDiscoverFeed(balanced, 50, ['short']);
    expect(w.query.mock.calls.some(([q]) => q.includes("has(p.tags, 'short')"))).toBe(true);
  });

  it('has the lists for every position of the mixer', () => {
    const spec = boardRanking();
    const kept = new Set(spec.settings.map(knobsKey));
    expect(kept.size).toBeLessThanOrEqual(MAX_RANKING_SETTINGS);
    for (let recency = 0; recency < 6; recency++) for (let likes = 0; likes < 6; likes++) for (let comments = 0; comments < 6; comments++) {
      const sort = knobStateToSort({ recency, likes, comments, halfLife: 3, character: 3 });
      if (sort) for (const [, key] of boardSql(sort, 50).matchAll(/knobs = '([^']+)'/g)) expect(kept).toContain(key);
    }
  });

  it('merges the two lists into exactly the order the knobs always gave', () => {
    const DAY = 86_400_000, now = Date.parse('2026-12-31T00:00:00Z');
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const posts = Array.from({ length: 400 }, () => ({
      likes: Math.floor(10 ** (random() * 4)) - 1, comments: Math.floor(10 ** (random() * 3)) - 1, ageMs: random() * (random() < 0.5 ? 3 : 900) * DAY, reposts: 0,
    }));
    const curve = (k: number, n: number) => Math.log(Math.max(0.05, (k * Math.log1p(n)) / (1 + k * Math.log1p(n))));
    // The page's own two lists, as the node would store them.
    const stored = (p: typeof posts[0], k: Record<string, number>) =>
      k.likes_weight * curve(1, p.likes) + k.comments_weight * curve(0.5, p.comments) + k.freshness * (now - p.ageMs) / DAY;
    for (const [recency, likes, comments] of [[3, 3, 2], [5, 1, 1], [1, 5, 0], [2, 0, 4], [0, 3, 3], [4, 5, 5]]) {
      const state = { recency, likes, comments, halfLife: 3, character: 3 };
      const [fresh, all = fresh] = [...boardSql(knobStateToSort(state)!, 50).matchAll(/knobs = '([^']+)'/g)].map(([, key]) => JSON.parse(key));
      const top = (k: Record<string, number>, value: (p: typeof posts[0]) => number) =>
        [...posts].sort((a, b) => stored(b, k) - stored(a, k)).slice(0, 50).map((p) => [p, value(p)] as const);
      const best = new Map<typeof posts[0], number>();
      for (const [p, score] of [...top(fresh, (p) => stored(p, fresh) - fresh.freshness * now / DAY), ...top(all, (p) => stored(p, all) + fresh.freshness * Math.log(0.05))]) {
        best.set(p, Math.max(best.get(p) ?? -Infinity, score));
      }
      const got = [...best].sort((a, b) => b[1] - a[1]).slice(0, 50).map(([p]) => scoreSocial(p, state));
      const want = posts.map((p) => scoreSocial(p, state)).sort((a, b) => b - a).slice(0, 50);
      got.forEach((score, n) => expect(score).toBeCloseTo(want[n], 9));
    }
  });

  it('ranks with discover totals but leaves discover posts out of the following feed', async () => {
    const w = client(async () => ({ rows: [] }));
    await readFeedPage({ knobState: { recency: 3, likes: 3, comments: 2, halfLife: 3, character: 2 } });
    const [sql, options] = w.query.mock.calls[0];
    expect(options?.groups).toEqual([followers('bob'), getDiscoverGroupId()]);
    expect(sql).toContain(`p.group_id != '${getDiscoverGroupId()}'`);
    expect(sql).toContain('reactions.by_target_totals');
  });

  it('uses the old queries on a node without the index, and asks for it once', async () => {
    const w = client(async (sql) => {
      if (/posts\.newest|_totals/.test(sql)) throw new Web10Error('still building', 409);
      return { rows: [] };
    });
    await readFeedPage({});
    await readFeedPage({});
    const sent = w.query.mock.calls.map(([sql]) => sql);
    expect(sent.filter((sql) => sql.includes('posts.newest'))).toHaveLength(1);
    expect(sent.filter((sql) => sql.includes('FROM posts p LEFT JOIN'))).toHaveLength(2);
  });

  it('ranks Discover in one query and falls back to the ranked read', async () => {
    const fast = client(async () => ({ rows: [doc('p1')] }));
    expect((await readDiscoverFeed(balanced, 50, undefined, 100, 'discover')).map((p) => p._id)).toEqual(['p1']);
    expect(fast.query.mock.calls[0][0]).toMatch(/LIMIT 50 OFFSET 100$/);
    expect(fast.read).not.toHaveBeenCalled();
    const old = client(async () => { throw new Web10Error('unknown table', 403); });
    await readDiscoverFeed(balanced, 50);
    expect(old.read).toHaveBeenCalledWith('posts', expect.objectContaining({ sort: balanced, limit: 50 }));
  });

  it('pages without repeating, and refuses a broken cursor', () => {
    expect(buildIndexedPosts({ sort: null, limit: 5, cursor: { created_at: '1970-01-01T00:00:09Z' } })).toContain('p.newest_first > -9000');
    expect(buildIndexedPosts({ sort: balanced, limit: 5, cursor: { score: 0.25 } })).toMatch(/\) < 0\.25 ORDER BY/);
    expect(buildIndexedPosts({ sort: null, limit: 5, stable: true, cursor: { created_at: '1970-01-01T00:00:09Z', author_key: "o'b", doc_id: 'd' } }))
      .toContain("tuple(-p.newest_first, p.author_key, p.doc_id) < tuple(9000, 'o''b', 'd')");
    expect(() => buildIndexedPosts({ sort: null, limit: 5, cursor: { created_at: 'nonsense' } })).toThrow();
    expect(() => buildIndexedPosts({ sort: { ...balanced, likes: NaN }, limit: 5 })).toThrow();
  });

  it('declares its indexes once per admin, and survives a refusal', async () => {
    const w = client(async () => ({ rows: [] }));
    w.declareIndexes.mockRejectedValueOnce(new Web10Error('NOT_ADMIN', 401));
    const first = await declareSocialIndexes();
    const second = await declareSocialIndexes();
    expect(first.ok).toBe(false);
    expect(first.errors.length).toBe(1);
    expect(second.ok).toBe(true);
    expect(w.declareIndexes).toHaveBeenCalledTimes(Object.keys(SOCIAL_INDEXES).length + 1);
    expect(Object.keys(w.declareIndexes.mock.calls.at(-1)![1])).toEqual(['hot']);
    await declareSocialIndexes({ force: true });
    expect(w.declareIndexes).toHaveBeenCalledTimes(2 * (Object.keys(SOCIAL_INDEXES).length + 1));
  });

  it('reads speed status and degrades gracefully on older nodes without /v3/indexes/status', async () => {
    const w = client(async () => ({ rows: [] }));
    const nodeStatus = {
      enabled: true,
      tables: { builtin: 'ready', memberships: 'ready', event_totals: 'building', group_sizes: 'ready' },
      blocks: { documents: { status: 'done', rows_per_block: 256 }, doc_groups: { status: 'old', rows_per_block: 8192 } },
    };
    const listIndexes = vi.fn(async (service: string) => {
      if (service === 'posts') return [{ name: 'hot', status: 'building', builtin: false }, { name: 'words', status: 'ready', builtin: false }];
      if (service === 'reactions') return [{ name: 'by_target', status: 'ready', builtin: false }];
      if (service === 'comments') return [];
      return [{ name: 'names', status: 'ready', builtin: false }];
    });
    Object.assign(w, { nodeIndexStatus: vi.fn().mockResolvedValue(nodeStatus), listIndexes });
    const status = await readSocialSpeedStatus();
    expect(status.node).toEqual(nodeStatus);
    expect(status.lists.find((l) => l.name === 'hot')?.status).toBe('building');
    expect(status.lists.find((l) => l.name === 'by_repost')?.status).toBe('missing');
    expect(status.lists.find((l) => l.name === 'by_post')?.status).toBe('missing');
    expect(status.lists.find((l) => l.name === 'names')?.status).toBe('ready');
    expect(isSpeedStatusBuilding(status)).toBe(true);

    (w as unknown as { nodeIndexStatus: ReturnType<typeof vi.fn> }).nodeIndexStatus.mockRejectedValueOnce(new Web10Error('Not Found', 404));
    const oldNode = await readSocialSpeedStatus();
    expect(oldNode.node).toBeNull();
    expect(oldNode.lists).toHaveLength(6);
  });
});
