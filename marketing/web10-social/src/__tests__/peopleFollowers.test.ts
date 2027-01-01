import { beforeEach, describe, expect, it, vi } from 'vitest';

const { client, listFollowers, getFollowersCount, readFollowCounts } = vi.hoisted(() => ({
  client: { readToken: vi.fn(), query: vi.fn(), getMyGroups: vi.fn() },
  listFollowers: vi.fn(),
  getFollowersCount: vi.fn(),
  readFollowCounts: vi.fn(),
}));
vi.mock('@/data/v3', () => ({ getV3Client: () => client }));
vi.mock('@/data/groups', () => ({
  followersGroupId: (username: string, provider = 'home.test') => `${provider}/groups/users/${username}/followers`,
  getGroupMembers: vi.fn(),
}));
vi.mock('@/data/follows', () => ({ listFollowers, getFollowersCount, readFollowCounts }));

import { fetchMyFollowersCards, fetchMyFollowingCards, resolvePersonCards } from '@/data/people';

const person = (username: string, provider = 'home.test') => ({ username, provider });
const group = (username: string, provider = 'home.test') => `${provider}/groups/users/${username}/followers`;
const count = (member: number, my_role: string | null = null) => ({ joined: { member, owner: 1 }, my_role, matching: 0 });

describe('cards for known people', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    client.readToken.mockReturnValue({ username: 'me', provider: 'home.test' });
    client.query.mockResolvedValue({ rows: [], count: 0 });
    listFollowers.mockResolvedValue([person('alice'), person('bob'), person('carol')]);
    readFollowCounts.mockResolvedValue({ [group('alice')]: count(2, 'member'), [group('bob')]: count(7), [group('carol')]: count(0) });
  });

  it('shows each person’s own count, including a real zero, and whether I follow them back', async () => {
    const cards = await fetchMyFollowersCards();
    expect(cards.map(card => card.followers_count)).toEqual([2, 7, 0]);
    expect(cards.map(card => card.is_following)).toEqual([true, false, false]);
    expect(readFollowCounts).toHaveBeenCalledExactlyOnceWith(['alice', 'bob', 'carol'].map((name) => group(name)));
    expect(getFollowersCount).not.toHaveBeenCalled();
  });

  it('reads a whole page in three requests, however many people are on it', async () => {
    await resolvePersonCards(Array.from({ length: 100 }, (_, i) => person(`p${i}`)));
    expect(client.query).toHaveBeenCalledTimes(2);
    expect(readFollowCounts).toHaveBeenCalledTimes(1);
    await resolvePersonCards(Array.from({ length: 101 }, (_, i) => person(`p${i}`)));
    expect(readFollowCounts).toHaveBeenCalledTimes(3);
  });

  it('fills in names, bios and pictures', async () => {
    client.query.mockImplementation(async (_sql: string, { prepare }: { prepare: { face: { urlField: string } } }) => ({
      rows: [{ author_key: 'bob', body: { display_name: 'Bob', bio: 'hi', avatar_ref: 'a', banner_ref: 'b' }, [prepare.face.urlField]: `https://x/${prepare.face.urlField}` }],
    }));
    const [alice, bob] = await fetchMyFollowersCards();
    expect(bob).toMatchObject({ display_name: 'Bob', bio: 'hi', avatar_url: 'https://x/avatar_url', banner_url: 'https://x/banner_url' });
    expect(alice.display_name).toBe('alice');
  });

  it('keeps faces when counts fail, and counts when faces fail', async () => {
    readFollowCounts.mockRejectedValueOnce(new Error('offline'));
    client.query.mockResolvedValue({ rows: [{ author_key: 'bob', body: { display_name: 'Bob' } }] });
    let cards = await fetchMyFollowersCards();
    expect(cards.map(card => [card.display_name, card.followers_count])).toEqual([['alice', 0], ['Bob', 0], ['carol', 0]]);
    client.query.mockRejectedValue(new Error('profile denied'));
    cards = await fetchMyFollowersCards();
    expect(cards.map(card => [card.display_name, card.followers_count])).toEqual([['alice', 2], ['bob', 7], ['carol', 0]]);
  });

  it('counts one by one on a node that cannot count together', async () => {
    readFollowCounts.mockResolvedValue(null);
    getFollowersCount.mockImplementation(async (username: string) => {
      if (username === 'bob') throw new Error('membership denied');
      return 2;
    });
    expect((await fetchMyFollowersCards()).map(card => card.followers_count)).toEqual([2, 0, 2]);
    listFollowers.mockResolvedValue([person('dan', 'other.test')]);
    await fetchMyFollowersCards();
    expect(getFollowersCount).toHaveBeenLastCalledWith('dan', 'other.test');
  });

  it('reads nothing when signed out', async () => {
    client.readToken.mockReturnValue(null);
    expect(await fetchMyFollowersCards()).toEqual([]);
    expect(listFollowers).not.toHaveBeenCalled();
    expect(readFollowCounts).not.toHaveBeenCalled();
  });

  it('Following leaves me out and lists each person once', async () => {
    client.getMyGroups.mockResolvedValue(['me', 'alice', 'alice', 'bob', 'carol'].map((name) => ({ group_id: group(name) })));
    const cards = await fetchMyFollowingCards();
    expect(cards.map(card => [card.username, card.followers_count])).toEqual([['alice', 2], ['bob', 7], ['carol', 0]]);
  });
});
