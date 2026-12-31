import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { knobsKey, Web10Error } from 'web10-npm';
import { knobStateToSort } from '../../lib/powerMean';
import * as v3 from '../../data/v3';
import { buildIndexedPosts, readDiscoverFeed, readFeedPage } from '../../data/feed';
import { boardKey, boardRanking, declareSocialIndexes, SOCIAL_INDEXES } from '../../data/indexed';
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

  it('reads Discover from the list for its knobs, and scores tags on the spot', async () => {
    const w = client(async () => ({ rows: [doc('p1')] }));
    await readDiscoverFeed(balanced, 50, undefined, 50, 'discover');
    const [sql, options] = w.query.mock.calls[0];
    expect(sql).toBe(`SELECT doc_id, author_key, group_id FROM posts.hot WHERE knobs = '${boardKey(balanced)}' ORDER BY rank LIMIT 50 OFFSET 50`);
    expect(options).toMatchObject({ groups: [getDiscoverGroupId()], surface: 'discover', prepare: { documents: true } });
    await readDiscoverFeed(balanced, 50, ['short']);
    expect(w.query.mock.calls.some(([q]) => q.includes("has(p.tags, 'short')"))).toBe(true);
  });

  it('has a list for every position of the mixer', () => {
    const kept = new Set(boardRanking().spec.settings.map(knobsKey));
    for (let recency = 0; recency < 6; recency++) for (let likes = 0; likes < 6; likes++) for (let comments = 0; comments < 6; comments++) {
      const sort = knobStateToSort({ recency, likes, comments, halfLife: 3, character: 3 });
      if (sort) expect(kept).toContain(boardKey(sort));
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
    await declareSocialIndexes();
    await declareSocialIndexes();
    expect(w.declareIndexes).toHaveBeenCalledTimes(Object.keys(SOCIAL_INDEXES).length + 1);
    expect(Object.keys(w.declareIndexes.mock.calls.at(-1)![1])).toEqual(['hot']);
  });
});
