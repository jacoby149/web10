import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as v3 from '../../data/v3';
import { readDiscoverFeed, resolveDiscoverProfiles, readShortsFeed, readMusicFeed, readFeedPage, readFeedReactions } from '../../data/feed';
import { getFeedGroups } from '../../data/groups';

function mockV3Client() {
  const mock = {
    isSignedIn: vi.fn(() => true),
    signOut: vi.fn(),
    setToken: vi.fn(),
    readToken: vi.fn(() => ({ provider: 'web10.app', username: 'alice' })),
    create: vi.fn(),
    read: vi.fn(),
    readById: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    listMedia: vi.fn(),
    getMyGroups: vi.fn(),
    query: vi.fn(),
    contentViews: vi.fn().mockResolvedValue({}),
    trackContentEvent: vi.fn().mockResolvedValue({ recorded: true }),
  };
  vi.spyOn(v3, 'getV3Client').mockReturnValue(mock as any);
  return mock;
}

describe('feed v3 data layer', () => {
  let mock: ReturnType<typeof mockV3Client>;

  beforeEach(() => {
    mock = mockV3Client();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('readDiscoverFeed (v3: read the discover board, server-side ranking)', () => {
    it.each([1, 10, 100])('uses one personal profile request for %i distinct authors', async (count) => {
      mock.read.mockResolvedValue(Array.from({ length: count }, (_, i) => ({
        doc_id: `p${i}`, author_key: `web10.app/users/u${i}`, body: {}, created_at: '2026-10-01T00:00:00Z',
      })));
      mock.query.mockResolvedValue({ rows: [] });
      expect(await resolveDiscoverProfiles(await readDiscoverFeed(null, count))).toHaveLength(count);
      expect(mock.read).toHaveBeenCalledTimes(1);
      expect(mock.query).toHaveBeenCalledTimes(1);
      expect(mock.query.mock.calls[0][1].groups).toHaveLength(count);
    });

    it.each([true, false])('resolves personal pictures in an optional batch (signed in: %s)', async (signedIn) => {
      mock.readToken.mockReturnValue(signedIn ? { provider: 'web10.app', username: 'alice' } : null as any);
      mock.read.mockResolvedValue(['one', 'two'].map((id) => ({
        doc_id: id, author_key: 'web10.app/users/bob', body: { text: 'Old post' },
        created_at: '2026-10-01T00:00:00Z',
      })));
      let release!: (value: unknown) => void;
      mock.query.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
      let settled = false;
      const pending = readDiscoverFeed(null, 50, undefined, 50, 'video').then(resolveDiscoverProfiles).then((posts) => { settled = true; return posts; });
      await vi.waitFor(() => expect(mock.query).toHaveBeenCalledTimes(1));
      expect(settled).toBe(false);
      expect(mock.read).toHaveBeenCalledWith('posts', expect.objectContaining({ offset: 50, surface: 'video' }));
      expect(mock.query).toHaveBeenCalledWith(expect.stringContaining("IN ('web10.app/users/bob')"), {
        groups: ['web10.app/groups/users/bob/followers'],
        prepare: { face: { bodyField: 'body', mediaField: 'avatar_ref', urlField: 'avatar_url' } },
      });
      release({ rows: [{ author_key: 'web10.app/users/bob', body: { display_name: 'Bob', avatar_ref: 'current' }, avatar_url: 'https://cdn/bob' }] });
      const posts = await pending;
      expect(posts).toHaveLength(2);
      for (const post of posts) expect(post).toMatchObject({ avatar_url: 'https://cdn/bob', profile: { display_name: 'Bob' } });
      expect(mock.listMedia).not.toHaveBeenCalled();
    });

    it.each(['missing', 'failed'])('keeps posts and group faces when personal profiles are %s', async (outcome) => {
      const group = 'web10.app/groups/alice/club';
      mock.read.mockResolvedValue([
        { doc_id: 'p', author_key: 'bob', body: { text: 'personal' }, created_at: '2026-10-01T00:00:00Z' },
        { doc_id: 'g', author_key: group, body: { text: 'group' }, created_at: '2026-10-01T00:00:00Z' },
      ]);
      mock.query.mockImplementation(async (sql: string) => {
        if (sql.includes('FROM profile')) {
          if (outcome === 'failed') throw new Error('offline');
          return { rows: [] };
        }
        return { rows: [{ group_id: group, author_key: 'alice', body: { name: 'Club' }, avatar_url: 'https://cdn/group' }] };
      });
      const posts = await resolveDiscoverProfiles(await readDiscoverFeed());
      expect(posts).toHaveLength(2);
      expect(mock.query.mock.calls.filter(([sql]) => sql.includes('FROM profile'))).toHaveLength(1);
      expect(posts.find((p) => p._id === 'p')?.avatar_url).toBeUndefined();
      expect(posts.find((p) => p._id === 'g')).toMatchObject({ group_identity: { name: 'Club' }, avatar_url: 'https://cdn/group' });
    });

    it('keeps exact same-handle authors separate and preserves ranked order', async () => {
      const keys = ['one.example/users/bob', 'two.example/users/bob'];
      mock.read.mockResolvedValue(keys.map((author_key, i) => ({ doc_id: String(i), author_key, body: {}, created_at: `2026-10-0${i + 1}T00:00:00Z` })));
      mock.query.mockResolvedValue({ rows: keys.map((author_key, i) => ({ author_key, body: { display_name: `Bob ${i}` }, avatar_url: `https://cdn/${i}` })) });
      const sort = { recency: 0.6, likes: 0.6, comments: 0.4, half_life_ms: 86400000, character: 0 };
      const posts = await resolveDiscoverProfiles(await readDiscoverFeed(sort));
      expect(posts.map((p) => p._id)).toEqual(['0', '1']);
      expect(posts.map((p) => p.avatar_url)).toEqual(['https://cdn/0', 'https://cdn/1']);
      expect(mock.query.mock.calls[0][1].groups).toEqual(['one.example/groups/users/bob/followers', 'two.example/groups/users/bob/followers']);
    });

    it('passes a power-mean sort config through to the node', async () => {
      mock.read.mockResolvedValue([]);
      const sort = { recency: 0.6, likes: 0.6, comments: 0.4, half_life_ms: 86400000, character: 0 };

      await readDiscoverFeed(sort, 50);

      expect(mock.read).toHaveBeenCalledWith(
        'posts',
        expect.objectContaining({ groups: ['web10.app/groups/web10/discover'], sort }),
      );
    });

    it('sorts chronologically only when there is no server sort', async () => {
      mock.read.mockResolvedValue([
        { doc_id: 'old', author_key: 'web10.app/users/alice', body: { text: 'old' }, created_at: '2026-07-01T00:00:00Z' },
        { doc_id: 'new', author_key: 'web10.app/users/alice', body: { text: 'new' }, created_at: '2026-07-18T00:00:00Z' },
      ]);

      const posts = await readDiscoverFeed(null, 50);

      expect(posts.map((p) => p._id)).toEqual(['new', 'old']);
    });

    it('omits the tag filter by default (the Discover board read is unchanged)', async () => {
      mock.read.mockResolvedValue([]);

      await readDiscoverFeed(null, 50);

      expect(mock.read).toHaveBeenCalledWith(
        'posts',
        expect.objectContaining({ groups: ['web10.app/groups/web10/discover'] }),
      );
      expect((mock.read.mock.calls[0][1] as Record<string, unknown>).tags).toBeUndefined();
    });

    it('passes a tag filter through to the node (the generic has(tags, …) read)', async () => {
      mock.read.mockResolvedValue([]);

      await readDiscoverFeed(null, 50, ['short']);

      expect(mock.read).toHaveBeenCalledWith(
        'posts',
        expect.objectContaining({ groups: ['web10.app/groups/web10/discover'], tags: ['short'] }),
      );
    });
  });

  describe('readFeedPage (D73: the feed as a query over the engine)', () => {
    // A prepared feed row (the shape the engine returns after the prepare pass).
    function feedRow(overrides: Record<string, unknown> = {}) {
      return {
        doc_id: 'p1',
        author_key: 'web10.app/users/bob',
        body: { text: 'a post', media_refs: [{ read_url: 'https://cdn/m1' }] },
        tags: [],
        created_at: '2026-09-15T12:00:00Z',
        ref_value: '',
        ad_mode: 'none',
        ad_target: '',
        likes: 5,
        comments: 2,
        score: 0.7,
        profile_body: JSON.stringify({ display_name: 'Bob', avatar_ref: 'av1' }),
        avatar_url: 'https://cdn/av1',
        ...overrides,
      };
    }

    beforeEach(async () => {
      // readFeedPage reads the feed groups (followers groups only).
      mock.getMyGroups.mockResolvedValue([
        { group_id: 'web10.app/groups/users/alice/followers', join_policy: 'open', my_role: 'owner', member_count: 1 },
        { group_id: 'web10.app/groups/users/bob/followers', join_policy: 'open', my_role: 'member', member_count: 5 },
      ]);
    });

    it('runs the feed as a w.query with the prepare pass (media + ads + face) + the D86 surface, then reads engagement + reach from the discover group', async () => {
      // The feed query returns the prepared post rows; the follow-up queries
      // (reactions / comments, scoped to the discover group where the
      // engagement docs actually live) return the tallies. View metrics come
      // from the D86 engine's contentViews (not a `views` join).
      mock.query.mockImplementation(async (sql: string) => {
        if (sql.includes('FROM posts p')) return { rows: [feedRow()], count: 1 };
        if (sql.includes('FROM reactions')) return { rows: [{ ref_value: 'p1', like_count: 5, dislike_count: 0 }], count: 1 };
        if (sql.includes('FROM comments')) return { rows: [{ post_id: 'p1', comment_count: 2 }], count: 1 };
        return { rows: [], count: 0 };
      });
      mock.contentViews.mockResolvedValue({ p1: { impressions: 420, reach: 42 } });

      const page = await readFeedPage({ limit: 20 });

      // One feed query + one reactions-count query + one comments-count query
      // (views come from contentReach, not a query).
      expect(mock.query).toHaveBeenCalledTimes(3);
      const [sql, opts] = mock.query.mock.calls[0];
      expect(opts.groups).toEqual(['web10.app/groups/users/alice/followers', 'web10.app/groups/users/bob/followers']);
      // The D86 surface label + content service (the feed-as-query's delivery capture).
      expect(opts.surface).toBe('feed');
      expect(opts.contentService).toBe('posts');
      expect(opts.prepare).toEqual({
        media: true,
        ads: true,
        face: { bodyField: 'profile_body', mediaField: 'avatar_ref', authorColumn: 'author_key', urlField: 'avatar_url' },
      });
      // The query is the feed shape: the posts board + the engagement joins +
      // the profile join + the keyset limit (page + 1). No `views` join — the
      // view count is the D86 engine's reach, not a `views` service.
      expect(sql).toContain('FROM posts p');
      expect(sql).toContain('FROM reactions');
      expect(sql).toContain('FROM comments');
      expect(sql).not.toContain('FROM views');
      expect(sql).toContain('FROM profile');
      expect(sql).toContain('LIMIT 21');
      // The Most recent preset (no knobState) → chronological, cursor on created_at.
      expect(sql).toContain('ORDER BY toUnixTimestamp64Milli(p.created_at) DESC');
      expect(page.posts).toHaveLength(1);
      // The view metrics ride the D86 engine's contentViews (impressions + reach).
      expect(page.posts[0].impressions).toBe(420);
      expect(page.posts[0].reach).toBe(42);
      expect(mock.contentViews).toHaveBeenCalledWith({
        service: 'posts',
        docIds: ['p1'],
        groups: ['web10.app/groups/web10/discover'],
      });
      // The engagement-count queries are scoped to the feed groups + discover
      // (the group the reactions / comments are written to).
      const [, reactionOpts] = mock.query.mock.calls[1];
      expect(reactionOpts.groups).toEqual([
        'web10.app/groups/users/alice/followers',
        'web10.app/groups/users/bob/followers',
        'web10.app/groups/web10/discover',
      ]);
    });

    it('returns prepared Music rows without fetching feed totals or ads', async () => {
      mock.query.mockResolvedValue({ rows: [feedRow({ tags: ['music'] })] });
      const page = await readFeedPage({ tags: ['music'], trackList: true });
      expect(mock.query).toHaveBeenCalledTimes(1);
      expect(mock.query.mock.calls[0][0]).toContain("has(p.tags, 'music')");
      expect(mock.query.mock.calls[0][1].prepare).toMatchObject({ media: true, ads: false });
      expect(mock.contentViews).not.toHaveBeenCalled();
      expect(page.posts[0]).toMatchObject({ _id: 'p1', likes: 5, comments: 2, score: 0.7 });
    });

    it.each(['2026-01-01T00:00:19.123Z', '2025-12-31T19:00:19.123-05:00'])('uses numeric UTC milliseconds for a Newest cursor (%s)', async (created_at) => {
      mock.query.mockResolvedValue({ rows: [] });
      await readFeedPage({ limit: 20, cursor: { created_at } });
      const sql = mock.query.mock.calls[0][0];
      expect(sql).toContain(`toUnixTimestamp64Milli(p.created_at) < ${Date.parse('2026-01-01T00:00:19.123Z')}`);
      expect(sql).not.toContain(`toUnixTimestamp64Milli('${created_at}')`);
      expect(sql).toContain('LIMIT 21');
    });

    it('rejects an invalid Newest timestamp before issuing SQL', async () => {
      mock.query.mockResolvedValue({ rows: [] });
      await expect(readFeedPage({ cursor: { created_at: "not-a-date'" } })).rejects.toThrow('Invalid feed cursor timestamp');
      expect(mock.query).not.toHaveBeenCalled();
    });

    it('maps the prepared rows to PostRecords (counts from the discover group + profile + avatar)', async () => {
      mock.query.mockImplementation(async (sql: string) => {
        if (sql.includes('FROM posts p')) return { rows: [feedRow()], count: 1 };
        if (sql.includes('FROM reactions')) return { rows: [{ ref_value: 'p1', like_count: 5, dislike_count: 1 }], count: 1 };
        if (sql.includes('FROM comments')) return { rows: [{ post_id: 'p1', comment_count: 2 }], count: 1 };
        return { rows: [], count: 0 };
      });

      const page = await readFeedPage({ limit: 20 });

      const post = page.posts[0];
      expect(post._id).toBe('p1');
      // The like / dislike / comment tallies come from the discover-group count
      // queries (the in-query joins are scoped to the follower groups and see
      // nothing), not from the feed row.
      expect(post.likes).toBe(5);
      expect(post.dislikes).toBe(1);
      expect(post.comments).toBe(2);
      expect(post.score).toBe(0.7);
      expect(post.avatar_url).toBe('https://cdn/av1');
      expect(post.profile?.display_name).toBe('Bob');
      expect(post.author_username).toBe('bob');
    });

    it.each([
      { reactionsFail: true, commentsFail: false, empty: false, likes: 5, dislikes: 3, comments: 9 },
      { reactionsFail: false, commentsFail: true, empty: false, likes: 7, dislikes: 4, comments: 2 },
      { reactionsFail: true, commentsFail: true, empty: false, likes: 5, dislikes: 3, comments: 2 },
      { reactionsFail: true, commentsFail: false, empty: true, likes: 5, dislikes: 3, comments: 0 },
      { reactionsFail: false, commentsFail: true, empty: true, likes: 0, dislikes: 0, comments: 2 },
      { reactionsFail: false, commentsFail: false, empty: true, likes: 0, dislikes: 0, comments: 0 },
    ])('preserves only failed service counts ($reactionsFail/$commentsFail), empty=$empty', async ({ reactionsFail, commentsFail, empty, likes, dislikes, comments }) => {
      mock.query.mockImplementation(async (sql: string) => {
        if (sql.includes('FROM posts p')) return { rows: [feedRow({ dislikes: 3 })], count: 1 };
        if (sql.includes('FROM reactions')) {
          if (reactionsFail) throw new Error('reaction counts unavailable');
          return { rows: empty ? [] : [{ ref_value: 'p1', like_count: 7, dislike_count: 4 }] };
        }
        if (commentsFail) throw new Error('comment counts unavailable');
        return { rows: empty ? [] : [{ post_id: 'p1', comment_count: 9 }] };
      });
      mock.contentViews.mockResolvedValue({ p1: { impressions: 420, reach: 42 } });

      const page = await readFeedPage({ limit: 20 });

      expect(page.posts).toHaveLength(1);
      expect(page.posts[0]).toMatchObject({
        _id: 'p1', text: 'a post', likes, dislikes, comments,
        avatar_url: 'https://cdn/av1', impressions: 420, reach: 42,
      });
      expect(page.has_more).toBe(false);
      expect(page.next_cursor).toBeNull();
      expect(mock.query).toHaveBeenCalledTimes(3);
    });

    it('rejects when the primary feed query fails', async () => {
      const error = new Error('feed unavailable');
      mock.query.mockRejectedValue(error);

      await expect(readFeedPage({})).rejects.toBe(error);
      expect(mock.query).toHaveBeenCalledTimes(1);
      expect(mock.contentViews).not.toHaveBeenCalled();
    });

    it('rejects when feed memberships fail', async () => {
      const error = new Error('memberships unavailable');
      mock.getMyGroups.mockRejectedValue(error);

      await expect(readFeedPage({})).rejects.toBe(error);
      expect(mock.query).not.toHaveBeenCalled();
    });

    it('computes has_more from the +1 row and the next cursor on created_at (Newest)', async () => {
      // 21 rows for a limit of 20 → has_more, cursor on the 20th row's created_at.
      const rows = Array.from({ length: 21 }, (_, i) =>
        feedRow({ doc_id: `p${i}`, created_at: `2026-09-15T12:00:${String(i).padStart(2, '0')}Z` }),
      );
      mock.query.mockResolvedValue({ rows, count: 21 });

      const page = await readFeedPage({ limit: 20 });

      expect(page.has_more).toBe(true);
      expect(page.posts).toHaveLength(20);
      expect(page.next_cursor).toEqual({ created_at: '2026-09-15T12:00:19Z' });
    });

    it('returns an empty page when there are no feed groups', async () => {
      mock.getMyGroups.mockResolvedValue([
        { group_id: 'web10.app/groups/web10/discover', join_policy: 'open', my_role: 'member', member_count: 1 },
      ]);
      const page = await readFeedPage({ limit: 20 });
      expect(page).toEqual({ posts: [], has_more: false, next_cursor: null });
      expect(mock.query).not.toHaveBeenCalled();
    });

    it('a tuned (non-Most recent) preset scores on total reactions, not a stale reaction_count column', async () => {
      // Regression: 3.101.0 split the reactions join into like_count / dislike_count
      // but left the power-mean score referencing the old `eng.reaction_count`
      // column. Any preset with a likes weight (e.g. Most liked) emitted a feed
      // query referencing a non-existent column → ClickHouse error → empty feed.
      const captured: string[] = [];
      mock.query.mockImplementation(async (sql: string) => {
        captured.push(sql);
        if (sql.includes('FROM posts p')) return { rows: [feedRow()], count: 1 };
        return { rows: [], count: 0 };
      });

      // "Most liked": recency 0, likes 5, comments 0 → a tuned sort.
      await readFeedPage({
        limit: 20,
        knobState: { recency: 0, likes: 5, comments: 0, halfLife: 5, character: 0 },
      });

      const feedSql = captured.find((s) => s.includes('FROM posts p'))!;
      // The score must use the split columns (total = likes + dislikes), not the
      // pre-split column name that no longer exists in the join.
      expect(feedSql).not.toContain('eng.reaction_count');
      expect(feedSql).toContain('eng.like_count');
      expect(feedSql).toContain('eng.dislike_count');
      // A tuned sort orders by the score, not by created_at.
      expect(feedSql).not.toContain('ORDER BY toUnixTimestamp64Milli(p.created_at) DESC');
    });

    it('counts reposts as posts with repost_of (not type=repost reactions, reposts.md)', async () => {
      const captured: string[] = [];
      mock.query.mockImplementation(async (sql: string) => {
        captured.push(sql);
        if (sql.includes('FROM posts p')) return { rows: [feedRow()], count: 1 };
        return { rows: [], count: 0 };
      });
      await readFeedPage({ limit: 20 });
      const feedSql = captured.find((s) => s.includes('FROM posts p'))!;
      // A repost is a real post doc (reposts.md) — the count is the number of
      // posts whose body.repost_of points at the post, NOT a `type='repost'`
      // reaction (the pre-3.106.0 model). The reactions join keeps like/dislike
      // only.
      expect(feedSql).toContain("JSONExtractString(body, 'repost_of')");
      expect(feedSql).not.toContain("countIf(JSONExtractString(body, 'type') = 'repost')");
      // The repost count column is still selected + coalesced into `reposts`.
      expect(feedSql).toContain('repost_count');
      expect(feedSql).toContain('AS reposts');
    });

    it('excludes ad-tagged posts in the SQL (before the LIMIT), not just after it', async () => {
      // Regression: the feed page is `LIMIT limit+1` newest-first, then
      // `dropAdPosts` strips ad-tagged posts AFTER the limit. When a creator's
      // most-recent posts are all ads (a batch of ads outranks every real post),
      // the whole page is ads → all dropped → an empty feed, even though real
      // posts sit just below the ad block. The ad exclusion must ride in the
      // WHERE clause (before the LIMIT) so the page is filled with real posts.
      const captured: string[] = [];
      mock.query.mockImplementation(async (sql: string) => {
        captured.push(sql);
        if (sql.includes('FROM posts p')) return { rows: [feedRow()], count: 1 };
        return { rows: [], count: 0 };
      });
      await readFeedPage({ limit: 20 });
      const feedSql = captured.find((s) => s.includes('FROM posts p'))!;
      // The ad exclusion is the FIRST WHERE condition (before the cursor
      // condition, before the ORDER BY / LIMIT) — so the page is filled with
      // real posts, not ads that get dropped after the LIMIT.
      expect(feedSql).toContain('WHERE not has(p.tags, \'ad\') AND not has(p.tags, \'product\')');
    });

    it('an all-ad page does not come back empty — real posts below the ad block surface', async () => {
      // The shape of the prod bug: the newest 21 posts are all ads, but real
      // posts exist below them. With the ad exclusion in the SQL, the page
      // returns the real posts (the mock returns them as if the WHERE filtered
      // the ads out) — not an empty page.
      const realPost = feedRow({ doc_id: 'real1', tags: [], created_at: '2026-10-05T17:20:00Z' });
      mock.query.mockImplementation(async (sql: string) => {
        if (sql.includes('FROM posts p')) {
          // The feed query must carry the ad exclusion — assert it, then return
          // the real (non-ad) posts the WHERE would have selected.
          expect(sql).toContain("not has(p.tags, 'ad')");
          return { rows: [realPost], count: 1 };
        }
        return { rows: [], count: 0 };
      });
      const page = await readFeedPage({ limit: 20 });
      expect(page.posts).toHaveLength(1);
      expect(page.posts[0]._id).toBe('real1');
    });

    it('counts comments as the TOTAL (top-level + replies) — keyed on body.post_id, not ref_value (comments.md)', async () => {
      // Regression: a reply's `ref_value` is its parent comment (3.107.0), so
      // a comment count keyed on `ref_value` sees only top-level comments —
      // the badge showed 2 where the thread showed 4. Every comment carries
      // `body.post_id`, so the count keys on that.
      const captured: string[] = [];
      mock.query.mockImplementation(async (sql: string) => {
        captured.push(sql);
        if (sql.includes('FROM posts p')) return { rows: [feedRow()], count: 1 };
        if (sql.includes('FROM reactions')) return { rows: [], count: 0 };
        if (sql.includes('FROM comments')) return { rows: [{ post_id: 'p1', comment_count: 4 }], count: 1 };
        return { rows: [], count: 0 };
      });
      await readFeedPage({ limit: 20 });

      // The in-query join (the ranked-score path) keys on body.post_id.
      const feedSql = captured.find((s) => s.includes('FROM posts p'))!;
      expect(feedSql).toContain("JSONExtractString(body, 'post_id')");
      expect(feedSql).not.toMatch(/FROM comments WHERE ref_value/);
      // The follow-up count query (the discover-group tally) does too.
      const countSql = captured.find((s) => s.includes('FROM comments'))!;
      expect(countSql).toContain("JSONExtractString(body, 'post_id')");
      expect(countSql).not.toMatch(/WHERE ref_value IN/);
      // The total (4 = 2 top-level + 2 replies) lands on the post.
      const page = await readFeedPage({ limit: 20 });
      expect(page.posts[0].comments).toBe(4);
    });
  });

  describe('readShortsFeed (the two-layer filter — shorts.md v1.5)', () => {
    it('feeds the explicit crop to Shorts while ordinary post media keeps the original', async () => {
      const p = discoverPost('paired', ['original', 'crop'], ['short', 'music']);
      serverFilteredRead([{ ...p, body: { ...p.body, short_media_ref: 'crop' } }]);
      mock.listMedia.mockResolvedValue([mediaDoc('crop', 'video/mp4', 606, 1080)]);
      const [ordinary] = await readDiscoverFeed(null);
      expect(ordinary.media_refs).toEqual(['original']);
      const [short] = await readShortsFeed();
      expect(short.post._id).toBe('paired');
      expect(short.media._id).toBe('crop');
      expect(short.post.tags).toEqual(['short', 'music']);
    });

    it('keeps a paired 4:5 portrait source in Shorts while the landscape derivative is primary', async () => {
      const p = discoverPost('paired-portrait', ['landscape-crop', 'portrait'], ['short']);
      serverFilteredRead([{ ...p, body: { ...p.body, short_media_ref: 'portrait', short_media_original: true } }]);
      mock.listMedia.mockResolvedValue([mediaDoc('portrait', 'video/mp4', 800, 1000)]);
      const [short] = await readShortsFeed();
      expect(short.media._id).toBe('portrait');
      expect(short.post.media_refs).toEqual(['landscape-crop']);
    });

    it.each(['unlinked', 'unresolved', 'not 9:16', 'image'])('does not serve a %s paired crop', async reason => {
      const p = discoverPost('bad-pair', reason === 'unlinked' ? ['original'] : ['original', 'crop'], ['short']);
      serverFilteredRead([{ ...p, body: { ...p.body, short_media_ref: 'crop' } }]);
      mock.listMedia.mockResolvedValue(reason === 'unresolved' ? [] : [mediaDoc('crop', reason === 'image' ? 'image/jpeg' : 'video/mp4', reason === 'not 9:16' ? 800 : 720, 1280)]);
      expect(await readShortsFeed()).toEqual([]);
    });
    it.each([true, false])('batches personal display names by exact author (signed in: %s)', async (signedIn) => {
      if (!signedIn) mock.readToken.mockReturnValue(null as any);
      serverFilteredRead([
        discoverPost('p1', ['m1'], ['short'], 'alice'),
        discoverPost('p2', ['m1'], ['short'], 'alice'),
        discoverPost('p3', ['m1'], ['short'], 'bob'),
      ]);
      mock.listMedia.mockResolvedValue([mediaDoc('m1', 'video/mp4', 720, 1280)]);
      mock.query.mockResolvedValue({ rows: [
        { author_key: 'web10.app/users/alice', body: { display_name: 'Alice Example' }, avatar_url: 'https://cdn/alice' },
        { author_key: 'web10.app/users/bob', body: { display_name: 'Bob Example' } },
      ] });
      const shorts = await readShortsFeed();
      expect(shorts.map((s) => s.post.profile?.display_name)).toEqual(['Alice Example', 'Alice Example', 'Bob Example']);
      expect(shorts[0].post.avatar_url).toBe('https://cdn/alice');
      expect(mock.query).toHaveBeenCalledTimes(1);
      expect(mock.query).toHaveBeenCalledWith(expect.stringContaining('FROM profile'), expect.objectContaining({
        groups: ['web10.app/groups/users/alice/followers', 'web10.app/groups/users/bob/followers'],
      }));
      expect(shorts[0].post.author_key).toBe('web10.app/users/alice');
    });

    it.each(['missing', 'failed'])('keeps playable shorts when profile enrichment is %s', async (failure) => {
      serverFilteredRead([discoverPost('p1', ['m1'], ['short'])]);
      mock.listMedia.mockResolvedValue([mediaDoc('m1', 'video/mp4', 720, 1280)]);
      if (failure === 'failed') mock.query.mockRejectedValue(new Error('profile unavailable'));
      else mock.query.mockResolvedValue({ rows: [] });
      const shorts = await readShortsFeed();
      expect(shorts).toHaveLength(1);
      expect(shorts[0].post.author_username).toBe('alice');
    });

    it('preserves the readable group name and exact group author without a personal-profile lookup', async () => {
      const group = 'web10.app/groups/users/alice/new-group-5';
      serverFilteredRead([{ ...discoverPost('p1', ['m1'], ['short']), author_key: group }]);
      mock.listMedia.mockResolvedValue([mediaDoc('m1', 'video/mp4', 720, 1280)]);
      mock.query.mockResolvedValue({ rows: [{ group_id: group, author_key: 'alice', body: { name: 'Century Club Movies' } }] });
      const shorts = await readShortsFeed();
      expect(shorts[0].post.group_identity?.name).toBe('Century Club Movies');
      expect(shorts[0].post.author_key).toBe(group);
      expect(mock.query.mock.calls.every(([sql]) => !sql.includes('FROM profile'))).toBe(true);
    });
    // The filter is two-layered (defense in depth):
    //   1. SERVER — readDiscoverFeed(…, ["short"]) sends has(tags, 'short'), so
    //      the node pulls only tagged shorts (cheap + indexable).
    //   2. RENDER — the gate re-derives 9:16 from the resolved media and drops
    //      fakes (a doc tagged `short` whose media isn't a real vertical video).
    // The mock simulates the server's tag filter so the test drives the real
    // two-layer seam (an untagged 9:16 video is dropped server-side, not by
    // the gate).
    function discoverPost(id: string, mediaRefs: string[], tags: string[], author = 'alice') {
      return {
        doc_id: id,
        author_key: `web10.app/users/${author}`,
        body: { media_refs: mediaRefs, tags },
        created_at: '2026-07-18T00:00:00Z',
      };
    }
    function mediaDoc(id: string, mime: string, width: number, height: number) {
      return { doc_id: id, created_at: '2026-07-18T00:00:00Z', body: { mime_type: mime, width, height } };
    }
    // A `read` mock that honors the server-side tag filter (has(tags, …)): it
    // returns only the seeded posts carrying every requested tag.
    function serverFilteredRead(posts: unknown[]) {
      mock.read.mockImplementation(async (_coll: string, opts: { tags?: string[] }) => {
        const all = posts as { body: { tags: string[] } }[];
        if (!opts.tags?.length) return all;
        return all.filter((p) => opts.tags!.every((t) => p.body.tags.includes(t)));
      });
    }

    it('sends the server-side tag filter (["short"]) so the node pulls only shorts', async () => {
      serverFilteredRead([discoverPost('p1', ['m1'], ['short'])]);
      mock.listMedia.mockResolvedValue([mediaDoc('m1', 'video/mp4', 1080, 1920)]);

      await readShortsFeed(50);

      expect(mock.read).toHaveBeenCalledWith(
        'posts',
        expect.objectContaining({ groups: ['web10.app/groups/web10/discover'], tags: ['short'] }),
      );
    });

    it('the render-time gate still drops fakes among the tagged posts (image / lying ratio / multi-media)', async () => {
      // The server already filtered to `short`-tagged posts (the mock simulates
      // that). The gate re-derives 9:16 from the resolved media and drops the
      // fakes:
      // p1: 9:16 video, tagged short        → SHORT
      // p2: image, tagged short             → NOT (image faked as short)
      // p3: 16:9 video, tagged short        → NOT (lying ratio)
      // p5: 9:16 video + image, tagged      → NOT (a short is a single video)
      serverFilteredRead([
        discoverPost('p1', ['m1'], ['short']),
        discoverPost('p2', ['m2'], ['short']),
        discoverPost('p3', ['m3'], ['short']),
        discoverPost('p5', ['m5', 'm6'], ['short']),
      ]);
      mock.listMedia.mockResolvedValue([
        mediaDoc('m1', 'video/mp4', 1080, 1920), // 9:16 video
        mediaDoc('m2', 'image/jpeg', 1080, 1920), // image (faked short)
        mediaDoc('m3', 'video/mp4', 1920, 1080), // 16:9 video (lying ratio)
        mediaDoc('m5', 'video/mp4', 1080, 1920), // 9:16 video
        mediaDoc('m6', 'image/jpeg', 1080, 1080), // image
      ]);

      const shorts = await readShortsFeed(50);
      const ids = shorts.map((s) => s.post._id).sort();

      expect(ids).toEqual(['p1']);
      // The kept short carries its resolved 9:16 media.
      const p1 = shorts.find((s) => s.post._id === 'p1')!;
      expect(p1.media.mime_type).toBe('video/mp4');
      expect(p1.media.width!).toBeLessThan(p1.media.height!);
    });

    it('an untagged 9:16 video is not a short (the server tag filter is the inclusion rule)', async () => {
      // v1 (client-only) kept an untagged 9:16 video. v1.5 makes the tag the
      // server-side inclusion rule: the node filters it out, so it never
      // reaches the gate. Simulate the server: the tagged read returns only
      // tagged posts — the untagged p4 is absent.
      serverFilteredRead([
        discoverPost('p1', ['m1'], ['short']), // tagged 9:16 → SHORT
        discoverPost('p4', ['m4'], []), // untagged 9:16 → dropped server-side
      ]);
      mock.listMedia.mockResolvedValue([
        mediaDoc('m1', 'video/mp4', 1080, 1920),
        mediaDoc('m4', 'video/mp4', 1080, 1920),
      ]);

      const shorts = await readShortsFeed(50);
      const ids = shorts.map((s) => s.post._id).sort();

      // p4 (untagged) was filtered server-side; only p1 remains.
      expect(ids).toEqual(['p1']);
      // And the read did send the tag filter.
      expect(mock.read).toHaveBeenCalledWith('posts', expect.objectContaining({ tags: ['short'] }));
    });

    it('returns an empty list when no post is a genuine short', async () => {
      serverFilteredRead([
        discoverPost('p1', ['m1'], ['short']), // image faked as short
        discoverPost('p2', [], ['short']), // no media
      ]);
      mock.listMedia.mockResolvedValue([mediaDoc('m1', 'image/png', 800, 600)]);

      const shorts = await readShortsFeed(50);
      expect(shorts).toEqual([]);
    });
  });

  describe('readMusicFeed (the two-layer filter — music.md)', () => {
    it('resolves a group artist name without replacing its exact group identity', async () => {
      const group = 'web10.app/groups/users/alice/new-group-6';
      mock.read.mockResolvedValue([{
        doc_id: 'group-track', author_key: group,
        body: { title: 'Hello from the club', media_refs: ['song'], tags: ['music'] },
        created_at: '2026-11-03T00:00:00Z',
      }]);
      mock.query.mockResolvedValue({ rows: [{ group_id: group, author_key: 'alice', body: { name: 'Century Club Music' } }] });
      mock.listMedia.mockResolvedValue([{ doc_id: 'song', body: { mime_type: 'video/mp4', url: 'https://cdn/song.mp4' } }]);

      const [track] = await readMusicFeed();

      expect(track.post.group_identity?.name).toBe('Century Club Music');
      expect(track.post.author_key).toBe(group);
      expect(track.post.author_username).toBe('new-group-6');
      expect(mock.query).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ groups: [group] }));
    });

    // The filter is two-layered (defense in depth):
    //   1. SERVER — readDiscoverFeed(…, ["music"]) sends has(tags, 'music'), so
    //      the node pulls only tagged tracks (cheap + indexable).
    //   2. RENDER — exactly one resolved audio/video, with optional images.
    function discoverPost(id: string, mediaRefs: string[], tags: string[], author = 'alice') {
      return {
        doc_id: id,
        author_key: `web10.app/users/${author}`,
        body: { media_refs: mediaRefs, tags },
        created_at: '2026-07-18T00:00:00Z',
      };
    }
    function mediaDoc(id: string, mime: string) {
      return { doc_id: id, created_at: '2026-07-18T00:00:00Z', body: { mime_type: mime } };
    }
    function serverFilteredRead(posts: unknown[]) {
      mock.read.mockImplementation(async (_coll: string, opts: { tags?: string[] }) => {
        const all = posts as { body: { tags: string[] } }[];
        if (!opts.tags?.length) return all;
        return all.filter((p) => opts.tags!.every((t) => p.body.tags.includes(t)));
      });
    }

    it('sends the server-side tag filter (["music"]) so the node pulls only tracks', async () => {
      serverFilteredRead([discoverPost('p1', ['m1'], ['music'])]);
      mock.listMedia.mockResolvedValue([mediaDoc('m1', 'audio/mpeg')]);

      await readMusicFeed(50);

      expect(mock.read).toHaveBeenCalledWith(
        'posts',
        expect.objectContaining({ groups: ['web10.app/groups/web10/discover'], tags: ['music'] }),
      );
    });

    it('the render-time gate drops fakes among the tagged posts (image / multi-media)', async () => {
      // p1: audio/mpeg, tagged music       → TRACK
      // p2: video/mp4, tagged music        → TRACK (a video CAN be music)
      // p3: image/jpeg, tagged music       → NOT (image is not music)
      // p4: audio + video, tagged music    → NOT (a track is a single media)
      serverFilteredRead([
        discoverPost('p1', ['m1'], ['music']),
        discoverPost('p2', ['m2'], ['music']),
        discoverPost('p3', ['m3'], ['music']),
        discoverPost('p4', ['m4', 'm5'], ['music']),
      ]);
      mock.listMedia.mockResolvedValue([
        mediaDoc('m1', 'audio/mpeg'),
        mediaDoc('m2', 'video/mp4'),
        mediaDoc('m3', 'image/jpeg'),
        mediaDoc('m4', 'audio/mpeg'),
        mediaDoc('m5', 'video/mp4'),
      ]);

      const tracks = await readMusicFeed(50);
      const ids = tracks.map((t) => t.post._id).sort();

      expect(ids).toEqual(['p1', 'p2']);
      const p1 = tracks.find((t) => t.post._id === 'p1')!;
      expect(p1.media.mime_type).toBe('audio/mpeg');
      const p2 = tracks.find((t) => t.post._id === 'p2')!;
      expect(p2.media.mime_type).toBe('video/mp4');
    });

    it('keeps one playable attachment with supporting images and selects the playable media', async () => {
      serverFilteredRead([
        discoverPost('video', ['cover', 'video'], ['music']),
        discoverPost('audio', ['audio', 'cover', 'photo'], ['music']),
      ]);
      mock.listMedia.mockResolvedValue([
        mediaDoc('cover', 'image/webp'),
        mediaDoc('video', 'video/mp4'),
        mediaDoc('audio', 'audio/mpeg'),
        mediaDoc('photo', 'image/jpeg'),
      ]);

      const tracks = await readMusicFeed(50);
      expect(tracks.map((t) => [t.post._id, t.media._id])).toEqual([
        ['video', 'video'],
        ['audio', 'audio'],
      ]);
    });

    it('rejects ambiguous, unsupported and unresolved supporting attachments', async () => {
      serverFilteredRead([
        discoverPost('two-videos', ['v1', 'v2', 'cover'], ['music']),
        discoverPost('two-audio', ['a1', 'a2', 'cover'], ['music']),
        discoverPost('missing', ['v1', 'missing'], ['music']),
        discoverPost('unsupported', ['v1', 'pdf'], ['music']),
        discoverPost('unknown-type', ['v1', 'unknown'], ['music']),
      ]);
      mock.listMedia.mockResolvedValue([
        mediaDoc('v1', 'video/mp4'),
        mediaDoc('v2', 'video/mp4'),
        mediaDoc('a1', 'audio/mpeg'),
        mediaDoc('a2', 'audio/mpeg'),
        mediaDoc('cover', 'image/webp'),
        mediaDoc('pdf', 'application/pdf'),
        mediaDoc('unknown', ''),
      ]);

      expect(await readMusicFeed(50)).toEqual([]);
    });

    it('an untagged audio post is not a track (the server tag filter is the inclusion rule)', async () => {
      serverFilteredRead([
        discoverPost('p1', ['m1'], ['music']), // tagged audio → TRACK
        discoverPost('p2', ['m2'], []), // untagged audio → dropped server-side
      ]);
      mock.listMedia.mockResolvedValue([
        mediaDoc('m1', 'audio/mpeg'),
        mediaDoc('m2', 'audio/mpeg'),
      ]);

      const tracks = await readMusicFeed(50);
      expect(tracks.map((t) => t.post._id)).toEqual(['p1']);
      expect(mock.read).toHaveBeenCalledWith('posts', expect.objectContaining({ tags: ['music'] }));
    });

    it('returns an empty list when no post is a genuine track', async () => {
      serverFilteredRead([
        discoverPost('p1', ['m1'], ['music']), // image — not a track
        discoverPost('p2', [], ['music']), // no media
      ]);
      mock.listMedia.mockResolvedValue([mediaDoc('m1', 'image/jpeg')]);

      const tracks = await readMusicFeed(50);
      expect(tracks).toEqual([]);
    });
  });

  describe('getFeedGroups (the following feed — followers groups only)', () => {
    it('includes the user own followers group + followed users followers groups', async () => {
      mock.getMyGroups.mockResolvedValue([
        { group_id: 'web10.app/groups/web10/discover', join_policy: 'open', my_role: 'member', member_count: 100 },
        { group_id: 'web10.app/groups/users/alice/followers', join_policy: 'open', my_role: 'owner', member_count: 10 },
        { group_id: 'web10.app/groups/users/bob/followers', join_policy: 'open', my_role: 'member', member_count: 50 },
        { group_id: 'web10.app/groups/users/carol/followers', join_policy: 'open', my_role: 'member', member_count: 30 },
      ]);
      const feedGroups = await getFeedGroups();
      expect(feedGroups).toContain('web10.app/groups/users/alice/followers');
      expect(feedGroups).toContain('web10.app/groups/users/bob/followers');
      expect(feedGroups).toContain('web10.app/groups/users/carol/followers');
      // Discover is not a feed group
      expect(feedGroups).not.toContain('web10.app/groups/web10/discover');
      expect(feedGroups).toHaveLength(3);
    });

    it('excludes DM groups, community groups, close-friends, and app-storage groups', async () => {
      mock.getMyGroups.mockResolvedValue([
        { group_id: 'web10.app/groups/web10/discover', join_policy: 'open', my_role: 'member', member_count: 100 },
        { group_id: 'web10.app/groups/users/alice/followers', join_policy: 'open', my_role: 'owner', member_count: 10 },
        // DM group (the message thread) — NOT a feed group
        { group_id: 'web10.app/groups/users/alice/dm-bob', join_policy: 'invite_only', my_role: 'member', member_count: 2 },
        // Community group — NOT a feed group (surfaces in the Groups screen)
        { group_id: 'web10.app/groups/users/bob/chess-club', join_policy: 'request', my_role: 'member', member_count: 42 },
        // Close-friends group — NOT a feed group
        { group_id: 'web10.app/groups/users/alice/close-friends', join_policy: 'request', my_role: 'owner', member_count: 5 },
        // App-storage group (media/notes/sharing) — NOT a feed group
        { group_id: 'web10.app/groups/users/alice/media-alice', join_policy: 'invite_only', my_role: 'owner', member_count: 1 },
      ]);
      const feedGroups = await getFeedGroups();
      // Only the followers group survives
      expect(feedGroups).toEqual(['web10.app/groups/users/alice/followers']);
      expect(feedGroups).not.toContain('web10.app/groups/users/alice/dm-bob');
      expect(feedGroups).not.toContain('web10.app/groups/users/bob/chess-club');
      expect(feedGroups).not.toContain('web10.app/groups/users/alice/close-friends');
      expect(feedGroups).not.toContain('web10.app/groups/users/alice/media-alice');
    });
  });

  describe('readFeedReactions (the reader\'s own like/dislike — the feed\'s initial-state load)', () => {
    // The mock token is alice (see mockV3Client). A reaction doc's author_key
    // is the bare username; only alice's docs count as "mine".
    function reactionDoc(id: string, author: string, type: string, ref: string) {
      return { doc_id: id, author_key: `web10.app/users/${author}`, body: { type, target_id: ref }, ref_value: ref };
    }

    it('returns the reader\'s own liked/disliked posts, ignoring other users\' reactions', async () => {
      // getFeedGroups reads the followers groups off getMyGroups.
      mock.getMyGroups.mockResolvedValue([
        { group_id: 'web10.app/groups/users/alice/followers', join_policy: 'open', my_role: 'owner', member_count: 10 },
        { group_id: 'web10.app/groups/users/bob/followers', join_policy: 'open', my_role: 'member', member_count: 50 },
      ]);
      // Two reads: (1) the batched reactions ref read, (2) the reader's own
      // posts (to find their reposts — a repost is a post, reposts.md). The
      // mock routes by service.
      mock.read.mockImplementation(async (service: string) => {
        if (service === 'reactions') {
          return [
            reactionDoc('r1', 'alice', 'like', 'p1'),    // mine → liked p1
            reactionDoc('r2', 'alice', 'dislike', 'p2'), // mine → disliked p2
            reactionDoc('r3', 'bob', 'like', 'p1'),      // not mine → ignored
            reactionDoc('r4', 'bob', 'like', 'p3'),      // not mine → ignored
          ];
        }
        // posts — alice's own posts (no reposts in this case).
        return [];
      });

      const { liked, disliked, reposted } = await readFeedReactions(['p1', 'p2', 'p3']);

      expect(liked).toEqual({ p1: true });
      expect(disliked).toEqual({ p2: true });
      expect(reposted).toEqual({});
      // The reactions read is scoped to the feed (followers) groups, batched over the post ids.
      expect(mock.read).toHaveBeenCalledWith(
        'reactions',
        expect.objectContaining({ groups: expect.any(Array), ref: ['p1', 'p2', 'p3'] }),
      );
    });

    it('marks a post as reposted when the reader has a repost post for it (reposts.md)', async () => {
      mock.getMyGroups.mockResolvedValue([
        { group_id: 'web10.app/groups/users/alice/followers', join_policy: 'open', my_role: 'owner', member_count: 10 },
      ]);
      mock.read.mockImplementation(async (service: string) => {
        if (service === 'reactions') return [];
        // posts — alice's own posts, one of which is a repost of p9.
        return [
          { doc_id: 'my1', author_key: 'web10.app/users/alice', body: { text: 'normal' } },
          { doc_id: 'my2', author_key: 'web10.app/users/alice', body: { text: 'quote', repost_of: 'p9' } },
        ];
      });

      const { reposted } = await readFeedReactions(['p9']);
      // The reader's repost post (repost_of: 'p9') marks p9 as reposted.
      expect(reposted).toEqual({ p9: true });
    });

    it('returns empty maps when there are no posts', async () => {
      const { liked, disliked } = await readFeedReactions([]);
      expect(liked).toEqual({});
      expect(disliked).toEqual({});
      expect(mock.read).not.toHaveBeenCalled();
    });

    it('returns empty maps when signed out (no token)', async () => {
      mock.readToken.mockReturnValue(null);
      const { liked, disliked } = await readFeedReactions(['p1']);
      expect(liked).toEqual({});
      expect(disliked).toEqual({});
      expect(mock.read).not.toHaveBeenCalled();
    });

    it('degrades to empty maps when memberships fail', async () => {
      mock.getMyGroups.mockRejectedValue(new Error('memberships unavailable'));

      await expect(readFeedReactions(['p1'])).resolves.toEqual({ liked: {}, disliked: {}, reposted: {} });
      expect(mock.read).not.toHaveBeenCalled();
    });

    it('degrades to empty maps on a read failure (never throws)', async () => {
      mock.getMyGroups.mockResolvedValue([
        { group_id: 'web10.app/groups/users/alice/followers', join_policy: 'open', my_role: 'owner', member_count: 10 },
      ]);
      mock.read.mockRejectedValue(new Error('boom'));
      const { liked, disliked } = await readFeedReactions(['p1']);
      expect(liked).toEqual({});
      expect(disliked).toEqual({});
    });
  });

  describe('readById (v3: read single document)', () => {
    it('reads a document by ID', async () => {
      const doc = { doc_id: 'p1', body: { text: 'hello' } };
      mock.readById.mockResolvedValue(doc);
      const result = await mock.readById('p1', 'posts');
      expect(result).toEqual(doc);
    });
  });

  describe('create (v3: create document with groups)', () => {
    it('creates a document with group attachments', async () => {
      const doc = { doc_id: 'p1', body: { text: 'hello' }, groups: ['g1'] };
      mock.create.mockResolvedValue(doc);
      const result = await mock.create('posts', { text: 'hello' }, { groups: ['g1'] });
      expect(result).toEqual(doc);
    });
  });
});
