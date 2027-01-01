import { afterEach, describe, expect, it, vi } from 'vitest';
import { createV3Client } from 'web10-npm';
import * as v3 from '../../data/v3';
import { readUserPublicCollections, getMyCollections } from '../../data/saved';
import { countUserFollowingReal, getFollowersCount, getFollowingCount, isFollowing, listUserFollowers, listUserFollowing } from '../../data/follows';
import { readGroupDirectory } from '../../data/groups';
import { fetchPeoplePage, resolvePersonCards } from '../../data/people';
import { readMyPosts, readUserPublicProfile } from '../../data/posts';
import { readProfile, readUserProfile } from '../../data/profile';
import { globalSearch } from '../../data/search';

// What Social sends for People, Groups, profiles, follower lists and search, for the
// rack load tests to replay. `stage` 1 waits for an answer from stage 0, and so on.
// After an intended change: npx vitest run src/__tests__/data/pagesWire.test.ts --update
const FILE = '../../../../../research/experiments/costfn/evidence/social-pages-wire-v1.json';
const NODE = 'api.localhost';
const token = `h.${btoa(JSON.stringify({ username: '__READER__', provider: NODE, site: 'costfn' }))}.s`;
const followers = (name: string) => `${NODE}/groups/users/${name}/followers`;
const people = ['__ONE__', '__TWO__'];

async function record(load: () => Promise<unknown>) {
  const sent: { stage: number; method: string; path: string; payload?: Record<string, unknown> }[] = [];
  let answered = 0;
  vi.stubGlobal('fetch', async (url: string, init?: { method?: string; body?: string }) => {
    const { pathname, search } = new URL(url);
    if (pathname.startsWith('/v3/apps/')) return Response.json({}); // the library's own visit ping
    const stage = answered;
    const payload = init?.body ? JSON.parse(init.body) : undefined;
    sent.push({ stage, method: init?.method ?? 'GET', path: pathname + search, ...(payload && { payload: { ...payload, ...(payload.token && { token: '__TOKEN__' }) } }) });
    await new Promise((resolve) => setTimeout(resolve, 5));
    answered = Math.max(answered, stage + 1);
    if (pathname === '/v3/users/directory') return Response.json({ sort: payload.sort, users: people.map((username) => ({ username, follower_count: 1, profile: { avatar_ref: 'a', banner_ref: 'b' } })) });
    if (pathname === '/v3/groups/directory') return Response.json({ groups: [], sort: 'popular' });
    // Nobody in the test data has saved collections.
    if (pathname === '/v3/groups/list' && payload.tags) return Response.json([]);
    if (pathname === '/v3/groups/by-user' && search.includes('saved')) return Response.json({ groups: [] });
    if (pathname === '/v3/groups/list') return Response.json([{ group_id: followers('__FOLLOWED__'), my_role: 'member' }]);
    if (pathname === '/v3/groups/members/list') return Response.json(people.map((member_key) => ({ member_key, role: 'member' })));
    if (pathname === '/v3/groups/members/count') return Response.json({ groups: {} });
    if (pathname === '/v3/groups/by-user') return Response.json({ groups: people.map((owner) => ({ owner, role: 'member', group_id: followers(owner) })), roles: { member: 2 } });
    if (pathname === '/v3/read') return Response.json(payload.service === 'profile' ? [{ doc_id: 'p', author_key: '__READER__', body: { display_name: 'x' } }] : []);
    return Response.json({ rows: [], count: 0 });
  });
  vi.spyOn(v3, 'getV3Client').mockReturnValue(createV3Client({ apiOrigin: `http://${NODE}`, token }) as never);
  await load();
  return sent;
}

describe('requests replayed by the rack load tests', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('match the recorded People, Groups, profile, list and search loads', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const quiet = (read: Promise<unknown>) => read.catch(() => null);
    const wire = {
      people: await record(() => fetchPeoplePage({ limit: 20, offset: 0, sort: 'popular' })),
      groups: await record(() => readGroupDirectory(20, 0, 'popular')),
      profile: await record(() => Promise.all([
        readUserPublicCollections('__PERSON__', NODE), getFollowersCount('__PERSON__', NODE), countUserFollowingReal('__PERSON__', NODE),
        readUserProfile('__PERSON__', NODE), isFollowing('__PERSON__', NODE), readUserPublicProfile('__PERSON__', NODE, 50, 'profile'),
      ].map(quiet))),
      own: await record(() => Promise.all([
        readProfile(), readMyPosts({ surface: 'profile' }), getFollowingCount(), getFollowersCount('__READER__', NODE), getMyCollections(),
      ].map(quiet))),
      followers: await record(async () => resolvePersonCards(await listUserFollowers('__PERSON__', NODE, { limit: 20, offset: 0 }))),
      following: await record(async () => resolvePersonCards(await listUserFollowing('__PERSON__', NODE, { limit: 20, offset: 0 }))),
      search: await record(() => globalSearch('qqword')),
    };
    // The point of these pages: a few requests each, never one per person.
    expect(Object.fromEntries(Object.entries(wire).map(([kind, sent]) => [kind, sent.length]))).toEqual(
      { people: 5, groups: 1, profile: 8, own: 5, followers: 4, following: 4, search: 9 });
    await expect(JSON.stringify(wire, null, 2) + '\n').toMatchFileSnapshot(FILE);
  });
});
