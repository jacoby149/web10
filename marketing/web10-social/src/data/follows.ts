import { getV3Client } from './v3';
import type { V3GroupCount } from 'web10-npm';
import { followersGroupId, getGroupMembers, blockUser, unblockUser, GROUP_TAG } from './groups';
import { extractProvider, extractUsername } from './types';
import { sendNotification } from './notifications';
import { resolveSocialProvider } from '../lib/socialProvider';
import { getActingAuthor } from './actingIdentity';
import { isAssumedAccount } from '@/lib/identityKind';

// ── Follows data layer (v3) ──────────────────────────────────────────────────
// Follows ARE group membership. Following a user = joining their followers group.
// Unfollowing = leaving their followers group. No follows table, no ledger mirror.

/** Follows belong to a person, so only an assumed account changes who follows. */
function followActor(): string | undefined {
  const acting = getActingAuthor();
  return isAssumedAccount(acting) ? acting : undefined;
}

/**
 * Follow a user (join their followers group).
 * @param username - the user to follow
 * @param provider - the node provider (defaults to the token's provider)
 */
export async function followUser(username: string, provider?: string): Promise<{ username: string; status: 'active' }> {
  const w = getV3Client();
  const token = w.readToken();
  const author_as = followActor();
  const resolvedProvider = resolveSocialProvider(provider, token?.provider);
  console.log('[social-follows] joining followers group', { legacyProvider: provider === 'web10' });
  const target = followersGroupId(username, resolvedProvider);
  if (author_as) await w.joinGroup(target, { author_as });
  else await w.joinGroup(target);
  console.log('[social-follows] followers group joined');
  // The write side (D69): nudge the user you followed so their badge bumps.
  if (token) {
    sendNotification(
      { username, provider: resolvedProvider },
      { type: 'follow_request', from: author_as || token.username },
    );
  }
  return { username, status: 'active' };
}

/**
 * Unfollow a user (leave their followers group).
 * @param username - the user to unfollow
 * @param provider - the node provider (defaults to the token's provider)
 */
export async function unfollowUser(username: string, provider?: string): Promise<void> {
  const w = getV3Client();
  const author_as = followActor();
  const target = followersGroupId(username, provider);
  if (author_as) await w.leaveGroup(target, { author_as });
  else await w.leaveGroup(target);
}

/**
 * Counts, and whether the reader is in, for up to 100 people's followers groups in one
 * request. `members` also counts how many of those people follow each. A group the reader
 * may not list is missing. Null means this node is too old to answer.
 */
export async function readFollowCounts(groupIds: string[], members?: string[]): Promise<Record<string, V3GroupCount> | null> {
  const w = getV3Client();
  if (!w.countGroupMembers) return null;
  try {
    return await w.countGroupMembers(groupIds, members?.length ? { members: members.slice(0, 5000) } : undefined);
  } catch (e) {
    if (![404, 405].includes((e as { status?: number }).status ?? 0)) throw e;
    console.log('[social-follows] node cannot count groups together; counting one by one');
    return null;
  }
}

/**
 * Check if the current user follows a given user.
 *
 * Following IS group membership, so the check is: is the user's followers
 * group in the current user's group list? (The API's `groups/get` does not
 * return `my_role`, so a per-group lookup can't answer this — `groups/list`
 * is the membership surface the feed itself reads.)
 */
export async function isFollowing(username: string, provider?: string): Promise<boolean> {
  const w = getV3Client();
  try {
    const author_as = followActor();
    const groupId = followersGroupId(username, provider);
    const counts = author_as ? null : await readFollowCounts([groupId]);
    if (counts) return !!counts[groupId]?.my_role;
    const groups = await (author_as ? w.getMyGroups({ author_as, service: 'posts' }) : w.getMyGroups());
    return groups.some((g) => g.group_id === groupId);
  } catch {
    return false;
  }
}

/**
 * Get the number of followers for a user.
 */
export async function getFollowersCount(username: string, provider?: string): Promise<number> {
  const w = getV3Client();
  const groupId = followersGroupId(username, provider);
  const counts = await readFollowCounts([groupId]);
  if (counts) {
    if (!counts[groupId]) throw new Error('These followers are not visible.');
    return counts[groupId].joined.member ?? 0;
  }
  const node = groupId.split('/groups/')[0];
  const excluded = new Set([username, `${node}/${username}`, `${node}/users/${username}`, 'anyone', 'authenticated', 'anon']);
  const seen = new Set<string>();
  let count = 0;
  for (let offset = 0; ; offset += 100) {
    console.log('[social-follows] reading follower count page', { offset });
    const members = await w.getGroupMembers(groupId, { limit: 100, offset });
    console.log('[social-follows] follower count page read', { offset, rows: members.length });
    for (const member of members) {
      // Offset pagination can race membership changes; never publish a partial count.
      if (seen.has(member.member_key)) throw new Error('Membership changed while counting followers. Retry.');
      seen.add(member.member_key);
      if (member.role === 'member' && !excluded.has(member.member_key)) count++;
    }
    if (members.length < 100) return count;
  }
}

/**
 * Get the number of users the current user follows.
 */
export async function getFollowingCount(): Promise<number> {
  const w = getV3Client();
  const groups = await w.getMyGroups();
  // My own followers group is in the list too, and nobody follows themselves.
  return groups.filter((g) => g.group_id.endsWith('/followers') && g.my_role !== 'owner').length;
}

/**
 * List followers of a user (member keys).
 */
export async function listFollowers(username: string): Promise<{ username: string; provider: string }[]> {
  const members = await getGroupMembers(followersGroupId(username));
  return members.filter((m) => m.role === 'member').map((m) => ({
    username: extractUsername(m.member_key),
    provider: extractProvider(m.member_key),
  }));
}

// ── D80: the public following / followers reads (group-policy visibility) ────
// The social graph is public (followers groups are membership_visibility=
// 'public'); DM relationships are private (dm groups are 'hidden' and never
// surface in by-user). These are the real reads behind the profile's clickable
// Following / Followers counts.

/**
 * D80: who does `username` follow — the REAL following read (the old
 * `countUserFollowing` miscounted followers-as-following). Uses the node's
 * `by-user` read filtered to the followers tag: each row is a followers group
 * the user is a member of, and the followed user is the group's owner.
 * Paged (limit / offset).
 */
export async function listUserFollowing(
  username: string,
  provider?: string,
  opts?: { limit?: number; offset?: number },
): Promise<{ username: string; provider: string; role?: string }[]> {
  const w = getV3Client();
  const memberKey = provider ? `${provider}/${username}` : username;
  const page = await w.byUserGroups(memberKey, {
    tag: GROUP_TAG.followers,
    limit: opts?.limit,
    offset: opts?.offset,
  });
  return page.groups.map((g) => ({ username: g.owner, provider: g.group_id.split('/')[0] || 'web10', role: g.role }));
}

/**
 * D80: who follows `username` — the followers of the user's followers group.
 * Now a public read (membership_visibility='public'), so it works for any
 * viewer, not just the user's own followers. Paged (limit / offset). A page holds
 * every member, so `role` tells followers from the owner and the public grant rows.
 */
export async function listUserFollowers(
  username: string,
  provider?: string,
  opts?: { limit?: number; offset?: number },
): Promise<{ username: string; provider: string; role?: string }[]> {
  const w = getV3Client();
  const members = await w.getGroupMembers(followersGroupId(username, provider), {
    limit: opts?.limit,
    offset: opts?.offset,
  });
  return members.map((m) => ({
    username: extractUsername(m.member_key),
    // A bare key is someone on this node, not a server with their name.
    provider: extractProvider(m.member_key),
    role: m.role,
  }));
}

/**
 * D80: the count of who `username` follows (the real following count, for the
 * profile's Following tile). Counts all visible pages, never owned groups or
 * failed/partial reads. Hidden memberships remain outside this public read.
 */
export async function countUserFollowingReal(username: string, provider?: string): Promise<number> {
  const w = getV3Client();
  const seen = new Set<string>();
  let count = 0;
  for (let offset = 0; ; offset += 100) {
    console.log('[social-follows] reading following count page', { offset });
    const page = await w.byUserGroups(provider ? `${provider}/${username}` : username, {
      tag: GROUP_TAG.followers, limit: 100, offset, ...(w.countGroupMembers ? { count: true } : {}),
    });
    if (page.roles) return page.roles.member ?? 0;
    console.log('[social-follows] following count page read', { offset, rows: page.groups.length });
    for (const group of page.groups) {
      if (seen.has(group.group_id)) throw new Error('Membership changed while counting following. Retry.');
      seen.add(group.group_id);
      if (group.role === 'member') count++;
    }
    if (page.groups.length < 100) return count;
  }
}

// ── Backward compat aliases ──────────────────────────────────────────────────

/** @deprecated use isFollowing */
export async function readFollow(username: string, provider?: string): Promise<{ _id?: string; status: 'active' | 'rejected' } | null> {
  const following = await isFollowing(username, provider);
  return following ? { status: 'active' } : { status: 'rejected' };
}

/** @deprecated use getFollowingCount */
export async function countFollows(): Promise<number> {
  return getFollowingCount();
}

/** @deprecated use getFollowersCount */
export async function countFollowers(username: string, provider?: string): Promise<number> {
  return getFollowersCount(username, provider);
}

/** @deprecated use getFollowingCount */
export async function countUserFollowing(username: string, _provider?: string): Promise<number> {
  const members = await getGroupMembers(followersGroupId(username));
  return members.filter((m) => m.role === 'member').length;
}

/** @deprecated use getMyGroups filtered for /followers */
export async function readFollows(): Promise<{ username: string; provider: string; status: 'active' }[]> {
  const w = getV3Client();
  const groups = await w.getMyGroups();
  return groups
    .filter((g) => g.group_id.endsWith('/followers'))
    .map((g) => {
      const parts = g.group_id.split('/');
      const username = parts[parts.length - 2] || '';
      const provider = parts[0] || 'web10';
      return { username, provider, status: 'active' as const };
    });
}

/** @deprecated use readFollows filtered */
export async function readFollowsByStatus(status: string): Promise<{ username: string; provider: string; status: string }[]> {
  const follows = await readFollows();
  return follows.filter((f) => f.status === status);
}

/** @deprecated use blockUser from groups.ts */
export { blockUser, unblockUser } from './groups';

/** @deprecated use unfollowUser */
export async function deleteFollow(username: string, _provider?: string): Promise<void> {
  await unfollowUser(username);
}

/** @deprecated no-op, v3 doesn't use follow notifications */
export async function updateFollowNotify(_username: string, _provider: string, _notify: boolean): Promise<unknown> {
  return {};
}
