import { afterEach, describe, expect, it, vi } from 'vitest';
import { createV3Client } from 'web10-npm';
import * as v3 from '../../data/v3';
import { readDiscoverFeed, readFeedEngagementCounts, readFeedPage, readFeedReactions, resolveDiscoverProfiles } from '../../data/feed';
import { getDiscoverGroupId } from '../../data/groups';
import { readRepostCounts } from '../../data/posts';
import { readViewCounts } from '../../data/views';
import { defaultKnobState, knobStateToSort } from '../../lib/powerMean';

// The exact requests Social sends, for the rack load tests to replay. The real
// data layer and library run; only the network is replaced. After an intended
// change: npx vitest run --update src/__tests__/data/indexedWire.test.ts
const FILE = '../../../../../research/experiments/costfn/evidence/social-indexed-wire-v1.json';
const NODE = 'api.localhost';
const token = `h.${btoa(JSON.stringify({ username: '__READER__', provider: NODE, site: 'costfn' }))}.s`;

function record() {
  const sent: { path: string; payload: Record<string, unknown> }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    const path = new URL(url).pathname;
    const payload = JSON.parse(init.body);
    if (path === '/v3/groups/list') return Response.json([{ group_id: `${NODE}/groups/users/__FOLLOWED__/followers` }]);
    if (path.startsWith('/v3/apps/')) return Response.json({}); // the library's own visit ping
    sent.push({ path, payload: { ...payload, token: '__TOKEN__' } });
    const page = /FROM posts\.(newest|hot)/.test(payload.sql ?? '');
    const rows = page ? [0, 1].map((n) => ({ doc_id: `__POST_${n}__`, author_key: `__AUTHOR_${n}__`, group_id: 'g', body: {}, tags: [], created_at: '2026-01-01T00:00:00Z' })) : [];
    return Response.json(path === '/v3/query' ? { rows, count: rows.length } : {});
  });
  vi.spyOn(v3, 'getV3Client').mockReturnValue(createV3Client({ apiOrigin: `http://${NODE}`, token }) as never);
  return sent;
}

describe('requests replayed by the rack load tests', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('match the recorded feed and Discover loads', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const feed = record();
    await readFeedPage({ limit: 20 });
    const discover = record();
    const posts = await readDiscoverFeed(knobStateToSort(defaultKnobState()), 50, undefined, 0, 'discover');
    const ids = posts.map((post) => post._id!);
    await Promise.all([
      resolveDiscoverProfiles(posts), readFeedEngagementCounts(ids, []), readFeedReactions(ids, [getDiscoverGroupId()]),
      readRepostCounts(ids, [getDiscoverGroupId()]), readViewCounts(ids, [getDiscoverGroupId()]),
    ]);
    const wire = JSON.stringify({ feed, discover }, null, 2) + '\n';
    expect(feed.map((r) => r.path)).toEqual(['/v3/query', '/v3/query', '/v3/query', '/v3/query', '/v3/contentViews']);
    expect(discover).toHaveLength(8);
    await expect(wire).toMatchFileSnapshot(FILE);
  });
});
