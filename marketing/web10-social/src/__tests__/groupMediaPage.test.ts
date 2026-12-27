import { beforeEach, describe, expect, it, vi } from 'vitest';

const { client } = vi.hoisted(() => ({
  client: { query: vi.fn(), readToken: vi.fn() },
}));

vi.mock('@/data/v3', () => ({ getV3Client: () => client }));

import { readGroupMediaPage } from '@/data/groups';

const makeRow = (id: string) => ({
  doc_id: id,
  author_key: 'alice',
  body: { text: id, media_refs: [`m-${id}`] },
  tags: [],
  created_at: '2026-01-01T00:00:00Z',
});

describe('readGroupMediaPage (V2-04)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('fetches exact total on the first page (offset === 0)', async () => {
    client.query
      .mockResolvedValueOnce({ rows: [makeRow('p1'), makeRow('p2')] })
      .mockResolvedValueOnce({ rows: [{ n: 5 }] });

    const page = await readGroupMediaPage('home.test/groups/alice/club', 2, 0);
    expect(client.query).toHaveBeenCalledTimes(2);
    expect(String(client.query.mock.calls[1][0])).toContain('count()');
    expect(page.posts).toHaveLength(2);
    expect(page.total).toBe(5);
    expect(page.hasMore).toBe(true);
  });

  it('skips the full-history count() query on subsequent pages (offset > 0)', async () => {
    client.query.mockResolvedValueOnce({ rows: [makeRow('p3'), makeRow('p4')] });

    const fullPage = await readGroupMediaPage('home.test/groups/alice/club', 2, 2);
    expect(client.query).toHaveBeenCalledTimes(1);
    expect(fullPage.posts).toHaveLength(2);
    expect(fullPage.total).toBeUndefined();
    expect(fullPage.hasMore).toBe(true);

    client.query.mockClear();
    client.query.mockResolvedValueOnce({ rows: [makeRow('p5')] });

    const lastPage = await readGroupMediaPage('home.test/groups/alice/club', 2, 4);
    expect(client.query).toHaveBeenCalledTimes(1);
    expect(lastPage.posts).toHaveLength(1);
    expect(lastPage.total).toBeUndefined();
    expect(lastPage.hasMore).toBe(false);
  });
});
