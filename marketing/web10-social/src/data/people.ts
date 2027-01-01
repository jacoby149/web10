import { getV3Client } from './v3';
import { followersGroupId, getGroupMembers } from './groups';
import { getFollowersCount, listFollowers, readFollowCounts } from './follows';
import { extractUsername } from './types';
import { peopleFaceSql, reduceFaceRows, facePrepare } from '@web10/discover/face';
import { mapMediaReads, mediaReadLifetime } from '@web10/discover/media-recovery';

const LOG = (...args: unknown[]) => console.log('[social:people]', ...args);

/** A local legacy provider and its canonical provider identify the same person. */
export function personCardKey(person: { username: string; provider: string; source_key?: string }): string {
  return person.source_key ?? followersGroupId(person.username, person.provider);
}

export function uniquePeople<T extends { username: string; provider: string; source_key?: string }>(people: T[]): T[] {
  return [...new Map(people.map(person => [personCardKey(person), person])).values()];
}

async function resolveFollowerCount(card: PersonCard): Promise<void> {
  LOG('person follower count — start');
  try {
    card.followers_count = await getFollowersCount(card.username, card.provider);
    LOG('person follower count — settled');
  } catch (e) {
    LOG('person follower count — failed (degrading to 0):', e);
  }
}

/**
 * Resolve the presigned face media (avatar + banner) for a set of people via
 * the query engine's author-scoped face-prepare (D73).
 *
 * The D0 directory / follow reads return each user's profile face (incl.
 * `avatar_ref` / `banner_ref`), but those are media doc_ids, not URLs. Minting
 * a URL requires a presign SCOPED TO THE AUTHOR (the media owner) — not the
 * reader. The owner-scoped `listMedia` read can't do that: it's scoped to the
 * reader's own `author_key`, so another user's face 404s (anon) or is filtered
 * out (signed-in) — the "people show a gradient + initial" bug. The query
 * engine's face-prepare (`prepare.face`) mints the face URL author-scoped
 * (bound to the row's `author_key`, not the viewer), so it works for any
 * reader — anon included.
 *
 * Two batched queries (one per face field) over the set's authors, scoped to
 * their followers groups (the I3 gate: only readable faces return). A face the
 * reader can't read (a private profile) is absent → that card keeps the
 * gradient fallback.
 */
async function resolveFaces(
  w: ReturnType<typeof getV3Client>,
  people: PersonCard[],
): Promise<void> {
  const withRefs = people.filter((p) => p.avatar_ref || p.banner_ref);
  if (!withRefs.length) return;

  // The SQL + the row reduction are the shared face resolver (@web10/discover)
  // — the same builders the marketing site uses, so both apps resolve a face
  // identically. The transport is the app's wapi `w.query` (token-scoped).
  const groups = withRefs.map((p) => followersGroupId(p.username, p.provider));
  const sql = peopleFaceSql(withRefs.map((p) => p.username));

  const empty: { rows: Record<string, unknown>[]; count: number } = { rows: [], count: 0 };
  const [avatarRes, bannerRes] = await Promise.all([
    withRefs.some((p) => p.avatar_ref)
      ? w.query(sql, { groups, prepare: { face: facePrepare('avatar_ref', 'avatar_url') } })
      : Promise.resolve(empty),
    withRefs.some((p) => p.banner_ref)
      ? w.query(sql, { groups, prepare: { face: facePrepare('banner_ref', 'banner_url') } })
      : Promise.resolve(empty),
  ]);

  const byAuthor = reduceFaceRows([...avatarRes.rows, ...bannerRes.rows], 'author_key');

  for (const p of withRefs) {
    const face = byAuthor.get(p.username);
    if (face?.avatar_url) p.avatar_url = face.avatar_url;
    if (face?.banner_url) p.banner_url = face.banner_url;
  }
}

/**
 * Cards for known people: name, face, follower count and whether the reader follows them.
 * Every 100 people take three requests. Whatever cannot be read keeps its plain default.
 */
export async function resolvePersonCards(
  people: { username: string; provider: string }[],
  following = false,
): Promise<PersonCard[]> {
  const w = getV3Client();
  const current = mediaReadLifetime();
  const cards = uniquePeople(people).map((p): PersonCard => ({
    username: p.username, provider: p.provider, display_name: p.username, followers_count: 0, mutuals: 0, is_following: following,
  }));
  const batches = Array.from({ length: Math.ceil(cards.length / 100) }, (_, i) => cards.slice(i * 100, (i + 1) * 100));
  await mapMediaReads(batches, async (batch) => {
    const groups = batch.map((p) => followersGroupId(p.username, p.provider));
    const byName = new Map(batch.map((p) => [p.username, p]));
    const face = async (ref: 'avatar_ref' | 'banner_ref', url: 'avatar_url' | 'banner_url') => {
      try {
        const { rows } = await w.query(peopleFaceSql([...byName.keys()]), { groups, prepare: { face: facePrepare(ref, url) } });
        for (const row of rows) {
          const card = byName.get(String(row.author_key));
          const body = (row.body ?? {}) as Record<string, string | undefined>;
          if (!card) continue;
          card.display_name = body.display_name || card.username;
          card.bio = body.bio || undefined;
          card[ref] = body[ref] || undefined;
          if (typeof row[url] === 'string') card[url] = row[url];
        }
      } catch (e) {
        LOG('resolvePersonCards —', ref, 'failed (keeping plain cards):', e);
      }
    };
    const counts = async () => {
      try {
        const found = await readFollowCounts(groups);
        if (!found) return void await mapMediaReads(batch, resolveFollowerCount, current);
        batch.forEach((card, i) => {
          card.followers_count = found[groups[i]]?.joined.member ?? 0;
          card.is_following = found[groups[i]]?.my_role === 'member';
        });
      } catch (e) {
        LOG('resolvePersonCards — counts failed (degrading to 0):', e);
      }
    };
    await Promise.all([face('avatar_ref', 'avatar_url'), face('banner_ref', 'banner_url'), counts()]);
  }, current);
  LOG('resolvePersonCards —', cards.length, 'card(s) in', batches.length, 'batch(es)');
  return cards;
}

// ── People browser (discover-reorg D2) ───────────────────────────────────────
// The data source is the node's public people directory (D0): one server-side
// composition that returns a paged, follower-ranked list of the users whose
// profile face the reader can read (I3). `follower_count` is the unspoofable
// membership aggregate (count of the user's followers group) — not a stored
// field, so a user can't fake it. Principal-based: anon sees the public
// subset, a signed-in reader sees more (their follows + the public subset).
//
// The client's only job on top of the D0 read is per-card enrichment: the
// reader's own follow flag (is the person in my following set?) and the
// presigned face media (avatar/banner). No per-user profile reads — D0
// returns the face, so the client never fans out to N profile reads.

/** One row in the People list. */
export interface PersonCard {
  username: string;
  created_at?: string;
  source_origin?: string;
  source_key?: string;
  provider: string;
  display_name?: string;
  bio?: string;
  /** Raw profile media refs (kept for callers that want them). */
  avatar_ref?: string;
  banner_ref?: string;
  /** Presigned URLs for the card's face media (may be undefined). */
  avatar_url?: string;
  banner_url?: string;
  /** The unspoofable follower count (D0: count of the followers group). */
  followers_count: number;
  /** How many of this user's followers the reader also follows (the "N mutuals"). */
  mutuals: number;
  /** Whether the reader follows this person. */
  is_following: boolean;
  /** Progressive directory cards cannot act until the follow-state read settles. */
  follow_pending?: boolean;
  mutuals_pending?: boolean;
}

export type PeopleSort = 'popular' | 'newest' | 'az';

/** The default sort (the server's follower ranking). */
export const DEFAULT_PEOPLE_SORT: PeopleSort = 'popular';

/**
 * The People browser's view filter (the "easy filters" the operator asked for —
 * the social graph, not just discovery). `all` is the bare URL (the public
 * directory, the D0 read); `following` = the people you follow; `mutuals` =
 * people you have in common (mutuals > 0, the D0 read filtered); `followers`
 * = the people who follow you. Deep-linkable via `?personFilter=`.
 */
export type PeopleFilter = 'all' | 'following' | 'mutuals' | 'followers';

/** The default filter (the public directory — the bare URL). */
export const DEFAULT_PEOPLE_FILTER: PeopleFilter = 'all';

/**
 * Order a people list for display. Non-mutating; ties break by username so the
 * order is stable across reloads. `popular` is the server's follower ranking
 * (the D0 order); `az` is alphabetical.
 */
export function sortPeople(people: PersonCard[], sort: PeopleSort): PersonCard[] {
  const arr = [...people];
  switch (sort) {
    case 'newest':
      arr.sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? '') || a.username.localeCompare(b.username));
      break;
    case 'az':
      arr.sort((a, b) => a.username.localeCompare(b.username));
      break;
    case 'popular':
    default:
      arr.sort(
        (a, b) =>
          b.followers_count - a.followers_count || a.username.localeCompare(b.username),
      );
      break;
  }
  return arr;
}

/**
 * Client-side `?q=` filter (name or handle, case-insensitive). The D0 read is
 * server-paged + follower-ranked and takes no query, so the query filters the
 * loaded pages; "view more" reveals more.
 */
export function filterPeople(people: PersonCard[], query: string): PersonCard[] {
  const q = query.trim().toLowerCase();
  if (!q) return people;
  return people.filter(
    (p) =>
      p.display_name?.toLowerCase().includes(q) || p.username.toLowerCase().includes(q),
  );
}

export interface PeoplePage {
  people: PersonCard[];
  /** True when the page came back full — there may be another page. */
  hasMore: boolean;
}

/**
 * Fetch one page of the People browser from the node's public directory (D0).
 *
 * The D0 read returns `{ username, follower_count, profile }` per user, paged
 * + follower-ranked + I3-gated. This wraps it with the per-card enrichment the
 * card needs: the reader's own follow flag (one my-follows read, shared across
 * the page) and the presigned face media (avatar/banner).
 * `onProgress` exposes directory-first snapshots without awaiting those reads;
 * callers that omit it retain the fully enriched return value.
 */
export async function fetchPeoplePage(opts: {
  limit: number;
  offset: number;
  sort?: 'popular' | 'newest';
  /** Part of a name or handle. An older node ignores it, so callers still filter. */
  q?: string;
  /** Immutable base/enrichment snapshots; the returned promise remains fully settled. */
  onProgress?: (page: PeoplePage) => void;
}): Promise<PeoplePage> {
  const w = getV3Client();
  const current = mediaReadLifetime();
  const token = w.readToken();
  const provider = token?.provider || 'web10';

  LOG('fetchPeoplePage — start, limit:', opts.limit, 'offset:', opts.offset);
  const page = await w.listPeopleDirectory({
    limit: opts.limit,
    offset: opts.offset,
    ...(opts.sort ? { sort: opts.sort } : {}),
    ...(opts.q?.trim() ? { q: opts.q.trim() } : {}),
  });
  if (opts.sort && page.sort !== opts.sort) throw new Error('This server does not support the selected directory sort.');
  LOG('fetchPeoplePage — got', page.users.length, 'user(s)');

  // Base cards need only the directory. Follow state remains explicitly pending
  // until the human's membership read settles; anon has no following set.
  const people: PersonCard[] = page.users.map((u) => {
    const profile = (u.profile || {}) as Record<string, unknown>;
    return {
      username: u.username,
      created_at: u.created_at,
      provider,
      display_name: (profile.display_name as string) || u.username,
      bio: (profile.bio as string) || undefined,
      avatar_ref: (profile.avatar_ref as string) || undefined,
      banner_ref: (profile.banner_ref as string) || undefined,
      followers_count: u.follower_count,
      mutuals: 0,
      is_following: false,
      follow_pending: !!token,
      mutuals_pending: !!token,
    };
  });
  const hasMore = page.users.length >= opts.limit;
  const publish = () => opts.onProgress?.({ people: people.map((p) => ({ ...p })), hasMore });
  LOG('fetchPeoplePage — base ready; enrichment starts after directory paint');
  publish();

  // Faces and the human social graph are independent. Neither holds base paint,
  // and a slow member read must not keep the pictures or follow controls waiting.
  await Promise.all([
    (async () => {
      LOG('fetchPeoplePage — faces start');
      try {
        await resolveFaces(w, people);
      } catch (e) {
        LOG('fetchPeoplePage — face media failed (degrading to faceless cards):', e);
      }
      LOG('fetchPeoplePage — faces settled');
      publish();
    })(),
    (async () => {
      let myFollowing = new Set<string>();
      if (token) {
        LOG('fetchPeoplePage — follow state start');
        try {
          const myGroups = await w.getMyGroups();
          myFollowing = new Set(myGroups.filter((g) => g.group_id.endsWith('/followers'))
            .map((g) => g.group_id.split('/').slice(-2, -1)[0]));
        } catch (e) {
          LOG('fetchPeoplePage — my-follows read failed (degrading to no follows):', e);
        }
      }
      for (const card of people) {
        card.is_following = myFollowing.has(card.username);
        card.follow_pending = false;
      }
      LOG('fetchPeoplePage — follow state settled; mutuals start');
      publish();
      // D60: retain the existing generic membership read and denial behavior.
      if (token && myFollowing.size > 0) {
        const groups = people.map((card) => followersGroupId(card.username, card.provider));
        const mine = [...myFollowing].filter((name) => name !== token.username);
        const counts = await readFollowCounts(groups, mine).catch((e) => {
          LOG('fetchPeoplePage — mutuals read failed (degrading to 0):', e);
          return {} as NonNullable<Awaited<ReturnType<typeof readFollowCounts>>>;
        });
        if (counts) people.forEach((card, i) => { card.mutuals = counts[groups[i]]?.matching ?? 0; });
        else await mapMediaReads(people, async (card) => {
          try {
            const members = await getGroupMembers(followersGroupId(card.username, card.provider));
            card.mutuals = members.filter((m) => myFollowing.has(extractUsername(m.member_key))).length;
          } catch (e) {
            LOG('fetchPeoplePage — mutuals read failed for', card.username, '(degrading to 0):', e);
          }
        }, current);
      }
      LOG('fetchPeoplePage — mutuals settled');
      for (const card of people) card.mutuals_pending = false;
      publish();
    })(),
  ]);

  LOG('fetchPeoplePage — returned', people.length, 'card(s), hasMore:', hasMore);
  return { people, hasMore };
}

/**
 * The reader's own followers (who follow you) as PersonCards, for the People
 * browser's "Followers" filter. The `Followers` view is the one the D0
 * directory can't express (the reader's followers aren't necessarily
 * discoverable public people), so it's a separate read: `listFollowers(me)`
 * (the members of the reader's own followers group) enriched with each
 * person's face (display name + presigned avatar/banner). Each read degrades
 * independently — a missing profile just leaves that card faceless (the
 * username renders). Follower counts belong to each listed person, not the reader.
 */
export async function fetchMyFollowersCards(): Promise<PersonCard[]> {
  const w = getV3Client();
  const current = mediaReadLifetime();
  const token = w.readToken();
  if (!token) {
    LOG('fetchMyFollowersCards — no token, returning []');
    return [];
  }
  const me = token.username;
  const provider = token.provider;

  let followers: { username: string; provider: string }[] = [];
  try {
    followers = await listFollowers(me);
  } catch (e) {
    LOG('fetchMyFollowersCards — listFollowers failed:', e);
    return [];
  }
  LOG('fetchMyFollowersCards — got', followers.length, 'follower(s)');
  return resolvePersonCards(followers.map((f) => ({ ...f, provider: f.provider || provider })));
}

/**
 * The reader's own following (the people you follow) as PersonCards, for the
 * People browser's "Following" filter. Following IS group membership, so the
 * set is exactly the `/followers` groups the reader belongs to (one read);
 * each is enriched with the followed person's face. Same shape + degradation
 * as {@link fetchMyFollowersCards}.
 */
export async function fetchMyFollowingCards(): Promise<PersonCard[]> {
  const w = getV3Client();
  const current = mediaReadLifetime();
  const token = w.readToken();
  if (!token) {
    LOG('fetchMyFollowingCards — no token, returning []');
    return [];
  }
  const me = token.username;
  const provider = token.provider;

  // My following set — follows are group membership (the /followers groups I'm
  // in). The followed user is the group's owner (the username segment).
  let following: { username: string; provider: string }[] = [];
  try {
    const myGroups = await w.getMyGroups();
    following = myGroups
      .filter((g) => g.group_id.endsWith('/followers'))
      .map((g) => {
        const parts = g.group_id.split('/');
        return { username: parts[parts.length - 2] || '', provider: parts[0] || provider };
      })
      .filter((f) => f.username && f.username !== me);
  } catch (e) {
    LOG('fetchMyFollowingCards — my-follows read failed:', e);
    return [];
  }
  LOG('fetchMyFollowingCards — got', following.length, 'following');

  return resolvePersonCards(following, true);
}
