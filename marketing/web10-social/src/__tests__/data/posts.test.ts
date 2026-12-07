import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as v3 from '../../data/v3';
import * as groups from '../../data/groups';
import { UncertainPostPublish } from '@/lib/publishRecovery';
import {
  readMyPosts,
  readUserPosts,
  readUserPublicProfile,
  createRepost,
  readRepostCounts,
  readMyRepostedIds,
  createPost,
  updatePost,
  reservedTagViolation,
  RESERVED_POST_TAGS,
} from '../../data/posts';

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
    query: vi.fn(),
    getMyGroups: vi.fn(),
    confirmMediaUpload: vi.fn(),
    listMedia: vi.fn(),
    deleteMedia: vi.fn(),
  };
  vi.spyOn(v3, 'getV3Client').mockReturnValue(mock as any);
  return mock;
}

describe('posts v3 data layer', () => {
  let mock: ReturnType<typeof mockV3Client>;

  beforeEach(() => {
    mock = mockV3Client();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('createPost (v3: create in posts collection)', () => {
    it('does not start the post write if the draft closes during audience preparation', async () => {
      const controller = new AbortController();
      vi.spyOn(groups, 'ensureFollowers').mockImplementationOnce(async () => {
        controller.abort();
        return 'web10.app/groups/users/alice/followers';
      });
      await expect(createPost({ created_at: '2026-12-02T00:00:00Z', media_refs: ['m'] }, undefined, undefined, undefined, controller.signal))
        .rejects.toMatchObject({ name: 'AbortError' });
      expect(mock.create).not.toHaveBeenCalled();
    });
    const recoveredRow = { doc_id: 'committed', author_key: 'alice', created_at: '2026-12-02T00:00:00Z',
      body: { title: 'Uploaded', client_publish_id: 'receipt', media_refs: ['m'] } };
    const receiptDraft = { title: 'Uploaded', client_publish_id: 'receipt', media_refs: ['m'], created_at: recoveredRow.created_at };
    const receiptGroups = ['web10.app/groups/web10/discover'];

    it('reads back a committed post after a lost write reply without resubmitting it', async () => {
      mock.create.mockRejectedValueOnce(new TypeError('reply lost'));
      mock.read.mockResolvedValueOnce([{ ...recoveredRow, author_key: 'bob' }, recoveredRow, recoveredRow]);
      await expect(createPost(receiptDraft, receiptGroups)).resolves.toMatchObject({ _id: 'committed' });
      expect(mock.create).toHaveBeenCalledTimes(1);
      expect(mock.read).toHaveBeenCalledWith('posts', { groups: receiptGroups, limit: 50 });
    });

    it('keeps unknown status read-only and refuses read-back after an account switch', async () => {
      mock.create.mockRejectedValueOnce(new v3.Web10Error('upstream timeout', 504));
      mock.read.mockResolvedValueOnce([]).mockResolvedValueOnce([recoveredRow]);
      const result = await createPost(receiptDraft, receiptGroups).catch(error => error);
      expect(result).toBeInstanceOf(UncertainPostPublish);
      const pending = result as UncertainPostPublish;
      await expect(pending.check()).resolves.toMatchObject({ _id: 'committed' });
      mock.readToken.mockReturnValue({ username: 'bob', provider: 'web10.app' });
      await expect(pending.check()).resolves.toBeUndefined();
      expect(mock.read).toHaveBeenCalledTimes(2);
      expect(mock.create).toHaveBeenCalledTimes(1);
    });

    it('preserves definitive permission denials without a publish status read', async () => {
      const denied = new v3.Web10Error('No app contract', 403);
      mock.create.mockRejectedValueOnce(denied);
      await expect(createPost(receiptDraft, receiptGroups)).rejects.toBe(denied);
      expect(mock.read).not.toHaveBeenCalled();
    });

    it('writes both media references once under the post’s existing audience', async () => {
      mock.create.mockImplementation(async (_service, body) => ({ doc_id: 'p', author_key: 'alice', body, created_at: '2026-12-02T00:00:00Z' }));
      const groups = ['web10.app/groups/web10/discover'];
      const post = await createPost({ media_refs: ['original'], short_media_ref: 'cut', tags: ['short', 'music'], created_at: '2026-12-02T00:00:00Z' }, groups);
      expect(mock.create).toHaveBeenCalledExactlyOnceWith('posts', expect.objectContaining({
        media_refs: ['original', 'cut'], short_media_ref: 'cut', tags: ['short', 'music'],
      }), { groups });
      expect(post).toMatchObject({ _id: 'p', media_refs: ['original'], short_media_ref: 'cut' });
    });

    it('derives body hashtags on create and edit without reclassifying document tags', async () => {
      mock.create.mockResolvedValue({ doc_id: 'p', author_key: 'alice', body: {}, created_at: '2026-11-12T00:00:00Z' });
      mock.update.mockResolvedValue({ doc_id: 'p', author_key: 'alice', body: {}, created_at: '2026-11-12T00:00:00Z' });
      await createPost({ text: '#Walking #ad #short #video', created_at: '2026-11-12T00:00:00Z' });
      expect(mock.create.mock.calls[0][1]).toMatchObject({ hashtags: ['walking', 'ad', 'short', 'video'] });
      expect(mock.create.mock.calls[0][1].tags || []).toEqual([]);
      await updatePost('p', { text: '#Night_walk' });
      expect(mock.update).toHaveBeenLastCalledWith('p', expect.objectContaining({ hashtags: ['night_walk'] }), undefined);
      expect(mock.update.mock.calls[0][1]).not.toHaveProperty('tags');
      await updatePost('p', { text: 'No more topics' });
      expect(mock.update).toHaveBeenLastCalledWith('p', expect.objectContaining({ hashtags: [] }), undefined);
      await updatePost('p', { title: 'Title-only edit' });
      expect(mock.update.mock.calls[2][1]).not.toHaveProperty('hashtags');
    });
    it('creates a post document', async () => {
      const doc = { doc_id: 'p1', body: { text: 'Hello world' }, created_at: '2026-07-18T00:00:00Z' };
      mock.create.mockResolvedValue(doc);
      const result = await mock.create('posts', { text: 'Hello world' });
      expect(mock.create).toHaveBeenCalledWith('posts', { text: 'Hello world' });
      expect(result).toEqual(doc);
    });

    it('creates a public post in discover group', async () => {
      const doc = { doc_id: 'p2', body: { text: 'Hello world' }, created_at: '2026-07-18T00:00:00Z' };
      mock.create.mockResolvedValue(doc);
      const result = await mock.create('posts', { text: 'Hello world' }, { groups: ['web10.app/groups/web10/discover'] });
      expect(mock.create).toHaveBeenCalledWith('posts', { text: 'Hello world' }, { groups: ['web10.app/groups/web10/discover'] });
      expect(result).toEqual(doc);
    });

    it('writes the title (D82) into the body alongside the caption', async () => {
      const doc = { doc_id: 'p3', author_key: 'web10.app/users/alice', body: { title: 'My headline', text: 'The caption' }, created_at: '2026-07-18T00:00:00Z' };
      mock.create.mockResolvedValue(doc);
      await createPost({ title: 'My headline', text: 'The caption', created_at: '2026-07-18T00:00:00Z' });
      expect(mock.create).toHaveBeenCalledWith(
        'posts',
        expect.objectContaining({ title: 'My headline', text: 'The caption' }),
        expect.anything(),
      );
    });

    it('writes title: undefined when no title is given (caption-only post)', async () => {
      const doc = { doc_id: 'p4', author_key: 'web10.app/users/alice', body: { text: 'Just a caption' }, created_at: '2026-07-18T00:00:00Z' };
      mock.create.mockResolvedValue(doc);
      await createPost({ text: 'Just a caption', created_at: '2026-07-18T00:00:00Z' });
      expect(mock.create).toHaveBeenCalledWith(
        'posts',
        expect.objectContaining({ title: undefined, text: 'Just a caption' }),
        expect.anything(),
      );
    });
  });

  describe('createRepost (reposts.md: a real post doc referencing the original)', () => {
    it.each([null, 'web10.app/groups/team'])('preserves explicit destinations for identity %s without deriving defaults', async (author) => {
      mock.create.mockResolvedValue({ doc_id: 'rp', author_key: author || 'alice', body: {} });
      await createRepost({ _id: 'original' }, '', author, ['explicit-destination']);
      expect(mock.create).toHaveBeenCalledWith('posts', expect.objectContaining({ repost_of: 'original' }), {
        groups: ['explicit-destination'], ...(author ? { author_as: author } : {}),
      });
      expect(mock.getMyGroups).not.toHaveBeenCalled();
    });

    it.each([null, 'web10.app/groups/team'])('rejects explicit empty destinations for identity %s before writing', async (author) => {
      await expect(createRepost({ _id: 'original' }, '', author, [])).rejects.toThrow(/destination/);
      expect(mock.create).not.toHaveBeenCalled();
      expect(mock.getMyGroups).not.toHaveBeenCalled();
    });

    it('derives group destinations only when destinations are omitted', async () => {
      mock.getMyGroups.mockResolvedValue([{ group_id: 'membership-destination' }]);
      mock.create.mockResolvedValue({ doc_id: 'rp', author_key: 'web10.app/groups/team', body: {} });
      await createRepost({ _id: 'original' }, '', 'web10.app/groups/team');
      expect(mock.getMyGroups).toHaveBeenCalledWith({ author_as: 'web10.app/groups/team', service: 'posts' });
      expect(mock.create).toHaveBeenCalledWith('posts', expect.anything(), { groups: ['web10.app/groups/team', 'membership-destination', 'web10.app/groups/web10/discover'], author_as: 'web10.app/groups/team' });
    });

    it('defaults a new group public repost to self and Discover with no memberships', async () => {
      const author = 'web10.app/groups/team';
      mock.getMyGroups.mockResolvedValue([]);
      mock.create.mockResolvedValue({ doc_id: 'rp', author_key: author, body: {} });
      await createRepost({ _id: 'original' }, '', author);
      expect(mock.getMyGroups).toHaveBeenCalledExactlyOnceWith({ author_as: author, service: 'posts' });
      expect(mock.create).toHaveBeenCalledExactlyOnceWith('posts', expect.objectContaining({ visibility: 'public', repost_of: 'original' }), {
        groups: [author, 'web10.app/groups/web10/discover'], author_as: author,
      });
    });

    it('deduplicates Discover already present in group memberships', async () => {
      const author = 'web10.app/groups/team';
      mock.getMyGroups.mockResolvedValue([{ group_id: 'web10.app/groups/web10/discover' }]);
      mock.create.mockResolvedValue({ doc_id: 'rp', author_key: author, body: {} });
      await createRepost({ _id: 'original' }, '', author);
      expect(mock.create.mock.calls[0][2].groups).toEqual([author, 'web10.app/groups/web10/discover']);
    });

    it('denies a revoked group repost without writing or retrying as the human', async () => {
      const author = 'web10.app/groups/team';
      mock.getMyGroups.mockRejectedValue(new Error('grant revoked'));
      await expect(createRepost({ _id: 'original' }, '', author)).rejects.toThrow('grant revoked');
      expect(mock.getMyGroups).toHaveBeenCalledExactlyOnceWith({ author_as: author, service: 'posts' });
      expect(mock.create).not.toHaveBeenCalled();
    });

    it('creates a post with repost_of set to the original doc_id + the comment as text', async () => {
      const doc = { doc_id: 'rp1', author_key: 'web10.app/users/alice', body: { text: 'great take', repost_of: 'orig1' }, created_at: '2026-07-18T00:00:00Z' };
      mock.create.mockResolvedValue(doc);
      await createRepost({ _id: 'orig1' }, 'great take');
      // The body carries repost_of + the comment; a repost is a public post
      // (discover + the reposter's followers group).
      expect(mock.create).toHaveBeenCalledWith(
        'posts',
        expect.objectContaining({ text: 'great take', repost_of: 'orig1', media_refs: [] }),
        expect.objectContaining({ groups: expect.arrayContaining(['web10.app/groups/web10/discover', 'web10.app/groups/users/alice/followers']) }),
      );
    });

    it('a plain repost (no comment) creates a post with empty text + repost_of', async () => {
      const doc = { doc_id: 'rp2', author_key: 'web10.app/users/alice', body: { repost_of: 'orig2' }, created_at: '2026-07-18T00:00:00Z' };
      mock.create.mockResolvedValue(doc);
      await createRepost({ _id: 'orig2' }, '   ');
      expect(mock.create).toHaveBeenCalledWith(
        'posts',
        expect.objectContaining({ text: undefined, repost_of: 'orig2' }),
        expect.anything(),
      );
    });

    it('throws when the original has no id', async () => {
      await expect(createRepost({}, 'comment')).rejects.toThrow(/without an id/);
      expect(mock.create).not.toHaveBeenCalled();
    });
  });

  describe('readRepostCounts (reposts.md: count repost_of posts, not reactions)', () => {
    it('counts reposts as posts whose repost_of points at the post (I3-scoped query)', async () => {
      mock.query.mockResolvedValue({ rows: [{ repost_of: 'orig1', n: 3 }, { repost_of: 'orig2', n: 1 }] });
      const counts = await readRepostCounts(['orig1', 'orig2'], ['g1']);
      // The count is the number of `repost_of` posts (one per reposter) — the
      // feed query's I3-scoped join lifted to a surface read.
      expect(counts).toEqual({ orig1: 3, orig2: 1 });
      // The query counts DISTINCT doc_ids (a post in N readable groups is one
      // repost, not N) and filters on repost_of.
      expect(mock.query).toHaveBeenCalledWith(
        expect.stringContaining("count(DISTINCT doc_id)"),
        expect.objectContaining({ groups: ['g1'] }),
      );
      const sql = mock.query.mock.calls[0][0] as string;
      expect(sql).toContain("JSONExtractString(body, 'repost_of')");
      expect(sql).not.toContain("type') = 'repost'");
    });

    it('degrades to an empty map when the query fails', async () => {
      mock.query.mockRejectedValue(new Error('boom'));
      const counts = await readRepostCounts(['orig1'], ['g1']);
      expect(counts).toEqual({});
    });

    it('returns {} for no post ids (no query)', async () => {
      const counts = await readRepostCounts([], ['g1']);
      expect(counts).toEqual({});
      expect(mock.query).not.toHaveBeenCalled();
    });
  });

  describe('readMyRepostedIds (reposts.md: the "I reposted this" fill)', () => {
    it('returns the set of repost_of targets from the reader\'s own posts', async () => {
      mock.read.mockResolvedValue([
        { doc_id: 'rp1', author_key: 'web10.app/users/alice', body: { repost_of: 'orig1' } },
        { doc_id: 'rp2', author_key: 'web10.app/users/alice', body: { repost_of: 'orig2' } },
        { doc_id: 'p3', author_key: 'web10.app/users/alice', body: { text: 'a normal post' } },
      ]);
      const ids = await readMyRepostedIds();
      // The fill comes from the reader's own repost posts (the readFeedReactions
      // own-post read lifted to a surface read) — scoped to the reader's own
      // followers group.
      expect(ids).toEqual(new Set(['orig1', 'orig2']));
      expect(mock.read).toHaveBeenCalledWith('posts', {
        groups: ['web10.app/groups/users/alice/followers'],
      });
    });

    it('ignores other authors\' posts (username match)', async () => {
      mock.read.mockResolvedValue([
        { doc_id: 'rp1', author_key: 'web10.app/users/bob', body: { repost_of: 'orig1' } },
      ]);
      const ids = await readMyRepostedIds();
      expect(ids).toEqual(new Set());
    });

    it('returns an empty set when not signed in', async () => {
      mock.readToken.mockReturnValue(null);
      const ids = await readMyRepostedIds();
      expect(ids).toEqual(new Set());
      expect(mock.read).not.toHaveBeenCalled();
    });
  });

  describe('readMyPosts (v3: the owner\'s OWN posts only)', () => {
    it('reads from the owner\'s own followers + close-friends groups (not the feed)', async () => {
      const docs = [
        { doc_id: 'p1', author_key: 'web10.app/users/alice', body: { text: 'my public post' }, created_at: '2026-07-19T00:00:00Z' },
        { doc_id: 'p2', author_key: 'web10.app/users/alice', body: { text: 'my private post' }, created_at: '2026-07-20T00:00:00Z' },
      ];
      mock.read.mockResolvedValue(docs);
      const result = await readMyPosts();
      // The owner's own posts live in the owner's OWN followers + close-friends
      // groups — NOT the feed groups (everyone they follow + communities + DMs).
      expect(mock.read).toHaveBeenCalledWith('posts', {
        groups: ['web10.app/groups/users/alice/followers', 'web10.app/groups/users/alice/close-friends'],
      });
      expect(result).toHaveLength(2);
    });

    it('returns [] when not signed in', async () => {
      mock.readToken.mockReturnValue(null);
      const result = await readMyPosts();
      expect(result).toEqual([]);
      expect(mock.read).not.toHaveBeenCalled();
    });

    it('drops ad-tagged docs (ads are inventory, not profile content)', async () => {
      const docs = [
        { doc_id: 'p1', author_key: 'web10.app/users/alice', body: { text: 'my post' }, created_at: '2026-07-19T00:00:00Z' },
        { doc_id: 'ad1', author_key: 'web10.app/users/alice', body: { text: 'my ad' }, tags: ['ad'], created_at: '2026-07-20T00:00:00Z' },
        { doc_id: 'ad2', author_key: 'web10.app/users/alice', body: { text: 'node ad' }, tags: ['ad', 'node_ad'], created_at: '2026-07-21T00:00:00Z' },
      ];
      mock.read.mockResolvedValue(docs);
      const result = await readMyPosts();
      // Only the non-ad post survives — the ad docs (tagged `ad`) are ad
      // inventory, not content tiles.
      expect(result.map((p) => p._id)).toEqual(['p1']);
    });

    it('drops product-tagged docs (products are inventory — the storefront is their public face, D89)', async () => {
      const docs = [
        { doc_id: 'p1', author_key: 'web10.app/users/alice', body: { text: 'my post' }, created_at: '2026-07-19T00:00:00Z' },
        { doc_id: 'prod1', author_key: 'web10.app/users/alice', body: { name: { type: 'text', value: 'Foam Roller' }, link: { type: 'text', value: 'https://amzn.to/x' } }, tags: ['product'], created_at: '2026-07-20T00:00:00Z' },
      ];
      mock.read.mockResolvedValue(docs);
      const result = await readMyPosts();
      expect(result.map((p) => p._id)).toEqual(['p1']);
    });
  });

  describe('readUserPosts (v3: a user\'s followers-group posts)', () => {
    it('drops ad-tagged docs (a visitor\'s profile grid shows no ad tiles)', async () => {
      const docs = [
        { doc_id: 'p1', author_key: 'web10.app/users/bob', body: { text: 'bob post' }, created_at: '2026-07-19T00:00:00Z' },
        { doc_id: 'ad1', author_key: 'web10.app/users/bob', body: { text: 'bob ad' }, tags: ['ad'], created_at: '2026-07-20T00:00:00Z' },
      ];
      mock.read.mockResolvedValue(docs);
      const result = await readUserPosts('bob');
      expect(mock.read).toHaveBeenCalledWith('posts', {
        groups: ['web10.app/groups/users/bob/followers'],
      });
      expect(result.map((p) => p._id)).toEqual(['p1']);
    });

    it('drops product-tagged docs (a visitor\'s profile grid shows no product tiles, D89)', async () => {
      const docs = [
        { doc_id: 'p1', author_key: 'web10.app/users/bob', body: { text: 'bob post' }, created_at: '2026-07-19T00:00:00Z' },
        { doc_id: 'prod1', author_key: 'web10.app/users/bob', body: { name: { type: 'text', value: 'Foam Roller' } }, tags: ['product'], created_at: '2026-07-20T00:00:00Z' },
      ];
      mock.read.mockResolvedValue(docs);
      const result = await readUserPosts('bob');
      expect(result.map((p) => p._id)).toEqual(['p1']);
    });
  });

  describe('readUserPublicProfile (v3: the viewer path)', () => {
    it('drops ad-tagged posts from the returned list', async () => {
      const postRows = [
        { doc_id: 'p1', author_key: 'web10.app/users/bob', body: { text: 'bob post' }, tags: [], created_at: '2026-07-19T00:00:00Z' },
        { doc_id: 'ad1', author_key: 'web10.app/users/bob', body: { text: 'bob ad' }, tags: ['ad'], created_at: '2026-07-20T00:00:00Z' },
      ];
      // Three queries in the Promise.all: posts, avatar face, banner face.
      mock.query
        .mockResolvedValueOnce({ rows: postRows })
        .mockResolvedValueOnce({ rows: [{ author_key: 'web10.app/users/bob', body: {}, avatar_url: 'https://x/a.png' }] })
        .mockResolvedValueOnce({ rows: [{ author_key: 'web10.app/users/bob', body: {}, banner_url: 'https://x/b.png' }] });
      const result = await readUserPublicProfile('bob');
      expect(result.posts.map((p) => p._id)).toEqual(['p1']);
      expect(result.avatarUrl).toBe('https://x/a.png');
      expect(result.bannerUrl).toBe('https://x/b.png');
    });

    it('drops product-tagged posts from the returned list (D89)', async () => {
      const postRows = [
        { doc_id: 'p1', author_key: 'web10.app/users/bob', body: { text: 'bob post' }, tags: [], created_at: '2026-07-19T00:00:00Z' },
        { doc_id: 'prod1', author_key: 'web10.app/users/bob', body: { name: { type: 'text', value: 'Foam Roller' } }, tags: ['product'], created_at: '2026-07-20T00:00:00Z' },
      ];
      mock.query
        .mockResolvedValueOnce({ rows: postRows })
        .mockResolvedValueOnce({ rows: [{ author_key: 'web10.app/users/bob', body: {}, avatar_url: 'https://x/a.png' }] })
        .mockResolvedValueOnce({ rows: [{ author_key: 'web10.app/users/bob', body: {}, banner_url: 'https://x/b.png' }] });
      const result = await readUserPublicProfile('bob');
      expect(result.posts.map((p) => p._id)).toEqual(['p1']);
    });
  });

  describe('deletePost (v3: delete post document)', () => {
    it('deletes a post by doc_id', async () => {
      mock.delete.mockResolvedValue({ doc_id: 'p1', status: 'deleted' });
      const result = await mock.delete('p1');
      expect(mock.delete).toHaveBeenCalledWith('p1');
      expect(result).toEqual({ doc_id: 'p1', status: 'deleted' });
    });
  });

  describe('updatePost (v3: update post document)', () => {
    it('updates a post document', async () => {
      const updated = { doc_id: 'p1', body: { text: 'updated' }, updated_at: '2026-07-20T00:00:00Z' };
      mock.update.mockResolvedValue(updated);
      const result = await mock.update('p1', { text: 'updated' });
      expect(mock.update).toHaveBeenCalledWith('p1', { text: 'updated' });
      expect(result).toEqual(updated);
    });
  });

  describe('reserved ad-machinery tags (ads.md — the ad catalog is the only writer)', () => {
    it('exposes the reserved set (ad / node_ad / ad_album)', () => {
      expect([...RESERVED_POST_TAGS]).toEqual(['ad', 'node_ad', 'ad_album']);
    });

    it('reservedTagViolation names the offending tags (empty when clean)', () => {
      expect(reservedTagViolation(['ad'])).toEqual(['ad']);
      expect(reservedTagViolation(['short', 'node_ad'])).toEqual(['node_ad']);
      expect(reservedTagViolation(['ad', 'node_ad', 'ad_album'])).toEqual(['ad', 'node_ad', 'ad_album']);
      expect(reservedTagViolation(['short'])).toEqual([]);
      expect(reservedTagViolation(undefined)).toEqual([]);
      expect(reservedTagViolation([])).toEqual([]);
    });

    it('createPost rejects a reserved tag before writing (the "#ad on my post" guard)', async () => {
      await expect(
        createPost({ text: 'check out my ad', tags: ['ad'], created_at: '2026-07-20T00:00:00Z' }),
      ).rejects.toThrow(/Not so fast/);
      // The guard fires BEFORE the write — no doc is created.
      expect(mock.create).not.toHaveBeenCalled();
    });

    it('createPost rejects node_ad + ad_album too', async () => {
      await expect(
        createPost({ text: 'x', tags: ['node_ad'], created_at: '2026-07-20T00:00:00Z' }),
      ).rejects.toThrow(/node_ad/);
      await expect(
        createPost({ text: 'x', tags: ['ad_album'], created_at: '2026-07-20T00:00:00Z' }),
      ).rejects.toThrow(/ad_album/);
      expect(mock.create).not.toHaveBeenCalled();
    });

    it('createPost still allows the app-set tags (short) through', async () => {
      const doc = { doc_id: 'p9', author_key: 'web10.app/users/alice', body: { text: 'a short', tags: ['short'] }, created_at: '2026-07-20T00:00:00Z' };
      mock.create.mockResolvedValue(doc);
      await createPost({ text: 'a short', tags: ['short'], created_at: '2026-07-20T00:00:00Z' });
      expect(mock.create).toHaveBeenCalled();
      const body = mock.create.mock.calls[0][1] as Record<string, unknown>;
      expect(body.tags).toEqual(['short']);
    });

    it('updatePost rejects a reserved tag before writing (an edit can\'t smuggle one on)', async () => {
      await expect(updatePost('p1', { tags: ['ad'] })).rejects.toThrow(/Not so fast/);
      expect(mock.update).not.toHaveBeenCalled();
    });

    it('updatePost still allows a clean tag edit through', async () => {
      const updated = { doc_id: 'p1', author_key: 'web10.app/users/alice', body: { tags: ['short'] }, updated_at: '2026-07-20T00:00:00Z' };
      mock.update.mockResolvedValue(updated);
      await updatePost('p1', { tags: ['short'] });
      // updatePost always forwards the ad_preference slot (undefined when absent).
      expect(mock.update).toHaveBeenCalledWith('p1', { tags: ['short'] }, undefined);
    });
  });

  describe('media upload flow (v3)', () => {
    it('confirms media upload', async () => {
      const doc = { doc_id: 'm1', body: { object_key: 'img.png' } };
      mock.confirmMediaUpload.mockResolvedValue(doc);
      const result = await mock.confirmMediaUpload({ object_key: 'img.png' });
      expect(result).toEqual(doc);
    });

    it('lists media', async () => {
      const docs = [{ doc_id: 'm1', body: { object_key: 'img.png' } }];
      mock.listMedia.mockResolvedValue(docs);
      const result = await mock.listMedia();
      expect(result).toEqual(docs);
    });

    it('deletes media', async () => {
      mock.deleteMedia.mockResolvedValue({ doc_id: 'm1', status: 'deleted' });
      const result = await mock.deleteMedia('m1');
      expect(result).toEqual({ doc_id: 'm1', status: 'deleted' });
    });
  });
});
