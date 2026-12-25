import { beforeEach, describe, expect, it, vi } from 'vitest';

const { client } = vi.hoisted(() => ({
  client: { query: vi.fn(), readToken: vi.fn() },
}));

vi.mock('@/data/v3', () => ({ getV3Client: () => client }));

import { resolveGroupFace, resolveGroupFaces } from '@/components/Discover/DiscoverGroupsTab';

describe('resolveGroupFaces (V2-03)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('skips querying for empty inputs', async () => {
    expect(await resolveGroupFaces([])).toEqual({});
    expect(await resolveGroupFaces([''])).toEqual({});
    expect(client.query).not.toHaveBeenCalled();
  });

  it('batches N deduplicated groups into two face-prepare queries instead of 2N', async () => {
    client.query.mockImplementation(async (_sql: string, opts: { groups: string[]; prepare: { face: { urlField: string } } }) => {
      if (opts.prepare.face.urlField === 'avatar_url') {
        return {
          rows: opts.groups.slice(0, 2).map((gid) => ({
            group_id: gid,
            body: { name: `Name ${gid}`, status: 'published' },
            avatar_url: `https://cdn.test/${gid}/avatar.png`,
          })),
        };
      }
      return {
        rows: [
          {
            group_id: opts.groups[0],
            body: { name: `Name ${opts.groups[0]}`, status: 'published' },
            banner_url: `https://cdn.test/${opts.groups[0]}/banner.png`,
          },
        ],
      };
    });

    const ids = Array.from({ length: 10 }, (_, i) => `home.test/groups/u/g${i}`);
    const faces = await resolveGroupFaces([...ids, ids[0]]);

    expect(client.query).toHaveBeenCalledTimes(2);
    for (const call of client.query.mock.calls) {
      expect(call[1].groups).toEqual(ids);
    }
    expect(faces[ids[0]]).toEqual({
      name: `Name ${ids[0]}`,
      status: 'published',
      avatar_url: `https://cdn.test/${ids[0]}/avatar.png`,
      banner_url: `https://cdn.test/${ids[0]}/banner.png`,
    });
    expect(faces[ids[1]]?.banner_url).toBeUndefined();
    expect(faces[ids[9]]).toBeUndefined();
  });

  it('keeps single-group resolveGroupFace working and degrades errors to {}', async () => {
    client.query.mockRejectedValue(new Error('query failed'));
    expect(await resolveGroupFace('home.test/groups/u/g0')).toEqual({});
    expect(client.query).toHaveBeenCalledTimes(2);
  });
});
