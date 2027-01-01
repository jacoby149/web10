// Screenshot harness — mock of the `@/data` barrel (exact-match aliased by
// screenshots/vite.config.ts). Provides seeded, in-memory implementations of
// every data-layer function the messages view imports, so Chat renders with
// realistic content and no backend. See screenshots/README.md.
import type { DmRecord, ContactRecord } from '@/data/types';
import { Web10Error } from 'web10-npm';
import { MUSIC_TRACKS, SAVED_COLLECTIONS, readMusicReactions, toggleMusicReaction } from './mock-music';
export { readMusicPage, readMusicTrack, readMusicCollection, findSavedMusicCollection, toggleSavedMusic, readSavedPostIds, savePostToCollection, removePostFromCollection, createCollection } from './mock-music';
export type { MusicTrack } from '../../src/data/musicTrack';
export { readPlaylistBookmarks, readPlaylistBookmarkName, setPlaylistBookmarked } from './mock-music';
export { getWapi } from './mock-wapi';

const ME = 'web10/me';

// Deterministic conversation key — mirrors data/dms.ts conversationKey().
export function conversationKey(
  a: { provider: string; username: string },
  b: { provider: string; username: string },
): string {
  const idA = `${a.provider}/${a.username}`;
  const idB = `${b.provider}/${b.username}`;
  const [first, second] = [idA, idB].sort();
  return `${first}--${second}`;
}

const minsAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

// ── views (D86 content-analytics) — no-op stubs for the harness ──────────────
// The barrel re-exports `./views`; the harness has no backend, so the dwell /
// viewport signals are no-ops. (readViewCounts / readViewCount live below.)
export function trackPostViewport(): void {}
export function trackVideoViewport(): void {}

interface Peer {
  username: string;
  provider: string;
  display_name: string;
  note?: string;
  added_at: string;
  msgs: Array<{ from: 'me' | 'them'; text: string; ago: number }>;
}

const PEERS: Peer[] = [
  {
    username: 'alina', provider: 'web10', display_name: 'Alina Vex',
    note: 'Top collab — wants a Q3 brand deal. Follow up re: rate card + exclusivity window.',
    added_at: minsAgo(60 * 24 * 40),
    msgs: [
      { from: 'them', text: 'Loved the last drop 🔥 the reach on that reel was unreal', ago: 190 },
      { from: 'me', text: 'thank you!! it hit 2.1M with zero suppression — no shadow ban here', ago: 182 },
      { from: 'them', text: 'ok that settles it. can we talk a Q3 collab?', ago: 96 },
      { from: 'me', text: 'yes — sending you the rate card now', ago: 42 },
    ],
  },
  {
    username: 'priya', provider: 'web10', display_name: 'Priya Sharma',
    note: 'Fan → paid subscriber last week. Extremely active in comments, great amplifier.',
    added_at: minsAgo(60 * 24 * 12),
    msgs: [
      { from: 'them', text: 'just subscribed! been here since the 500-follower days ❤️', ago: 60 * 20 },
      { from: 'me', text: 'that means a lot Priya 🙏 early supporters get first dibs on the merch', ago: 60 * 19 },
      { from: 'them', text: 'yes!! count me in', ago: 60 * 18 },
    ],
  },
  {
    username: 'marcus', provider: 'web10', display_name: 'Marcus Lee',
    added_at: minsAgo(60 * 24 * 5),
    msgs: [
      { from: 'them', text: 'hey are the stream VODs staying up?', ago: 60 * 26 },
      { from: 'me', text: 'yep — your data, your node. they never expire', ago: 60 * 25 },
    ],
  },
  {
    username: 'jordan', provider: 'web10', display_name: 'Jordan Kim',
    note: 'Manager for @bigcreator. Warm intro — potential roster deal.',
    added_at: minsAgo(60 * 24 * 3),
    msgs: [
      { from: 'them', text: 'Repping a few creators looking to leave the algo grind. Coffee?', ago: 60 * 50 },
      { from: 'me', text: 'absolutely. the pitch is simple: you own the audience, we take a small %', ago: 60 * 49 },
    ],
  },
  {
    username: 'sam', provider: 'web10', display_name: 'Sam Rivera',
    added_at: minsAgo(60 * 24),
    msgs: [
      { from: 'them', text: 'gm 👋', ago: 60 * 3 },
    ],
  },
];

const contacts: ContactRecord[] = PEERS.map((p, i) => ({
  _id: `contact-${i}`,
  username: p.username,
  provider: p.provider,
  display_name: p.display_name,
  note: p.note,
  added_at: p.added_at,
  spam_flagged: p.username === 'sam',
  crm_status: i % 3 === 0 ? 'green' : i % 3 === 1 ? 'yellow' : 'red',
}));

const threads: Record<string, DmRecord[]> = {};
PEERS.forEach((p, i) => {
  const conv = conversationKey({ provider: 'web10', username: 'me' }, { provider: p.provider, username: p.username });
  threads[conv] = p.msgs.map((m, j) => ({
    _id: `dm-${i}-${j}`,
    message: m.text,
    sent_at: minsAgo(m.ago),
    sender_username: m.from === 'me' ? 'me' : p.username,
    sender_provider: 'web10',
    recipient_username: m.from === 'me' ? p.username : 'me',
    recipient_provider: 'web10',
    ...(i === 0 && j === 0 ? { subject: 'Q3 collab — rate card + exclusivity' } : {}),
    ...(i === 1 && j === 0 ? { subject: 'Just subscribed! 🎉' } : {}),
  }));
});

export async function listConversations(): Promise<string[]> {
  return Object.keys(threads);
}
export async function readDms(conversation: string): Promise<DmRecord[]> {
  return threads[conversation] ?? [];
}
export async function getLastDm(conversation: string): Promise<DmRecord | null> {
  const t = threads[conversation] ?? [];
  return t[t.length - 1] ?? null;
}
export async function readContacts(): Promise<ContactRecord[]> {
  return contacts;
}
export async function readContactsForCrm(): Promise<ContactRecord[]> {
  return contacts;
}
export async function readFollows(): Promise<unknown[]> {
  return [];
}
export async function updateContactNote(id: string, note: string): Promise<ContactRecord> {
  const c = contacts.find((x) => x._id === id);
  if (c) c.note = note;
  return c ?? ({ _id: id, username: '', provider: 'web10', note } as ContactRecord);
}
export async function updateContactStatus(id: string, status: string | undefined): Promise<ContactRecord> {
  const c = contacts.find((x) => x._id === id);
  if (c) c.crm_status = status as any;
  return c ?? ({ _id: id, username: '', provider: 'web10', crm_status: status } as ContactRecord);
}
export async function sendDm(): Promise<DmRecord> {
  return { _id: 'new', message: '', sent_at: new Date().toISOString(), sender_username: 'me', sender_provider: 'web10', recipient_username: '', recipient_provider: 'web10' };
}
export async function startConversation() {
  return { conversation: '', message: {} };
}
export async function addContact(): Promise<ContactRecord> {
  return { _id: 'new', username: '', provider: 'web10' };
}
export async function spamFlagUser(username: string, provider: string): Promise<void> {
  const c = contacts.find((x) => x.username === username && x.provider === provider);
  if (c) c.spam_flagged = true;
}
export async function unspamFlagUser(username: string, provider: string): Promise<void> {
  const c = contacts.find((x) => x.username === username && x.provider === provider);
  if (c) c.spam_flagged = false;
}
export async function toggleSpamFlag(id: string, flagged: boolean): Promise<void> {
  const c = contacts.find((x) => x._id === id);
  if (c) c.spam_flagged = flagged;
}
export async function readSpamFlaggedContacts(): Promise<ContactRecord[]> {
  return contacts.filter((c) => c.spam_flagged);
}
export function classifyThread(
  lastMsg: DmRecord | null,
  me: { provider: string; username: string },
  otherSpamFlagged: boolean,
): 'inbox' | 'sent' | 'spam' {
  if (otherSpamFlagged) return 'spam';
  if (!lastMsg) return 'inbox';
  const senderKey = `${lastMsg.sender_provider}/${lastMsg.sender_username}`;
  const meKey = `${me.provider}/${me.username}`;
  return senderKey === meKey ? 'sent' : 'inbox';
}

// ── Generic safe stubs ───────────────────────────────────────────────────
// The `@/data` barrel is `export *` over every data module, so any component
// the harness mounts (Layout / DmsScreen / SettingsScreen, transitively) may
// import names beyond the seeded ones above. These no-op stubs keep the page
// rendering; if capture.mjs errors with "No matching export named X", the
// barrel grew again — add X here in the same shape.
export async function deleteConversation(): Promise<void> {}
export async function deleteDm(): Promise<void> {}
export async function updateDm(): Promise<DmRecord> {
  return { _id: 'stub', message: '', sent_at: new Date().toISOString(), sender_username: 'me', sender_provider: 'web10', recipient_username: '', recipient_provider: 'web10' };
}
export async function searchContacts(): Promise<ContactRecord[]> { return contacts; }
export async function readContact(): Promise<ContactRecord | null> { return contacts[0] || null; }
export async function updateContact(): Promise<ContactRecord> { return contacts[0] || ({ _id: '', username: '', provider: 'web10' } as ContactRecord); }
export async function deleteContact(): Promise<void> {}
export async function readPost(): Promise<unknown> { return {}; }
export async function readPosts(): Promise<unknown[]> { return []; }
function mentionWrite(value: Record<string, unknown>) {
  const target = window as typeof window & { __mentionWrites?: Record<string, unknown>[] };
  (target.__mentionWrites ??= []).push(value);
}
export async function createPost(post: Record<string, unknown>): Promise<unknown> {
  if (new URLSearchParams(location.search).get('approval') === 'required' && sessionStorage.getItem('fixture:approved') !== 'yes') {
    throw new Web10Error('No app contract for https://social.example to create on posts', 403);
  }
  mentionWrite({ kind: 'post', ...post });
  if (new URLSearchParams(location.search).has('storageFixture') && sessionStorage.getItem('fixture:delayCreate') === 'yes') {
    const fixture = window as Window & { __releaseStoragePublish?: () => void; __storagePublishReleased?: boolean };
    await new Promise<void>(resolve => { fixture.__releaseStoragePublish = resolve; });
    fixture.__storagePublishReleased = true;
  }
  return { _id: 'fixture-post', ...post };
}
export async function createRepost(post: { _id?: string }, text: string): Promise<unknown> { mentionWrite({ kind: 'repost', postId: post._id, text }); return {}; }
// Repost-unify (#1003) surface reads — the harness has no repost data, so they
// degrade to empty (no tallies, no "I reposted this" fill).
export async function readRepostCounts(): Promise<Record<string, number>> { return {}; }
export async function readMyRepostedIds(): Promise<Set<string>> { return new Set(); }
export async function updatePost(id: string, updates: Record<string, unknown>): Promise<unknown> { mentionWrite({ kind: 'post-edit', id, ...updates }); return {}; }
export async function deletePost(): Promise<void> {}
export async function movePostVisibility(): Promise<void> {}
export async function countFollowers(): Promise<number> { return PEERS.length; }
export async function countFollows(): Promise<number> { return PEERS.length; }
export async function getFollowersCount(): Promise<number> { return PEERS.length; }
export async function countUserFollowing(): Promise<number> { return PEERS.length; }
// D80: the real following/followers reads (the profile's clickable counts).
// Seeded from the same peer set so the list screens render with content.
export async function listUserFollowing(): Promise<unknown[]> {
  return PEERS.map((p) => ({ username: p.username, provider: p.provider, role: 'member' }));
}
export async function resolvePersonCards(people: { username: string; provider: string }[]): Promise<unknown[]> {
  return people.map((p, i) => ({
    ...p, display_name: PEERS.find((peer) => peer.username === p.username)?.display_name ?? p.username,
    followers_count: 12400 - i * 3100, mutuals: 0, is_following: i % 2 === 0,
  }));
}
export async function listUserFollowers(): Promise<unknown[]> {
  return PEERS.map((p) => ({ username: p.username, provider: p.provider, role: 'member' }));
}
export async function countUserFollowingReal(): Promise<number> { return PEERS.length; }
export async function readUserPublicPosts(): Promise<unknown[]> { return PROFILE_POSTS; }
// D88: saved collections (the profile's Saved tab). Seeded with a few
// collections so the tab renders with content (the cards + the open view).
export async function getMyCollections(): Promise<unknown[]> {
  if (new URLSearchParams(window.location.search).has('playlist-art-regression')) {
    return SAVED_COLLECTIONS.map((collection, index) => index === 1
      ? { ...collection, coverUrl: '/playlist-art-regression/missing.webp' }
      : collection);
  }
  return SAVED_COLLECTIONS;
}
// D88: the visitor's profile shows the owner's PUBLIC collections (the D80
// by-user read — only membership_visibility='public' groups surface). Seeded
// for the visitor profile shot (nova); the owner's own profile uses
// getMyCollections.
export async function readUserPublicCollections(username: string): Promise<unknown[]> {
  if (username === 'me') return [];
  return [
    { groupId: 'web10/groups/users/nova/saved-tour-sets', name: 'Tour Sets', visibility: 'public', itemCount: 2, slug: 'tour-sets' },
    { groupId: 'web10/groups/users/nova/saved-reading-list', name: 'Reading List', visibility: 'public', itemCount: 5, slug: 'reading-list' },
  ];
}
// The "Save to…" sheet (D88) reads which collections already contain a post.
// Seed the first feed post (fp-md) as saved in the first collection so the
// sheet's PR shot shows a filled checkmark.
// 3.214.0 (collection thumbnails + playlist reorder) — the harness has no
// reorder/cover pipeline; the stubs are no-ops so the barrel's named imports
// resolve (the capture renders the list, not the reorder mode).
export async function setCollectionCover(): Promise<void> {}
export async function reorderCollection(): Promise<void> {}
export async function setCollectionVisibility(): Promise<void> {}
export async function renameCollection(): Promise<void> {}
export async function deleteCollection(): Promise<void> {}
// Group collections (a group is a profile) — the group's playlists. Seeded for
// the synthwave-sessions group (the harness user manages it → the manager view:
// the Saved tab + a "New collection" affordance).
const GROUP = 'web10/groups/users/nova/synthwave-sessions';
const GROUP_COLLECTIONS = [
  { groupId: 'web10/groups/users/nova/saved-synthwave-sessions-best-of', name: 'Best Of', visibility: 'public', itemCount: 4, slug: 'best-of', coverUrl: MUSIC_TRACKS[0].artworkUrl },
  { groupId: 'web10/groups/users/nova/saved-synthwave-sessions-first-sets', name: 'First Sets', visibility: 'private', itemCount: 2, slug: 'first-sets' },
  { groupId: 'web10/groups/users/nova/saved-synthwave-sessions-live', name: 'Live', visibility: 'public', itemCount: 6, slug: 'live', coverUrl: MUSIC_TRACKS[3].artworkUrl },
];
export async function readGroupCollections(groupId: string): Promise<unknown[]> {
  return groupId === GROUP ? GROUP_COLLECTIONS : [];
}
export async function readGroupPublicCollections(groupId: string): Promise<unknown[]> {
  return groupId === GROUP ? GROUP_COLLECTIONS.filter((c) => c.visibility === 'public') : [];
}
export async function createGroupCollection(): Promise<string> {
  return 'web10/groups/users/nova/saved-synthwave-sessions-new';
}
export async function readCollection(groupId?: string): Promise<unknown> {
  // The group's "Best Of" playlist — ALL music (the D88 screen's music
  // handoff: the "Listen in Music" affordance + the listening-permalink share
  // link). The wall renders the tracks' album-art tiles.
  if (groupId === 'web10/groups/users/nova/saved-synthwave-sessions-best-of') {
    const tracks = ['music-4', 'music-1', 'music-5']
      .map((id) => MUSIC_TRACKS.find((t) => t.post._id === id))
      .filter((t): t is NonNullable<typeof t> => Boolean(t));
    const mediaMap: Record<string, unknown> = {};
    for (const track of tracks) mediaMap[track.media._id] = track.media;
    return {
      face: { name: 'Best Of', visibility: 'public', owner_group: 'web10/groups/users/nova/synthwave-sessions' },
      posts: tracks.map((track, i) => ({
        _id: `sc-m${i + 1}`, postId: track.post._id, savedAt: minsAgo(600 + i * 120),
        unavailable: false, post: track.post,
      })),
      mediaMap,
    };
  }
  const posts = [
    { _id: 'sc-1', postId: 'pp-1', savedAt: minsAgo(120), unavailable: false, post: PROFILE_POSTS[0] },
    { _id: 'sc-2', postId: 'pp-2', savedAt: minsAgo(300), unavailable: false, post: PROFILE_POSTS[1] },
    { _id: 'sc-3', postId: 'pp-3', savedAt: minsAgo(500), unavailable: false, post: PROFILE_POSTS[2] },
  ];
  // Resolve the posts' media so the wall renders real tiles (not text-only).
  const mediaMap: Record<string, unknown> = {};
  for (const p of posts) {
    for (const id of (p.post as { media_refs?: string[] } | null)?.media_refs ?? []) {
      const rec = PROFILE_MEDIA[id] ?? DISCOVER_MEDIA[id];
      if (rec) mediaMap[id] = rec;
    }
  }
  return {
    face: { name: 'Guitar Riffs', visibility: 'private' },
    posts,
    mediaMap,
  };
}
// readUserPublicProfile lives below (the real impl, keyed by username).
export async function saveProfile<T>(profile: T): Promise<T> { return profile; }
export async function readMyPosts(): Promise<unknown[]> { return PROFILE_POSTS; }
export async function readFollowsByUser(): Promise<unknown[]> { return []; }
export async function followUser(): Promise<unknown> { return {}; }
export async function unfollowUser(): Promise<void> {}
export async function uploadMedia(request: import('@/data/types').MediaUploadRequest) {
  if (new URLSearchParams(location.search).has('storageFixture')) {
    return (await import('@/data/posts')).uploadMedia(request);
  }
  return { url: '' };
}
export async function fanOutToFollowers(): Promise<void> {}
export async function readMyAds(): Promise<{ ads: unknown[]; albums: unknown[] }> { return { ads: [], albums: [] }; }
 export async function refreshMediaUrls<T>(records: T[]): Promise<T[]> { return records; }
 export async function readComments(): Promise<unknown[]> { return []; }
  export async function createComment(): Promise<unknown> { return {}; }
  // The thread seams (comments.md, the Facebook model): the shared thread reads
 // a PAGED top-level page (+ per-comment replyCounts) and a PAGED reply page
 // ("view more replies"), and writes top-level comments or replies (parentId).
 // Seed a small threaded conversation so the screenshot shows the thread shape.
 export async function readThreadComments(postId?: string): Promise<unknown> {
    if (postId === 'fp-0' || postId === 'fp-1' || postId === 'pp-1' || postId === 'dp-1' || new URLSearchParams(window.location.search).has('people-tags')) {
     return {
       comments: [
          { _id: 'tc-1', post_id: postId, text: new URLSearchParams(window.location.search).has('people-tags') ? 'You should join us, @nova. Bring @kai too.' : 'This is a great post!', author_username: 'alice', created_at: '2026-01-01T00:00:00Z', likeCount: 3, likedByMe: false },
         { _id: 'tc-2', post_id: postId, text: 'Another take on the mix.', author_username: 'carol', created_at: '2026-01-01T02:00:00Z', likeCount: 5, likedByMe: false },
       ],
       nextCursor: null,
       // tc-1 has 7 replies; the first page loads 5 → "view more replies" shows
       replyCounts: { 'tc-1': 7, 'tc-2': 0 },
     };
   }
   return { comments: [], nextCursor: null, replyCounts: {} };
 }
 export async function readThreadReplies(commentId?: string): Promise<unknown> {
   if (commentId === 'tc-1') {
     const r = (id: string, n: number, user: string) => ({
       _id: id, post_id: 'p', text: `Reply ${n} to the thread.`, author_username: user,
       created_at: `2026-01-01T01:0${n}:00Z`, parent_id: 'tc-1', likeCount: n, likedByMe: n === 2,
     });
     // first page of 5 (of 7) → nextCursor set → "view more replies" shows
     return {
       comments: [r('tr-1', 1, 'bob'), r('tr-2', 2, 'nova'), r('tr-3', 3, 'luna'), r('tr-4', 4, 'me'), r('tr-5', 5, 'zoe')],
       nextCursor: 'tr-5',
     };
   }
   return { comments: [], nextCursor: null };
 }
 export async function countRepliesByComment(): Promise<Record<string, number>> { return {}; }
 export async function createThreadComment(args: { postId: string; text: string; parentId?: string }): Promise<unknown> {
   mentionWrite({ kind: 'comment', ...args });
   return { _id: `written-${Date.now()}`, post_id: args.postId, text: args.text, parent_id: args.parentId, author_username: 'me', created_at: new Date().toISOString(), isOwn: true, canEdit: true, canDelete: true };
 }
export async function deleteComment(): Promise<void> {}
// Photos in comments (3.113.0) — the harness has no upload pipeline; the stub
// returns a fake doc_id + url so the comment thread's attach control degrades
// cleanly offline.
export async function uploadCommentPhoto(_file: File): Promise<{
  docId: string;
  url: string;
  thumbUrl?: string;
  width?: number;
  height?: number;
  mimeType?: string;
}> {
  return { docId: 'mock-comment-photo', url: 'http://x/mock-comment-photo.jpg', mimeType: 'image/jpeg' };
}
export async function countReactions(): Promise<number> { return 0; }
export async function countComments(postId?: string): Promise<number> {
  // The profile's feed view seeds real counts for its first two posts.
  if (postId === 'pp-1') return 3;
  if (postId === 'pp-2') return 1;
  return 0;
}
export async function toggleReaction(): Promise<unknown> { return {}; }
export async function readReactions(serviceOrPostId?: string, targetId?: string): Promise<unknown[]> {
  const postId = targetId ?? serviceOrPostId;
  if (postId?.startsWith('music-')) return readMusicReactions(postId);
  // Own-profile and visitor-profile fixtures include the reader's existing
  // like so the real lightbox can be captured with a filled heart.
  if (postId === 'pp-1' || postId === 'dp-1') {
    return [
      { _id: 'pr-1', type: 'like', author_username: 'alina', author_provider: 'web10', target_service: 'posts', target_id: postId, created_at: minsAgo(30) },
      { _id: 'pr-2', type: 'like', author_username: 'me', author_provider: 'web10', target_service: 'posts', target_id: postId, created_at: minsAgo(20) },
    ];
  }
  if (postId === 'pp-2') {
    return [
      { _id: 'pr-3', type: 'like', author_username: 'priya', author_provider: 'web10', target_service: 'posts', target_id: 'pp-2', created_at: minsAgo(100) },
    ];
  }
  return [];
}
export async function readServiceTerms(): Promise<unknown> { return {}; }
export async function grantSelfTerms(): Promise<void> {}
export function replyAllTargets(): unknown[] { return []; }
export type AppSettings = { defaultVisibility?: 'public' | 'private' };
export async function readSettings(): Promise<AppSettings> { return { defaultVisibility: 'public' }; }
export async function saveSettings(partial: Partial<AppSettings>): Promise<AppSettings> { return { defaultVisibility: partial.defaultVisibility || 'public' }; }

// --- drift stubs (added 30.07.2026 unbrick — barrel grew; harness views don't
// call these, they exist so the Vite pre-bundler finds every named export) ---
export async function blockUser(): Promise<void> {}
export function buildCommentTarget(): unknown { return {}; }
export function buildReactionTarget(): unknown { return {}; }
export function buildSocialServiceSirs(): unknown { return {}; }
export function clearReadUrlCache(): void {}
export function clearSchemaCache(): void {}
export function clearSettingsCache(): void {}
export async function countUnread(): Promise<number> { return 0; }
export async function createPublicEntry(): Promise<unknown> { return {}; }
export async function createReaction(): Promise<unknown> { return {}; }
export function createWapiWrapper(): unknown { return {}; }
export async function deleteFollow(): Promise<void> {}
export async function deleteMedia(): Promise<void> {}
export async function deletePublicEntry(): Promise<void> {}
export async function deleteReaction(): Promise<void> {}
export function deriveObjectKey(): string { return ''; }
// The v3 author_key → username helper (the Discover screen's own-reaction read
// matches the reader's reaction on this). Last path segment of the key.
export function extractUsername(authorKey: string): string {
  const parts = (authorKey || '').split('/');
  return parts[parts.length - 1] || authorKey;
}
export async function fetchDiscoveryPost(): Promise<unknown> { return null; }
export async function fetchSchema(): Promise<unknown> { return {}; }
export function getCachedSchema(): unknown { return null; }
export async function getReactionCounts(): Promise<unknown> { return {}; }
// The v3 client seam — the Discover + Shorts screens' engagement count reads
// reactions + comments through it. Synthesizes the docs from the seeded
// discover posts (each post's `likes` → that many like reactions, `comments`
// → that many comment docs) so the heart/comment tallies render the seed.
export function getV3Client(): unknown {
  return {
    readToken: () => ({ provider: 'web10', username: 'nova' }),
    query: async (_sql: string, options?: { prepare?: { face?: unknown } }) => ({
      rows: options?.prepare?.face ? [...new Set(DISCOVER_POSTS.map((p) => p.author_username))].map((username) => ({
        author_key: username,
        avatar_url: FACE_MEDIA['face-avatar'].url,
      })) : [],
      count: 0,
    }),
    read: async (collection: string) => {
      const docs: unknown[] = [];
      for (const p of DISCOVER_POSTS) {
        const id = p._id as string;
        const authorKey = `web10/groups/users/${p.author_username}/profile`;
        if (collection === 'reactions') {
          for (let i = 0; i < ((p.likes as number) || 0); i++) {
            docs.push({ ref_value: id, author_key: authorKey, body: { type: 'like' } });
          }
        } else if (collection === 'comments') {
          for (let i = 0; i < ((p.comments as number) || 0); i++) {
            docs.push({ ref_value: id, author_key: authorKey, body: { text: 'seeded comment', post_id: id } });
          }
        }
      }
      return docs;
    },
    readRefCounts: async () => ({}),
    // readById (the watch page's primary read) — return the seeded discover
    // post by doc_id in the node's doc shape (body carries the post fields).
    // The real read serves media_refs PRE-RESOLVED (resolve_media_urls_in_docs,
    // documents.py:205), so the harness resolves the string refs against
    // DISCOVER_MEDIA here — the watch page builds the player's media from these
    // inline refs (the one-read paint), so the mock must carry them.
    readById: async (docId: string) => {
      // The D125 essay fixture (/watch/dp-essay — the screenshot's
      // video-description case) answers by id only: it is not part of the
      // seeded board (readDiscoverFeed adds it under ?essay-video=1 alone).
      const p = DISCOVER_POSTS.find((x) => (x._id as string) === docId)
        ?? (docId === ESSAY_VIDEO_POST._id ? ESSAY_VIDEO_POST : undefined);
      if (!p) throw new Error('not found');
      const resolved = (p.media_refs ?? [])
        .map((id) => {
          const m = DISCOVER_MEDIA[id];
          if (!m) return null;
          return {
            doc_id: m._id,
            object_key: m.object_key ?? null,
            mime_type: m.mime_type,
            size_bytes: m.size_bytes ?? null,
            read_url: m.url,
            width: m.width ?? null,
            height: m.height ?? null,
            duration_seconds: m.duration_seconds ?? null,
            thumbnail_url: m.thumbnail_url ?? null,
            transcoding_settings: m.transcoding_settings ?? null,
          };
        })
        .filter(Boolean);
      const doc = {
        doc_id: p._id,
        created_at: p.created_at,
        updated_at: p.created_at,
        tags: p.tags,
        body: {
          text: p.text,
          title: p.title,
          author_username: p.author_username,
          author_provider: p.author_provider,
          media_refs: resolved,
        },
      };
      return doc;
    },
  };
}
export function getDiscoverGroupId(): string { return 'web10/groups/web10/discover'; }
export function followersGroupId(username: string, provider = 'web10'): string { return `${provider}/groups/users/${username}/followers`; }
export async function listFollowers(): Promise<unknown[]> { return []; }
export function mapRawDiscoveryPost(): unknown { return null; }
export async function markInboxRead(): Promise<void> {}
export async function queryPublicEntries(): Promise<unknown[]> { return []; }
export async function readFollow(): Promise<unknown> { return null; }
export async function readFollowsByStatus(): Promise<unknown[]> { return []; }
export async function readMedia(): Promise<unknown> { return null; }
export async function readMediaRecord(): Promise<unknown> { return null; }
export async function readReplies(): Promise<unknown[]> { return []; }
export async function readTopLevelComments(): Promise<unknown[]> { return []; }
export async function readUserPosts(): Promise<unknown[]> { return []; }
export async function refreshMediaUrl(): Promise<string> { return ''; }
export function registerDefaultSchemas(): void {}
export function resetWapi(): void {}
export async function sendDmMulti(): Promise<unknown> { return {}; }
export async function updateComment(id: string, updates: { text?: string }): Promise<void> { mentionWrite({ kind: 'edit', id, ...updates }); }
export async function updateFollowNotify(): Promise<void> {}
export async function setReaction(): Promise<null> { return null; }
export async function toggleReactionKind(id?: string, kind?: 'like' | 'dislike') { return id?.startsWith('music-') && kind ? toggleMusicReaction(id, kind) : null; }
export async function toggleRepost(): Promise<boolean> { return true; }
// Views / impressions (D86) — the harness has no backend, so view counts
// degrade to empty (no tallies). There is no `recordView` (the view is the
// server-side delivery, not a client write). The barrel's named imports must
// resolve or the module errors at load.
export async function readViewCounts(): Promise<Record<string, number>> { return {}; }
export async function readViewCount(): Promise<number> { return 0; }

// ── Groups (screenshot seed) ───────────────────────────────────────────────
// The Groups screen (My Groups + Discover) and its detail read these. Seeded
// so the PR shots render with realistic content and no backend.

interface SeedGroup {
  group_id: string;
  join_policy: string;
  my_role: string;
  member_count: number;
}

const MY_GROUPS: SeedGroup[] = [
  { group_id: 'web10/groups/users/nova/synthwave-sessions', join_policy: 'open', my_role: 'member', member_count: 128 },
  { group_id: 'web10/groups/users/luna/creator-backstage', join_policy: 'request', my_role: 'owner', member_count: 89 },
  { group_id: 'web10/groups/users/kai/lofi-study-room', join_policy: 'open', my_role: 'member', member_count: 512 },
];

interface SeedDirectoryEntry {
  group_id: string;
  name: string;
  owner: string;
  slug: string;
  join_policy: string;
  member_count: number;
  tags: string[];
  permission_summary: string;
}

const DIRECTORY: SeedDirectoryEntry[] = [
  { group_id: 'web10/groups/users/nova/synthwave-sessions', name: 'Synthwave Sessions', owner: 'nova', slug: 'synthwave-sessions', join_policy: 'open', member_count: 128, tags: ['music', 'synthwave'], permission_summary: 'member: readAll, create' },
  { group_id: 'web10/groups/users/pixel/retro-gaming-loft', name: 'Retro Gaming Loft', owner: 'pixel', slug: 'retro-gaming-loft', join_policy: 'open', member_count: 256, tags: ['gaming', 'retro'], permission_summary: 'member: readAll, create' },
  { group_id: 'web10/groups/users/luna/creator-backstage', name: 'Creator Backstage', owner: 'luna', slug: 'creator-backstage', join_policy: 'request', member_count: 89, tags: ['creators', 'behind-the-scenes'], permission_summary: 'member: readAll' },
  { group_id: 'web10/groups/users/kai/lofi-study-room', name: 'Lo-fi Study Room', owner: 'kai', slug: 'lofi-study-room', join_policy: 'open', member_count: 512, tags: ['music', 'study'], permission_summary: 'member: readAll, create' },
  { group_id: 'web10/groups/users/marco/street-photography', name: 'Street Photography', owner: 'marco', slug: 'street-photography', join_policy: 'request', member_count: 167, tags: ['photography', 'street'], permission_summary: 'member: readAll' },
  { group_id: 'web10/groups/users/vera/inner-circle', name: 'Inner Circle', owner: 'vera', slug: 'inner-circle', join_policy: 'invite_only', member_count: 24, tags: [], permission_summary: 'member: readAll' },
];

export async function getMyCommunityGroups(): Promise<SeedGroup[]> {
  return MY_GROUPS;
}
export async function readGroupDirectory(): Promise<SeedDirectoryEntry[]> {
  return DIRECTORY;
}
export async function readGroupDetail(groupId: string): Promise<unknown> {
  // The G4 create-flow capture: a draft group (inert — unlisted, owner-only,
  // face status:'draft'). The harness user ('me') owns it.
  if (groupId === 'web10/groups/users/me/new-group') {
    return {
      group_id: 'web10/groups/users/me/new-group',
      name: 'new-group',
      owner: 'me',
      slug: 'new-group',
      join_policy: 'open',
      discoverable: false,
      member_count: 1,
      roles: [],
      permission_summary: 'member: readAll, create',
      is_member: true,
      posts_state: 'ok',
      posts: [],
    };
  }
  const entry = DIRECTORY.find((g) => g.group_id === groupId) ?? DIRECTORY[0];
  // The feed posts: a mix of media + text-only so the feed tab's grid lens
  // (the profile's 9:16 wall, mirrored) renders a real wall of tiles. The
  // media refs are the same docs the Media tab's grid uses (one per cell).
  const feedPosts =
    entry.group_id === 'web10/groups/users/nova/synthwave-sessions'
      ? [
          { doc_id: 'gp-1', author_key: entry.owner, collection_name: 'posts', body: { text: 'First drop of the week is live — feedback welcome 🎧', media_refs: ['grp-med-1'] }, created_at: minsAgo(42), updated_at: minsAgo(42) },
          { doc_id: 'gp-2', author_key: 'kai', collection_name: 'posts', body: { text: 'Who is in for the Friday session?', media_refs: ['grp-med-2'] }, created_at: minsAgo(60 * 5), updated_at: minsAgo(60 * 5) },
          { doc_id: 'gp-3', author_key: 'nova', collection_name: 'posts', body: { text: 'Latest clip from the live set', media_refs: ['grp-med-3'] }, created_at: minsAgo(60 * 8), updated_at: minsAgo(60 * 8) },
          { doc_id: 'gp-4', author_key: 'kai', collection_name: 'posts', body: { text: 'A thought on the new build — no media, just words.' }, created_at: minsAgo(60 * 12), updated_at: minsAgo(60 * 12) },
        ]
      : [
          { doc_id: 'gp-1', author_key: entry.owner, collection_name: 'posts', body: { text: 'First drop of the week is live — feedback welcome 🎧' }, created_at: minsAgo(42), updated_at: minsAgo(42) },
          { doc_id: 'gp-2', author_key: 'kai', collection_name: 'posts', body: { text: 'Who is in for the Friday session?' }, created_at: minsAgo(60 * 5), updated_at: minsAgo(60 * 5) },
        ];
  return {
    group_id: entry.group_id,
    name: entry.name,
    owner: entry.owner,
    slug: entry.slug,
    join_policy: entry.join_policy,
    discoverable: true,
    member_count: entry.member_count,
    roles: [],
    permission_summary: entry.permission_summary,
    description: 'A shared space on your node — content you co-create with the people you choose.',
    banner_ref: '',
    avatar_ref: '',
    website: '',
    tags: entry.tags,
    is_member: true,
    posts_state: 'ok',
    posts: feedPosts,
  };
}
export async function joinGroup(): Promise<unknown> { return { status: 'joined' }; }
// Group edit-mode seams (group-as-profile) — the GroupDetailScreen imports these
// from the @/data barrel; the harness mock must export them or the module errors.
export async function saveGroup(): Promise<unknown> { return { status: 'saved' }; }
export async function publishGroup(): Promise<unknown> { return { status: 'published' }; }
export async function readGroupIdentity(groupId: string): Promise<unknown> {
  // Per-group faces so the My Groups list capture shows a mix of face states:
  // nova → banner + avatar, luna → banner only, kai → no face (gradient fallback).
  const faces: Record<string, unknown> = {
    'web10/groups/users/me/studio': { name: 'Northstar Studio', status: 'published' },
    // The G4 create-flow capture: the draft's face (status:'draft', staged
    // settings in the face — decision 2).
    'web10/groups/users/me/new-group': {
      name: 'New group',
      description: '',
      banner_ref: '',
      avatar_ref: '',
      tags: [],
      status: 'draft',
      visibility: 'private',
      join_policy: 'open',
      discoverable: false,
    },
    'web10/groups/users/nova/synthwave-sessions': {
      name: 'Synthwave Sessions',
      description: 'A shared space on your node — content you co-create with the people you choose.',
      banner_ref: 'grp-banner-nova',
      avatar_ref: 'grp-avatar-nova',
      website: 'https://synthwave.example.com',
      tags: ['music', 'synthwave'],
    },
    'web10/groups/users/luna/creator-backstage': {
      name: 'Creator Backstage',
      description: 'Behind the scenes with the creators.',
      banner_ref: 'grp-banner-luna',
      avatar_ref: '',
      tags: ['creators', 'behind-the-scenes'],
    },
    'web10/groups/users/kai/lofi-study-room': {
      name: 'Lo-fi Study Room',
      description: 'Lo-fi beats for studying.',
      banner_ref: '',
      avatar_ref: '',
      tags: ['music', 'study'],
    },
  };
  return faces[groupId] ?? {};
}
export async function getGroupsManages(): Promise<unknown[]> {
  // The harness user manages the synthwave-sessions group → the detail screen
  // shows the manager-only "Manage" entry point in the capture. The draft
  // (the G4 create-flow capture) is owned by the harness user too.
  return [
    { group_id: 'web10/groups/users/nova/synthwave-sessions', join_policy: 'open', my_role: 'owner', member_count: 128 },
    { group_id: 'web10/groups/users/me/new-group', join_policy: 'open', my_role: 'owner', member_count: 1 },
  ];
}
// The Manage-sheet sections import these from the @/data barrel — the harness
// aliases @/data to this file, so every named import must exist here or the
// page errors at module load. No-op stubs (the capture renders the detail
// screen, not the sheet's mutations).
export async function writeGroupIdentity(): Promise<void> { return; }
export async function updateGroup(): Promise<unknown> { return {}; }
export async function addGroupMember(): Promise<unknown> { return {}; }
export async function removeGroupMember(): Promise<unknown> { return {}; }
export async function deleteGroup(): Promise<unknown> { return { status: 'deleted' }; }
// The "dead group" heal — the harness has no backend, so the heal is a no-op
// (returns false → no re-read) and groupCreator is the real pure parse.
export function groupCreator(groupId: string): string {
  const parts = groupId.split('/');
  const u = parts.indexOf('users');
  if (u >= 0 && u + 1 < parts.length) return parts[u + 1];
  const g = parts.indexOf('groups');
  if (g >= 0 && g + 1 < parts.length) return parts[g + 1];
  return '';
}
export async function healGroupOwnership(): Promise<boolean> { return false; }
// G4: the create entry point + the slug guard — the group detail / edit mode
// import these from the @/data barrel. (saveGroup / publishGroup — the atomic
// commit — are stubbed above with the other group fns.)
export async function createDraftGroup(): Promise<string> { return 'web10/groups/users/me/new-group'; }
export async function slugTaken(): Promise<boolean> { return false; }
// G1: the Media tab's paged read + page size (GroupDetailScreen imports both
// from the @/data barrel).
export const GROUP_MEDIA_PAGE_SIZE = 24;
export async function readGroupMediaPage(groupId: string): Promise<unknown> {
  // G5: the Media tab's insta grid capture — the synthwave-sessions group's
  // media posts (one media_ref each → one grid cell each). Other groups have
  // no media (the empty state).
  if (groupId === 'web10/groups/users/nova/synthwave-sessions') {
    const posts = ['grp-med-1', 'grp-med-2', 'grp-med-3', 'grp-med-4', 'grp-med-5', 'grp-med-6'].map(
      (ref, i) => ({
        _id: `gm-${i + 1}`,
        text: i === 5 ? 'Latest clip from the live set' : 'From the session',
        author_username: i % 2 === 0 ? 'nova' : 'kai',
        author_provider: 'web10',
        created_at: minsAgo(60 * (i + 1)),
        media_refs: [ref],
      }),
    );
    return { posts, hasMore: false, total: posts.length };
  }
  return { posts: [], hasMore: false, total: 0 };
}
// The slug helper (GroupEditMode's slug preview) — same derivation as the real
// data layer.
export function slugify(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
export async function getGroupMembers(): Promise<unknown[]> {
  return [
    { member_key: 'web10/users/nova', role: 'owner' },
    { member_key: 'web10/users/kai', role: 'member' },
    { member_key: 'anyone', role: 'reader' },
  ];
}
// ── Group chat (group-chat.md, D77) ──────────────────────────────────────────
// A seeded group chat so the Messages list + thread render with content. The
// harness user is 'nova' (the mock-wapi token).
const GROUP_CHAT_ID = 'web10/groups/users/nova/chat-the-crew';
export async function getMyGroupChats(): Promise<unknown[]> {
  return [{ groupId: GROUP_CHAT_ID, name: 'The Crew', avatarRef: undefined }];
}
export async function readGroupChatFace(): Promise<unknown> {
  return { name: 'The Crew', avatarRef: undefined };
}
export async function readGroupChatMessages(): Promise<unknown[]> {
  return [
    { _id: 'gc-1', message: 'crew — the new drop is almost ready', sent_at: minsAgo(90), sender_username: 'kai', sender_provider: 'web10', recipient_username: '', recipient_provider: '' },
    { _id: 'gc-2', message: 'sending you the rate card now', sent_at: minsAgo(42), sender_username: 'nova', sender_provider: 'web10', recipient_username: '', recipient_provider: '' },
    { _id: 'gc-3', message: 'the reach on that reel was unreal 🔥', sent_at: minsAgo(6), sender_username: 'luna', sender_provider: 'web10', recipient_username: '', recipient_provider: '' },
  ];
}
// The list preview (paint-on-read, 3.225.0) — the last message, single read.
export async function readGroupChatLastMessage(): Promise<unknown> {
  return { _id: 'gc-3', message: 'the reach on that reel was unreal 🔥', sent_at: minsAgo(6), sender_username: 'luna', sender_provider: 'web10', recipient_username: '', recipient_provider: '' };
}
export async function sendGroupChatMessage(): Promise<unknown> {
  return { _id: 'gc-new', message: '', sent_at: new Date().toISOString(), sender_username: 'nova', sender_provider: 'web10', recipient_username: '', recipient_provider: '' };
}
export async function createGroupChat(): Promise<string> { return GROUP_CHAT_ID; }
export function groupChatRouteKey(groupId: string): string { return `group/${groupId}`; }
export function groupIdFromRouteKey(key: string): string | null {
  return key.startsWith('group/') ? key.slice('group/'.length) : null;
}
export async function getJoinRequests(): Promise<unknown[]> { return []; }
export async function approveJoinRequest(): Promise<unknown> { return { status: 'approved' }; }
export async function denyJoinRequest(): Promise<unknown> { return { status: 'declined' }; }
export async function inviteMember(): Promise<unknown> { return { status: 'invited' }; }
export async function requestJoinGroup(): Promise<unknown> { return { status: 'pending' }; }
export async function leaveGroup(): Promise<unknown> { return { status: 'left' }; }
// Media ref id (the group detail maps post media refs to resolved records).
export function mediaRefId(ref: string | { doc_id?: string }): string {
  return typeof ref === 'string' ? ref : ref.doc_id || '';
}
// Build a MediaRecord from an inline resolved ref (the anon discover path —
// the node returns media inline on the read, so no re-presign is needed).
export function fromResolvedMediaRef(r: {
  doc_id?: string; object_key?: string | null; mime_type?: string | null;
  size_bytes?: number | null; read_url?: string | null; width?: number | null;
  height?: number | null; duration_seconds?: number | null; thumbnail_url?: string | null;
  transcoding_settings?: unknown;
}): unknown {
  return {
    _id: r.doc_id || undefined,
    url: r.read_url || '',
    object_key: r.object_key || undefined,
    created_at: '',
    mime_type: r.mime_type || undefined,
    size_bytes: r.size_bytes || undefined,
    width: r.width || undefined,
    height: r.height || undefined,
    duration_seconds: r.duration_seconds || undefined,
    thumbnail_url: r.thumbnail_url || undefined,
    transcoding_settings: r.transcoding_settings,
  };
}
export function groupDisplayName(groupId: string, name?: string): string {
  if (name) return name;
  const parts = groupId.split('/');
  return parts[parts.length - 1] || groupId;
}

// ── Feed (screenshot seed) ───────────────────────────────────────────────────
// The Feed screen (the D36 knob rack + the follower feed) reads these.
// Seeded so the PR shots render with realistic content and no backend.

interface SeedFeedPost {
  _id: string;
  author_username: string;
  author_provider: string;
  text: string;
  title?: string;
  created_at: string;
  tags?: string[];
  likes: number;
  comments: number;
  reposts: number;
  // The D86 view metrics — impressions (eye) + reach (person), shown under the
  // post. Seeded so the PR shot shows both tallies.
  impressions: number;
  reach: number;
  // A repost (reposts.md): the doc_id of the post this one reposts. The feed
  // renders it as a "reposted" card with the original embedded.
  repost_of?: string;
  // Carried ads (D55 + D57) — the screenshot seed shows the new ad block.
  ad?: unknown;
  node_ad?: unknown;
  // Media refs (doc_ids resolved against DISCOVER_MEDIA) — the feed's video
  // layout (the 9:16 cap) is exercised by fp-vid's portrait clip.
  media_refs?: string[];
}

// A self-contained SVG creative (renders offline, no network) — a gradient
// "product shot" so the ad's media density is visible in the PR shot.
function adCreative(label: string, from: string, to: string, w = 800, h = 450): unknown {
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'>` +
    `<defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'>` +
    `<stop offset='0' stop-color='${from}'/><stop offset='1' stop-color='${to}'/>` +
    `</linearGradient></defs>` +
    `<rect width='${w}' height='${h}' fill='url(#g)'/>` +
    `<text x='40' y='${Math.round(h / 2) + 15}' font-family='sans-serif' font-size='44' font-weight='700' fill='white'>${label}</text>` +
    `</svg>`;
  return {
    doc_id: `media-${label}`,
    object_key: null,
    mime_type: 'image/svg+xml',
    filename: `${label}.svg`,
    size_bytes: 500,
    read_url: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`,
    width: w,
    height: h,
    duration_seconds: null,
    thumbnail_url: null,
  };
}

const FEED_POSTS: SeedFeedPost[] = [
  {
    // A LINK-ONLY post (the link-curation groups shape — New Music): the
    // unfurl turns the bare URL into the provider's player (the spotify
    // oEmbed answer, canned in the harness mock).
    _id: 'fp-unfurl-spotify',
    author_username: 'nova',
    author_provider: 'web10',
    text: 'https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b',
    created_at: minsAgo(0),
    tags: ['music'],
    likes: 41,
    comments: 6,
    reposts: 3,
    impressions: 5210,
    reach: 498,
  },
  {
    // A LINK-ONLY post (the Reading Links shape): the generic OG card —
    // title + the opening prose + the domain (paulgraham.com carries no og
    // tags: the <title> + first-prose fallback, the verified live case).
    _id: 'fp-unfurl-article',
    author_username: 'kai',
    author_provider: 'web10',
    text: 'https://paulgraham.com/greatwork.html',
    created_at: minsAgo(2),
    tags: ['reading'],
    likes: 27,
    comments: 4,
    reposts: 1,
    impressions: 3105,
    reach: 302,
  },
  {
    // A MARKDOWN post (D85) — exercises the <PostBody> renderer's full type
    // scale (heading, bold, list, code, link) so the PR shot shows markdown
    // rendering typeset, not as literal ** / # / - syntax.
    _id: 'fp-md',
    author_username: 'nova',
    author_provider: 'web10',
    title: 'Ship notes',
    text: '## What landed\n\nThe **composer** now writes *markdown* under the hood. Highlights:\n\n- WYSIWYG editor, no syntax\n- typeset on every read surface\n- `zero` node changes\n\nMore at [web10.xyz](https://web10.xyz).',
    created_at: minsAgo(1),
    tags: ['release'],
    likes: 88,
    comments: 9,
    reposts: 2,
    impressions: 12400,
    reach: 1240,
  },
  {
    // A MULTI-PHOTO (2-image) post — the feed's inline carousel (fit="cover").
    // The frame is the first image's ratio (16:9) and the second (9:16) crops
    // to fill it instead of letterboxing — the PR shot verifies the cover
    // behavior on a real image carousel (the "1/2" case).
    _id: 'fp-multi',
    author_username: 'kai',
    author_provider: 'web10',
    text: 'Two plates, one night. Swipe for the second.',
    created_at: minsAgo(3),
    tags: ['food'],
    likes: 64,
    comments: 11,
    reposts: 1,
    media_refs: ['dm-img-a', 'dm-img-b'],
  },
  {
    // A PORTRAIT (9:16) video post — the transcoded (hls) path, the case that
    // used to render a full-width 9:16 box in the feed (~1.78× the card tall).
    // The feed caps it to ≤60vh + centers it in a black letterbox (the PR shot
    // verifies the cap).
    _id: 'fp-vid',
    author_username: 'luna',
    author_provider: 'web10',
    text: 'Studio b-roll — the way it actually looks between takes.',
    created_at: minsAgo(2),
    tags: ['video'],
    likes: 156,
    comments: 19,
    reposts: 4,
    media_refs: ['dm-portrait2'],
  },
  {
    // A REPOST (reposts.md): the signed-in user ('me') amplifying luna's post
    // with a comment. Renders the "reposted" badge + the quote + the embedded
    // original (readPostById('fp-2')).
    _id: 'fp-repost',
    author_username: 'me',
    author_provider: 'web10',
    text: 'This is the pitch in one post. No algorithm between the creator and the fan — that is the whole thing.',
    created_at: minsAgo(4),
    repost_of: 'fp-2',
    likes: 12,
    comments: 3,
    reposts: 0,
  },
  {
    // The signed-in user's own post (token username 'me') — renders the
    // owner kebab menu (Share / Edit / Make private / Delete) on the card.
    _id: 'fp-0',
    author_username: 'me',
    author_provider: 'web10',
    text: 'Rack is finally quiet — swapped the PSUs and the whole thing idles cold. Server room, but make it cozy.',
    created_at: minsAgo(12),
    tags: ['homelab', 'server'],
    likes: 42,
    comments: 7,
    reposts: 0,
  },
  {
    _id: 'fp-1',
    author_username: 'nova',
    author_provider: 'web10',
    text: 'Late night synth session — the new drop is almost ready. Feedback welcome 🎧',
    created_at: minsAgo(38),
    tags: ['music', 'synthwave'],
    likes: 128,
    comments: 24,
    reposts: 0,
    // A creator ad (violet "Ad" dressing) with a media creative — the
    // `post` FORMAT (ad-improvements.md): it renders as its OWN card, next in
    // line after fp-1 in the feed, not inside the post.
    ad: {
      _id: 'ad-nova-1',
      text: 'The analog synth I use for everything — linked below.',
      created_at: minsAgo(30),
      media_refs: [adCreative('NOVA-1S', '#8b5cf6', '#2e1065')],
      offer: {
        kind: 'affiliate',
        partner: 'SynthLab',
        link: 'https://synthlab.example/nova-1s?ref=nova',
        cta: 'Check it out',
        disclosure: 'I may earn a commission from this link.',
      },
      status: 'active',
      author_username: 'nova',
      variant: 'creator',
      format: 'post',
    },
  },
  {
    _id: 'fp-2',
    author_username: 'luna',
    author_provider: 'web10',
    text: 'Behind the scenes from the studio day. The new series drops Friday — no algorithm between you and the post, it just arrives.',
    created_at: minsAgo(60 * 5),
    tags: ['creators', 'behind-the-scenes'],
    likes: 342,
    comments: 51,
    reposts: 0,
    // BOTH ads present (D57): the creator's pinned ad (inline — the compact
    // AdBlock under the post) + the node's ad (`post` FORMAT — its own card,
    // next in line after the post).
    ad: {
      _id: 'ad-luna-1',
      text: 'My favorite studio mic, on everything.',
      media_refs: [adCreative('AERO M2', '#7c3aed', '#4c1d95')],
      offer: {
        kind: 'affiliate',
        partner: 'Aero Audio',
        link: 'https://aero.example/m2?ref=luna',
        cta: 'Shop it',
        disclosure: 'I may earn a commission from this link.',
      },
      status: 'active',
      author_username: 'luna',
      variant: 'creator',
      format: 'inline',
    },
    node_ad: {
      _id: 'node-ad-1',
      text: 'WorkflowCo — the tool our whole node runs on.',
      created_at: minsAgo(45),
      media_refs: [adCreative('WORKFLOWCO', '#f59e0b', '#78350f', 450, 800)],
      offer: {
        kind: 'direct',
        partner: 'WorkflowCo',
        link: 'https://workflowco.example?ref=node',
        cta: 'Learn more',
        disclosure: 'Sponsored by this node.',
      },
      status: 'active',
      author_username: 'nodeops',
      variant: 'node',
      format: 'post',
    },
  },
  {
    _id: 'fp-3',
    author_username: 'kai',
    author_provider: 'web10',
    text: 'Lo-fi study room is live. Headphones on, world off.',
    created_at: minsAgo(60 * 26),
    tags: ['music', 'study'],
    likes: 87,
    comments: 12,
    reposts: 0,
  },
];

export async function readFeed(): Promise<unknown[]> { return FEED_POSTS; }
// The cursor-paginated feed read (3.72.0) — FeedScreen's data source. Returns
// the seeded posts as a single page (no more). The real read serves
// media_refs PRE-RESOLVED (objects with read_url + dims + transcoding_settings
// — the feed filters out bare string refs), so the harness resolves string
// refs against DISCOVER_MEDIA here, the same way the node's read does.
export async function readFeedPage(): Promise<unknown> {
  if (new URLSearchParams(window.location.search).has('feed-player-repair')) {
    return { posts: await readDiscoverFeed(), has_more: false, next_cursor: null };
  }
  if (new URLSearchParams(window.location.search).get('discover-inline-audio') === '1') {
    return { posts: await readDiscoverFeed(), has_more: false, next_cursor: null };
  }
  if (new URLSearchParams(window.location.search).get('feedError') === '1') {
    throw new Error('Screenshot fixture: Following feed unavailable');
  }
  // D125 screenshot fixture: ?essay-post=1 prepends the essay-length,
  // text-only post (the operator's "a post that takes over the feed" case).
  const seedPosts = new URLSearchParams(window.location.search).get('essay-post') === '1'
    ? [{
        _id: 'fp-essay',
        author_username: 'kai',
        author_provider: 'web10',
        title: ESSAY_VIDEO_POST.title,
        text: ESSAY_TEXT,
        created_at: minsAgo(35),
        tags: ['story'],
        likes: 214,
        comments: 37,
        reposts: 5,
        impressions: 18200,
        reach: 3100,
      }, ...FEED_POSTS]
    : FEED_POSTS;
  const posts = seedPosts.map((p) => {
    if (!p.media_refs?.length) return p;
    // The real read serves media_refs as ResolvedMediaRef objects (doc_id +
    // read_url + dims + transcoding_settings) — the feed's
    // fromResolvedMediaRef expects that shape, so map the media records
    // (which key on _id/url) onto it.
    const resolved = p.media_refs
      .map((id) => {
        const m = DISCOVER_MEDIA[id];
        if (!m) return null;
        return {
          doc_id: m._id,
          object_key: m.object_key ?? null,
          mime_type: m.mime_type,
          size_bytes: m.size_bytes ?? null,
          read_url: m.url,
          width: m.width ?? null,
          height: m.height ?? null,
          duration_seconds: m.duration_seconds ?? null,
          thumbnail_url: m.thumbnail_url ?? null,
          transcoding_settings: m.transcoding_settings ?? null,
        };
      })
      .filter(Boolean);
    return { ...p, media_refs: resolved };
  });
  const actingFixture = new URLSearchParams(window.location.search).get('acting') === '1';
  const groupPost = {
    _id: 'acting-post',
    author_key: 'web10/groups/users/me/studio',
    author_username: 'studio',
    author_provider: 'web10',
    posted_by: 'me',
    profile: { display_name: 'Northstar Studio' },
    group_identity: { name: 'Northstar Studio' },
    text: 'New work from the studio. One shared identity, with the person who published it preserved in the audit trail.',
    created_at: new Date().toISOString(),
    likes: 12,
    comments: 0,
    reposts: 2,
  };
  return { posts: actingFixture ? [groupPost, ...posts] : posts, has_more: false, next_cursor: null };
}
export async function getFeedGroups(): Promise<string[]> {
  return FEED_POSTS.map((p) => `web10/groups/users/${p.author_username}/followers`);
}
export async function readFeedEngagement(): Promise<{ likes: Record<string, number>; comments: Record<string, number> }> {
  const likes: Record<string, number> = {};
  const comments: Record<string, number> = {};
  for (const p of FEED_POSTS) {
    likes[p._id] = p.likes;
    comments[p._id] = p.comments;
  }
  return { likes, comments };
}
// The exact per-post engagement counts (the safe-query ref pattern the feed's
// readFeedPage runs and the Shorts lens now shares with it). Seeded from the
// feed posts the same way readFeedEngagement is.
export async function readFeedEngagementCounts(postIds: string[]): Promise<{ likes: Record<string, number> | null; dislikes: Record<string, number> | null; comments: Record<string, number> | null }> {
  const likes: Record<string, number> = {};
  const dislikes: Record<string, number> = {};
  const comments: Record<string, number> = {};
  for (const p of [...FEED_POSTS, ...DISCOVER_POSTS]) {
    const id = p._id as string;
    likes[id] = (p.likes as number) || 0;
    dislikes[id] = 0;
    comments[id] = (p.comments as number) || 0;
  }
  return { likes, dislikes, comments };
}
// The reader's own like/dislike per feed post (the feed's initial-state load).
// Seeded so the PR shot shows a filled heart on the first post.
export async function readFeedReactions(postIds: string[]): Promise<{ liked: Record<string, boolean>; disliked: Record<string, boolean>; reposted: Record<string, boolean> }> {
  const liked: Record<string, boolean> = {};
  const disliked: Record<string, boolean> = {};
  const reposted: Record<string, boolean> = {};
  for (const id of postIds) {
    if (id === 'fp-1') liked[id] = true;
  }
  return { liked, disliked, reposted };
}

// ── Discover (screenshot seed) ───────────────────────────────────────────────
// The Discover screen (the D36 board: knob rack + ranked posts + the YouTube
// view toggle) reads these. Seeded so the PR shots render the real card +
// video layouts with no backend. Media are self-contained SVG creatives
// (offline, no network) — a landscape clip, a portrait clip (the 9:16 case
// that stresses the layout), and an image.

interface SeedDiscoverPost {
  _id: string;
  author_key?: string;
  group_identity?: { name: string };
  avatar_url?: string;
  author: string;
  author_username: string;
  author_provider: string;
  /** The D82 headline (the seeded board posts are caption-only; the D125
    *  essay fixture carries one — the watch page's title + description). */
  title?: string;
  text: string;
  created_at: string;
  tags?: string[];
  likes: number;
  comments: number;
  reposts: number;
  media_refs?: string[];
  // Carried ads (D55 + D57) — the screenshot seed shows both ad formats:
  // dp-1 carries a `post`-format creator ad (renders as its own card, next in
  // line after the post on the Hot Gossip board).
  ad?: unknown;
}

function creative(label: string, w: number, h: number, from: string, to: string, mime = 'video/mp4'): Record<string, unknown> {
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'>` +
    `<defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'>` +
    `<stop offset='0' stop-color='${from}'/><stop offset='1' stop-color='${to}'/>` +
    `</linearGradient></defs>` +
    `<rect width='${w}' height='${h}' fill='url(#g)'/>` +
    `<text x='40' y='${Math.round(h / 2)}' font-family='sans-serif' font-size='${Math.round(h / 8)}' font-weight='700' fill='white'>${label}</text>` +
    `</svg>`;
  const dataUrl = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  return {
    _id: `dm-${label}`,
    url: dataUrl,
    object_key: null,
    created_at: minsAgo(60),
    mime_type: mime,
    size_bytes: 500,
    width: w,
    height: h,
    duration_seconds: mime.startsWith('video/') ? 42 : null,
    thumbnail_url: dataUrl,
  };
}

// Media records keyed by the doc_id the post's media_refs point at. The _id
// must match the key (and the post's ref) — the discover screen filters
// resolved media by `m._id === the post's ref doc_id`.
const DISCOVER_MEDIA: Record<string, Record<string, unknown>> = {
  'dm-landscape': { ...creative('LIVE SET', 1280, 720, '#8b5cf6', '#2e1065'), _id: 'dm-landscape' },
  'dm-portrait': { ...creative('VERTICAL', 720, 1280, '#7c3aed', '#4c1d95'), _id: 'dm-portrait' },
  'dm-clip3': { ...creative('STILL', 1600, 900, '#a78bfa', '#1e1b4b'), _id: 'dm-clip3' },
  'dm-portrait2': {
    ...creative('STUDIO', 720, 1280, '#0ea5e9', '#0c4a6e'),
    _id: 'dm-portrait2',
    // Transcoded (D44) — the source the node serves for real uploads
    // (status done + a minted manifest_url → the hls path). The Shorts
    // capture must exercise this: it is the path that used to render the
    // full control rack in a 280px column instead of filling the slide.
    transcoding_settings: {
      status: 'done',
      manifest_url: '/v3/media/hls/manifest?doc_id=dm-portrait2&sig=harness',
      variants: [{ width: 540, height: 960 }],
    },
  },
  'dm-portrait3': { ...creative('BACKSTAGE', 720, 1280, '#f59e0b', '#78350f'), _id: 'dm-portrait3' },
  // Two IMAGE (not video) creatives at DIFFERENT ratios — the feed's
  // multi-photo carousel (fit="cover") frame is the FIRST item's ratio, so the
  // second (portrait) crops to fill it instead of letterboxing. The PR shot
  // verifies the cover behavior on a real image carousel.
  'dm-img-a': { ...creative('PLATE ONE', 1280, 720, '#8b5cf6', '#2e1065', 'image/png'), _id: 'dm-img-a' },
  'dm-img-b': { ...creative('PLATE TWO', 720, 1280, '#0ea5e9', '#0c4a6e', 'image/png'), _id: 'dm-img-b' },
  // A TALL single image (9:16) — the discover board's "photobox" case: a
  // portrait photo whose reserved frame is capped at 60vh. The PR shot verifies
  // the frame is centered (not left-aligned with a black gap on the right).
  'dm-tallimg': { ...creative('TALL SHOT', 720, 1280, '#f59e0b', '#78350f', 'image/png'), _id: 'dm-tallimg' },
  // The post-format ad's creative (dp-1's attached ad) — a distinct image so
  // the ad card reads as its own post, not a repeat of the post's media.
  'dm-ad-synth': { ...creative('NOVA-1S', 1280, 720, '#8b5cf6', '#2e1065', 'image/png'), _id: 'dm-ad-synth' },
  // The FEED's ad creatives (the inline adCreative SVGs) — keyed by the
  // doc_id adCreative() mints (`media-<label>`) so the post-format ad cards'
  // media resolves through resolveMediaRefs, the same way the node's read
  // serves pre-resolved refs.
  ...Object.fromEntries(
    [
      ['media-NOVA-1S', adCreative('NOVA-1S', '#8b5cf6', '#2e1065')],
      ['media-AERO M2', adCreative('AERO M2', '#7c3aed', '#4c1d95')],
      ['media-WORKFLOWCO', adCreative('WORKFLOWCO', '#f59e0b', '#78350f', 450, 800)],
    ].map(([id, rec]) => {
      const r = rec as Record<string, unknown>;
      // PostAdMedia reads `url` / `thumbnail_url` (the MediaRecord shape) —
      // adCreative mints `read_url`, so normalize here.
      return [id, { ...r, _id: id, url: r.read_url, thumbnail_url: r.read_url }];
    }),
  ),
};

// Profile face media (avatar + banner + the owner's posts' media) — the
// profile face lightbox's pick-from-your-posts grid. Image creatives (the
// picker renders <img> for image mime types).
const FACE_MEDIA: Record<string, Record<string, unknown>> = {
  'face-avatar': { ...creative('NOVA', 640, 640, '#8b5cf6', '#2e1065', 'image/png'), _id: 'face-avatar' },
  'face-banner': { ...creative('BANNER', 1600, 400, '#7c3aed', '#4c1d95', 'image/png'), _id: 'face-banner' },
  'face-post-1': { ...creative('DROP', 1280, 720, '#a78bfa', '#1e1b4b', 'image/png'), _id: 'face-post-1' },
  'face-post-2': { ...creative('STUDIO', 720, 1280, '#8b5cf6', '#3b0764', 'image/png'), _id: 'face-post-2' },
  'face-post-3': { ...creative('SET', 1600, 900, '#c4b5fd', '#312e81', 'image/png'), _id: 'face-post-3' },
  // Group faces (D60) for the My Groups list capture — a mix of face states so
  // the shot shows real cover+avatar, banner-only, and the gradient fallback.
  'grp-banner-nova': { ...creative('SYNTHWAVE', 1600, 400, '#7c3aed', '#1e1b4b', 'image/png'), _id: 'grp-banner-nova' },
  'grp-avatar-nova': { ...creative('SYNTH', 640, 640, '#8b5cf6', '#2e1065', 'image/png'), _id: 'grp-avatar-nova' },
  'grp-banner-luna': { ...creative('CREATOR', 1600, 400, '#f59e0b', '#78350f', 'image/png'), _id: 'grp-banner-luna' },
  'grp-banner-kai': { ...creative('LO-FI', 1600, 400, '#0ea5e9', '#0c4a6e', 'image/png'), _id: 'grp-banner-kai' },
};

// Group media posts (G5: the Media tab's insta grid capture) — the seeded
// grid for the synthwave-sessions group. A mix of image + video cells so the
// shot shows both the plain image cell and the video cell with the play
// overlay. The grid renders one cell per media_ref (flattened).
const GROUP_MEDIA: Record<string, Record<string, unknown>> = {
  'grp-med-1': { ...creative('LIVE SET', 1280, 1280, '#8b5cf6', '#2e1065', 'image/png'), _id: 'grp-med-1' },
  'grp-med-2': { ...creative('STUDIO', 1280, 1280, '#7c3aed', '#4c1d95', 'image/png'), _id: 'grp-med-2' },
  'grp-med-3': { ...creative('DROP', 1280, 1280, '#a78bfa', '#1e1b4b', 'image/png'), _id: 'grp-med-3' },
  'grp-med-4': { ...creative('SET', 1280, 1280, '#c4b5fd', '#312e81', 'image/png'), _id: 'grp-med-4' },
  'grp-med-5': { ...creative('BACKSTAGE', 1280, 1280, '#f59e0b', '#78350f', 'image/png'), _id: 'grp-med-5' },
  'grp-med-6': { ...creative('CLIP', 1280, 1280, '#0ea5e9', '#0c4a6e'), _id: 'grp-med-6' },
};

// D125 screenshot fixture — the ESSAY-length post (the operator's "text that
// goes on forever" case: 20+ lines of a post body / a video description that
// must not dominate the feed or the watch page). An ORIGINAL long-form prose
// fixture (the screenshot the operator sent was a real person's story — it is
// not reproduced here). Two shapes: the text-only feed post (?essay-post=1
// prepends it to the Following board) and the video post (deep-linked at
// /watch/dp-essay + the post-detail-essay lightbox capture — the description
// case).
export const ESSAY_TEXT = [
  'The morning the ferry came back empty, I understood something about the long way around. It had been running that harbor line for thirty-one years, and when it finally stopped, nobody on the dock seemed surprised. The water just kept coming in, and the boats kept leaving, and the line simply was not there anymore.',
  'I had made the crossing four times that winter, always with a package of something — coffee, a hardcover book, a coil of rope that had outlived two boats. The ticket was the price of a coffee. The crossing was twenty minutes of grey water and a pilot who nodded at me every time, which I took to mean I was becoming furniture, and then I understood it meant I was becoming part of the route.',
  'When the line died, the supply run became a problem. The shop on the island kept its usual hours for a while, out of habit, and then the shelves started going quiet. Salt ran out first, because salt is the one thing nobody thinks about until it is gone. After that it was batteries, then the good coffee, then the rope.',
  'So I started walking the long way. Not around the bay — that was a full day and a half, with the cliff path and the two bridges that were only open to light traffic. I meant the long way in the other sense: the way that took me through three towns I had passed but never entered, each one with its own version of the story about the island and the ferry and the year the water rose.',
  'In the first town, the story was about the pilot. They told me he had been offered a dock position on the mainland and had refused, because the job was the boat, and the boat was not a job. In the second town, the story was about the island. They told me the island was where the old lamps were made, the ones with the wide glass, and that the whole harbor used to glow at night with them.',
  'In the third town there was no story, just a woman at a counter who poured me coffee and said, the ferry comes back when the boats do. I asked which boats. She said the ones that still need to be where they are. It was the best thing anyone had told me all winter, and I have thought about it more than I would like to admit.',
  'The long way taught me the arithmetic of supply. A loaf of bread is four dollars in the harbor town and nine dollars on the island, and the difference is not profit, the difference is the crossing. When the crossing disappears, the island prices do not fall. They hold, and then they fall, and then the shop closes, and then the price of bread is the price of the trip you make to get it, which is a number no register can print.',
  'I carried the rope back the long way, and the coil did not change. That is the thing about rope: it does not know it has been moved. It only knows it is wet, and that it will be dry by morning, and that somewhere along the length of it there is a knot that was tied by a hand that was in a hurry, and a knot that was tied by a hand that was not.',
  'The books came back to the island in batches now, by anyone who was already going. I started a list on the shop counter, and the list became the point. Not the books — the list. A list is a promise with a margin. You can cross things off. You can write new things in. The island could have the books whenever the next boat was going anyway, and in the meantime the list was holding the shape of what would come.',
  'Winter did the rest of its work. The harbor froze in the shallow places, and the deep places went under, and the pilot, I heard, took the ferry for a last slow loop around the island, one circuit, engine on, horn off. He was not selling the boat. He was walking it out.',
  'In the spring the new line announced itself the old way: a schedule on the shop counter, laminated, with the times in a font that had not changed in a decade. The first crossing back was the quiet one. Twenty minutes of grey water. The new pilot nodded at me, and I nodded back, and I understood it was not the same nod, and that it was the same nod anyway, and that the line did not care which.',
  'I have been making the crossing the short way ever since. The package is usually coffee. Sometimes the rope, if someone on the island is in a hurry and has a knot they are not sure about. The ticket is the price of a coffee, and the water is grey, and the line is there, and that is the whole point of a line: not the crossing, but the fact that you can cross, on a schedule, for the price of coffee, with a nod.',
].join('\n\n');

const ESSAY_VIDEO_POST: SeedDiscoverPost = {
  _id: 'dp-essay',
  author: 'kai',
  author_username: 'kai',
  author_provider: 'web10',
  title: 'The long way around',
  text: ESSAY_TEXT,
  created_at: minsAgo(35),
  tags: ['story', 'video'],
  likes: 214,
  comments: 37,
  reposts: 5,
  media_refs: ['dm-landscape'],
};

const DISCOVER_POSTS: SeedDiscoverPost[] = [
  {
    _id: 'dp-1',
    author: 'nova',
    author_key: 'web10/groups/users/nova/northstar',
    group_identity: { name: 'Northstar Studio' },
    avatar_url: creative('NS', 400, 400, '#8b5cf6', '#2e1065', 'image/png').url as string,
    author_username: 'nova',
    author_provider: 'web10',
    text: 'Late night synth session — the new drop is almost ready. Feedback welcome 🎧',
    created_at: minsAgo(38),
    tags: ['music', 'synthwave', 'video'],
    likes: 128,
    comments: 24,
    reposts: 3,
    media_refs: ['dm-landscape'],
    // A `post`-format creator ad (ad-improvements.md): it rides dp-1 but
    // renders as its OWN card, next in line after dp-1 on the Hot Gossip
    // board — "just another post" with the Ad badge + disclosure.
    ad: {
      _id: 'ad-nova-post',
      text: 'The analog synth I use for everything — linked below.',
      created_at: minsAgo(30),
      media_refs: ['dm-ad-synth'],
      offer: {
        kind: 'affiliate',
        partner: 'SynthLab',
        link: 'https://synthlab.example/nova-1s?ref=nova',
        cta: 'Check it out',
        disclosure: 'I may earn a commission from this link.',
      },
      status: 'active',
      author_username: 'nova',
      variant: 'creator',
      format: 'post',
    },
  },
  {
    _id: 'dp-2',
    author: 'luna',
    author_username: 'luna',
    author_provider: 'web10',
    text: 'Vertical cut from the studio day. The new series drops Friday — no algorithm between you and the post.',
    created_at: minsAgo(60 * 5),
    tags: ['creators', 'video'],
    likes: 342,
    comments: 51,
    reposts: 12,
    media_refs: ['dm-portrait'],
  },
  {
    _id: 'dp-3',
    author: 'kai',
    author_username: 'kai',
    author_provider: 'web10',
    text: 'Lo-fi study room is live. Headphones on, world off.',
    created_at: minsAgo(60 * 26),
    tags: ['study', 'video'],
    likes: 87,
    comments: 12,
    reposts: 0,
    media_refs: ['dm-clip3'],
  },
  {
    _id: 'dp-4',
    author: 'nova',
    author_username: 'nova',
    author_provider: 'web10',
    text: 'Three frames from the set — swipe through the full run.',
    created_at: minsAgo(12),
    tags: ['synthwave', 'video'],
    likes: 210,
    comments: 33,
    reposts: 8,
    media_refs: ['dm-landscape', 'dm-portrait', 'dm-clip3'],
  },
  {
    _id: 'dp-5',
    author: 'luna',
    author_username: 'luna',
    author_provider: 'web10',
    text: 'Studio b-roll — the way it actually looks between takes.',
    created_at: minsAgo(90),
    tags: ['short', 'video'],
    likes: 156,
    comments: 19,
    reposts: 4,
    media_refs: ['dm-portrait2'],
  },
  {
    _id: 'dp-6',
    author: 'kai',
    author_username: 'kai',
    author_provider: 'web10',
    text: 'Backstage before the stream. 3… 2… 1…',
    created_at: minsAgo(200),
    tags: ['short', 'video'],
    likes: 98,
    comments: 11,
    reposts: 2,
    media_refs: ['dm-portrait3'],
  },
  {
    // A TALL (9:16) single-image post — the board's "photobox" case. The
    // reserved frame is capped at 60vh; the PR shot verifies it is centered
    // (not left-aligned with a black gap on the right).
    _id: 'dp-tall',
    author: 'nova',
    author_username: 'nova',
    author_provider: 'web10',
    text: 'Full-length rack shot — the whole thing, top to bottom.',
    created_at: minsAgo(150),
    tags: ['homelab'],
    likes: 54,
    comments: 6,
    reposts: 0,
    media_refs: ['dm-tallimg'],
  },
];

// The discover board read — the watch page's "What's next" source. The real
// read serves media_refs PRE-RESOLVED (objects with read_url + dims +
// transcoding_settings — the node's resolve_media_urls_in_docs), so the harness
// resolves string refs against DISCOVER_MEDIA here, the same way readFeedPage
// does. The watch page builds its queue's media map from these inline refs
// (no second media round-trip), so the mock must carry them.
export async function readDiscoverFeed(): Promise<unknown[]> {
  if (new URLSearchParams(window.location.search).has('feed-player-repair')) {
    const track = MUSIC_TRACKS[0];
    return [...[MUSIC_TRACKS[0], MUSIC_TRACKS[1], MUSIC_TRACKS[6]].map(item => ({ ...item.post, visibility: 'public', media_refs: [{ doc_id: item.media._id, read_url: item.media.url, mime_type: item.media.mime_type, thumbnail_url: item.artworkUrl }] })),
      { ...DISCOVER_POSTS[0], _id: 'ordinary-audio', title: 'A studio voice note', tags: [], ad: undefined, media_refs: [{ doc_id: 'note', read_url: track.media.url, mime_type: 'audio/wav' }] },
      { ...DISCOVER_POSTS[0], _id: 'ordinary-video', title: 'A studio video', tags: [], ad: undefined, media_refs: [{ doc_id: 'video', read_url: MUSIC_TRACKS[6].media.url, mime_type: 'video/mp4', width: 160, height: 90, thumbnail_url: MUSIC_TRACKS[6].media.thumbnail_url }] }];
  }
  if (new URLSearchParams(window.location.search).get('discover-inline-audio') === '1') {
    return [{ ...DISCOVER_POSTS[0], _id: 'inline-audio-fixture', title: 'Livery Stable Blues — audio renderer fixture',
      text: 'Synthetic one-second silent recording. Real inline audio controls, not a loading placeholder.',
      profile: { display_name: DISCOVER_POSTS[0].group_identity?.name },
      tags: ['music'], ad: undefined, media_refs: [{ doc_id: 'inline-audio', read_url: MUSIC_TRACKS[0].media.url,
        mime_type: 'audio/wav', duration_seconds: 1,
        thumbnail_url: new URLSearchParams(window.location.search).get('discover-inline-art') === '1' ? MUSIC_TRACKS[0].media.thumbnail_url : undefined }] }];
  }
  const prepared = new URLSearchParams(window.location.search).get('discover-prepared-faces') === '1';
  // D125 screenshot fixture: ?essay-video=1 prepends the essay-description
  // video post to the board (the video-description "See more" capture).
  const boardSeeds = new URLSearchParams(window.location.search).get('essay-video') === '1'
    ? [ESSAY_VIDEO_POST, ...DISCOVER_POSTS]
    : DISCOVER_POSTS;
  return boardSeeds.map((seed) => {
    // Synthetic already-resolved face fixture, not a production query or
    // latency measurement. discover-face-state=pending holds only identity.
    const p = !prepared || seed.author_key?.includes('/groups/') ? seed : {
      ...seed, profile: { display_name: `${seed.author_username.charAt(0).toUpperCase()}${seed.author_username.slice(1)} Studio` },
      avatar_url: creative(seed.author_username.slice(0, 2).toUpperCase(), 96, 96, '#134e4a', '#0f766e', 'image/png').url as string,
    };
    if (!p.media_refs?.length) return p;
    const resolved = p.media_refs
      .map((id) => {
        const m = DISCOVER_MEDIA[id];
        if (!m) return null;
        return {
          doc_id: m._id,
          object_key: m.object_key ?? null,
          mime_type: m.mime_type,
          size_bytes: m.size_bytes ?? null,
          read_url: m.url,
          width: m.width ?? null,
          height: m.height ?? null,
          duration_seconds: m.duration_seconds ?? null,
          thumbnail_url: m.thumbnail_url ?? null,
          transcoding_settings: m.transcoding_settings ?? null,
        };
      })
      .filter(Boolean);
    return { ...p, media_refs: resolved };
  });
}
export async function resolveDiscoverProfiles(posts: unknown[]): Promise<unknown[]> {
  if (new URLSearchParams(window.location.search).get('discover-face-state') === 'pending') return new Promise(() => {});
  return posts;
}
// The Shorts feed (shorts.md): the discover board filtered to genuine shorts —
// a post whose single media is a REAL 9:16 video, re-derived from the resolved
// media (the render-time gate), not the client-asserted `short` tag.
export async function readShortsFeed(): Promise<{ post: unknown; media: unknown }[]> {
  if (new URLSearchParams(window.location.search).has('video-sound')) {
    return ['dp-2', 'dp-4'].map((id, index) => ({
      post: { ...DISCOVER_POSTS[index], _id: id, visibility: 'public', tags: [], media_refs: [`sound-video-${index}`] },
      media: { ...MUSIC_TRACKS[6].media, _id: `sound-video-${index}`, width: 90, height: 160, thumbnail_url: MUSIC_TRACKS[index].artworkUrl },
    }));
  }
  const shorts: { post: unknown; media: unknown }[] = [];
  for (const p of DISCOVER_POSTS) {
    if (!p.media_refs?.length) continue;
    const media = p.media_refs.map((id) => DISCOVER_MEDIA[id]).filter(Boolean);
    const vertical = media.filter(
      (m) => (m.mime_type as string)?.startsWith('video/') && m.width && m.height && m.width < m.height,
    );
    if (vertical.length === 1 && p.media_refs.length === 1) {
      const named = new URLSearchParams(window.location.search).get('short-author-names') === '1';
      const post = !named ? p : p._id === 'dp-2' ? {
        ...p, author_key: 'web10/groups/users/me/new-group-5', author_username: 'new-group-5',
        group_identity: { name: 'Century Club Movies' },
      } : { ...p, profile: { display_name: p.author_username === 'luna' ? 'Luna Rivera' : 'Kai Morgan' } };
      const description = p._id === 'dp-2' && new URLSearchParams(window.location.search).get('short-description-preview') === '1';
      shorts.push({ post: description ? { ...post, title: 'A night at the movies', text: [
        'A **classic film**, a room full of friends, and no algorithm between us.',
        '## Tonight at Century Club',
        'Join us for a restored silent classic and a conversation about the people who made it. The short is only the invitation — the full story belongs here.',
        '- Bring a friend\n- Stay for the discussion\n- [Visit the movie club](https://example.com/movies)',
        '> Great films deserve more than a ten-second caption.',
        'Find the schedule, screening notes and our next watch party at https://example.com/schedule. This is a synthetic screenshot fixture, not a live event.',
        'We will talk about the photography, the score and the scenes that stay with you long after the credits. Everyone is welcome, whether you have seen the film a dozen times or are discovering it tonight.',
      ].join('\n\n') } : post, media: vertical[0] });
    }
  }
  return shorts;
}
// The paged Shorts read (the wall's infinite scroll). The harness returns the
// full seeded wall as one page (hasMore false — no sentinel in the capture).
export async function readShortsPage(): Promise<{ shorts: { post: unknown; media: unknown }[]; hasMore: boolean }> {
  return { shorts: await readShortsFeed(), hasMore: false };
}
// The Discover screen resolves a post's media_refs to MediaRecords. The mock
// maps the seeded doc_ids to the creatives above (url + thumbnail + dims).
export async function resolveMediaRefs<T>(refs: T[]): Promise<T[]> {
  const out: T[] = [];
  for (const r of refs) {
    const id = typeof r === 'string' ? r : (r as { doc_id?: string }).doc_id || '';
    // PROFILE_MEDIA / FACE_MEDIA are declared later in the module (the profile
    // seed sections) — safe: the lookup runs at call time, after the module is
    // evaluated.
    const rec = DISCOVER_MEDIA[id] ?? PROFILE_MEDIA[id] ?? FACE_MEDIA[id] ?? GROUP_MEDIA[id];
    if (rec) out.push(rec as T);
  }
  return out;
}
export async function readUserProfile(): Promise<unknown> {
  // A real avatar_ref so the watch page's author row resolves a face (the
  // avatar is resolved from the profile's avatar_ref via resolveMediaRefs —
  // the D83 fix for the overlay's broken mediaMap lookup).
  // Profile pins (profile-pins.md): nova holds dp-1 up — it is on the visitor's
  // main read, so the visitor captures show the held-up post first (badge in
  // the grid, the "Pinned" overline in the feed) with no owner menu.
  return { display_name: 'Nova', username: 'nova', provider: 'web10', avatar_ref: 'face-avatar', bio: 'Synthwave producer', pinned_post_ids: ['dp-1'] };
}
// The watch page's author read (the overlay's "recent posts" strip) — the
// author's public posts (a couple of the seeded discover posts by them).
export async function readUserPublicProfile(username?: string): Promise<unknown> {
  const posts = DISCOVER_POSTS.filter((p) => p.author_username === username).map((p) => ({
    _id: p._id,
    text: p.text,
    created_at: p.created_at,
    tags: p.tags,
    author_username: p.author_username,
    author_provider: p.author_provider,
    media_refs: p.media_refs,
    likes: p.likes,
    comments: p.comments,
    reposts: p.reposts,
  }));
  return { posts, avatarUrl: undefined, bannerUrl: undefined };
}
// The watch page's "am I following X?" — false by default (the Follow button
// shows, not Following).
export async function isFollowing(): Promise<boolean> { return false; }
export async function lookupUserProfile(username?: string): Promise<unknown> {
  // Return a face for the seeded peers so the DM compose preview renders.
  const peer = PEERS.find((p) => p.username === username);
  if (peer) {
    return {
      username: peer.username,
      provider: peer.provider,
      display_name: peer.display_name,
      bio: 'Creator on web10',
      avatar_url: creative(peer.display_name.split(' ')[0].toUpperCase(), 400, 400, '#8b5cf6', '#2e1065', 'image/png').url,
    };
  }
  return null;
}
// A repost's embed (reposts.md) reads the original by doc_id. The harness
// returns the seeded feed post that the repost references (fp-2 = luna's post),
// so the "reposted" card renders the embedded original. The watch page's
// primary read (a discover post, e.g. dp-1) also lands here — the author is
// derived from the doc's author_key (fromV3DocToPost), matching the node.
export async function readPostById(docId: string): Promise<unknown> {
  // The D125 essay fixture (/watch/dp-essay — the video-description capture):
  // not part of the seeded board, answered by id only (media PRE-resolved,
  // the API read path's shape, so the watch player paints on the one read).
  if (docId === ESSAY_VIDEO_POST._id) {
    const resolved = (ESSAY_VIDEO_POST.media_refs ?? [])
      .map((id) => {
        const m = DISCOVER_MEDIA[id];
        if (!m) return null;
        return {
          doc_id: m._id,
          object_key: m.object_key ?? null,
          mime_type: m.mime_type,
          size_bytes: m.size_bytes ?? null,
          read_url: m.url,
          width: m.width ?? null,
          height: m.height ?? null,
          duration_seconds: m.duration_seconds ?? null,
          thumbnail_url: m.thumbnail_url ?? null,
          transcoding_settings: m.transcoding_settings ?? null,
        };
      })
      .filter(Boolean);
    return {
      _id: ESSAY_VIDEO_POST._id,
      title: ESSAY_VIDEO_POST.title,
      text: ESSAY_VIDEO_POST.text,
      created_at: ESSAY_VIDEO_POST.created_at,
      tags: ESSAY_VIDEO_POST.tags,
      author_username: ESSAY_VIDEO_POST.author_username,
      author_provider: ESSAY_VIDEO_POST.author_provider,
      media_refs: resolved,
      profile: { display_name: 'Kai' },
    };
  }
  const p = FEED_POSTS.find((x) => x._id === docId);
  if (!p) {
    const d = DISCOVER_POSTS.find((x) => (x._id as string) === docId);
    if (!d) return null;
    return {
      _id: d._id,
      text: d.text,
      created_at: d.created_at,
      tags: d.tags,
      author_username: d.author_username,
      author_provider: d.author_provider,
      media_refs: d.media_refs,
      profile: { display_name: d.author_username === 'nova' ? 'Nova' : d.author_username },
      ad: d.ad,
    };
  }
  return {
    _id: p._id,
    text: p.text,
    created_at: p.created_at,
    author_username: p.author_username,
    author_provider: p.author_provider,
    profile: { display_name: p.author_username === 'luna' ? 'Luna Reyes' : p.author_username },
    media_refs: [],
    // The original's creator-pinned ad (D55) rides into the repost embed — the
    // seed shows the ad-in-embed path (luna's post fp-2 carries a creator ad).
    ad: p.ad,
  };
}
export async function readProfile(): Promise<unknown> {
  // The profile screen's owner path (the harness user is 'me') — a creator
  // page with a face + bio so the banner/avatar/stats render in the capture.
  // The face refs + the posts' media refs (PROFILE_POSTS) also feed the face
  // lightbox's pick-from-your-posts grid (dev 3.88.0) — one seed, both features.
  // Profile pins (profile-pins.md): two held-up posts — the text-only quote
  // card (pp-3) on top, then a media tile (pp-1) — so the captures show the
  // pin badge on both a text and a media tile. Both ids are on the loaded
  // page, so the gap read stays empty (readPinnedPosts below).
  return {
    display_name: 'Nova',
    username: 'me',
    provider: 'web10',
    avatar_ref: 'pf-avatar',
    banner_ref: 'pf-banner',
    bio: 'Synthwave producer — new series drops Friday. No algorithm between you and the post.',
    location: 'Berlin',
    website: 'nova.example.com',
    pinned_post_ids: ['pp-3', 'pp-1'],
  };
}
export async function fetchSuggestedUsers(): Promise<unknown[]> {
  return [
    { username: 'luna', provider: 'web10', display_name: 'Luna Reyes', followers_count: 12400, bio: 'Creator · behind the scenes' },
    { username: 'kai', provider: 'web10', display_name: 'Kai Mori', followers_count: 5120, bio: 'Lo-fi study beats' },
    { username: 'pixel', provider: 'web10', display_name: 'Pixel', followers_count: 25600, bio: 'Retro gaming' },
  ];
}

// ── People (screenshot seed) ─────────────────────────────────────────────────
// The People browser (Discover subtab / the standalone screen) reads
// fetchPeoplePage (the D0 directory read). Seeded with 12 people (>= the
// quiet-here threshold of 10, so the capture shows the list) across a mix of
// face states: banner+avatar, avatar-only (gradient banner), no-face (initial
// fallback), and the Following vs Follow button states.
export async function fetchPeoplePage(_opts: { limit: number; offset: number }): Promise<{ people: unknown[]; hasMore: boolean }> {
  if (new URLSearchParams(location.search).has('graphCounts')) {
    const person = (username: string, count: number) => ({ username, provider: 'web10', display_name: username,
      followers_count: count, mutuals: 1, is_following: false });
    return { people: _opts.offset ? [person('luna', 2), person('vera', 7)] : [person('luna', 2)], hasMore: !_opts.offset };
  }
  return {
    hasMore: false,
    people: [
      {
        username: 'pixel', provider: 'web10', display_name: 'Pixel',
        bio: 'Retro gaming',
        avatar_ref: 'pp-avatar-pixel', banner_ref: 'pp-banner-pixel',
        avatar_url: creative('PIXEL', 400, 400, '#22c55e', '#14532d', 'image/png').url,
        banner_url: creative('PIXEL BANNER', 1600, 400, '#16a34a', '#052e16', 'image/png').url,
        followers_count: 25600, mutuals: 12, is_following: false,
      },
      {
        username: 'luna', provider: 'web10', display_name: 'Luna Reyes',
        bio: 'Creator · behind the scenes',
        avatar_ref: 'pp-avatar-luna', banner_ref: 'pp-banner-luna',
        avatar_url: creative('LUNA', 400, 400, '#8b5cf6', '#2e1065', 'image/png').url,
        banner_url: creative('LUNA BANNER', 1600, 400, '#7c3aed', '#4c1d95', 'image/png').url,
        followers_count: 12400, mutuals: 5, is_following: true,
      },
      {
        username: 'kai', provider: 'web10', display_name: 'Kai Mori',
        bio: 'Lo-fi study beats',
        avatar_ref: 'pp-avatar-kai',
        avatar_url: creative('KAI', 400, 400, '#0ea5e9', '#0c4a6e', 'image/png').url,
        followers_count: 5120, is_following: false,
      },
      {
        username: 'nova', provider: 'web10', display_name: 'Nova',
        bio: 'Synthwave producer',
        avatar_ref: 'pp-avatar-nova', banner_ref: 'pp-banner-nova',
        avatar_url: creative('NOVA', 400, 400, '#f472b6', '#831843', 'image/png').url,
        banner_url: creative('NOVA BANNER', 1600, 400, '#ec4899', '#500724', 'image/png').url,
        followers_count: 3300, mutuals: 3, is_following: false,
      },
      {
        username: 'zoe', provider: 'web10', display_name: 'Zoe Rivers',
        bio: 'Film photography',
        followers_count: 1670, mutuals: 1, is_following: false,
      },
      {
        username: 'marco', provider: 'web10', display_name: 'Marco Silva',
        followers_count: 167, mutuals: 0, is_following: false,
      },
      {
        username: 'vera', provider: 'web10', display_name: 'Vera Costa',
        bio: 'Street photography',
        banner_ref: 'pp-banner-vera',
        banner_url: creative('VERA BANNER', 1600, 400, '#f59e0b', '#78350f', 'image/png').url,
        followers_count: 240, mutuals: 0, is_following: true,
      },
      {
        username: 'theo', provider: 'web10', display_name: 'Theo',
        bio: 'Cycling vlogs',
        avatar_ref: 'pp-avatar-theo',
        avatar_url: creative('THEO', 400, 400, '#a78bfa', '#4c1d95', 'image/png').url,
        followers_count: 98, mutuals: 0, is_following: false,
      },
      {
        username: 'iris', provider: 'web10', display_name: 'Iris',
        followers_count: 61, mutuals: 0, is_following: false,
      },
      {
        username: 'jude', provider: 'web10', display_name: 'Jude Park',
        bio: 'Cooking + recipes',
        followers_count: 44, mutuals: 0, is_following: false,
      },
      {
        username: 'wren', provider: 'web10', display_name: 'Wren',
        followers_count: 12, mutuals: 0, is_following: false,
      },
      {
        username: 'sol', provider: 'web10', display_name: 'Sol',
        followers_count: 3, mutuals: 0, is_following: false,
      },
    ],
  };
}

// The Explore tab's own-graph reads (the Following / Followers filters). Seeded
// so the filter chips render a list when toggled.
export async function fetchMyFollowersCards(): Promise<unknown[]> {
  if (new URLSearchParams(location.search).has('realFollowers')) {
    return (await import('../../src/data/people')).fetchMyFollowersCards();
  }
  return [
    { username: 'luna', provider: 'web10', display_name: 'Luna Reyes', followers_count: 12400, mutuals: 5, is_following: true },
    { username: 'vera', provider: 'web10', display_name: 'Vera Costa', followers_count: 240, mutuals: 0, is_following: true },
  ];
}
export async function fetchMyFollowingCards(): Promise<unknown[]> {
  if (new URLSearchParams(location.search).has('realFollowing')) {
    return (await import('../../src/data/people')).fetchMyFollowingCards();
  }
  return [
    { username: 'luna', provider: 'web10', display_name: 'Luna Reyes', followers_count: 12400, mutuals: 5, is_following: true },
    { username: 'vera', provider: 'web10', display_name: 'Vera Costa', followers_count: 240, mutuals: 0, is_following: true },
  ];
}

// The People browser imports sortPeople / filterPeople / DEFAULT_PEOPLE_SORT
// from the @/data barrel — provide working implementations so the harness
// renders the correct order + filter.
export const DEFAULT_PEOPLE_SORT = 'popular';
export function sortPeople(people: any[], sort: string): any[] {
  const arr = [...people];
  switch (sort) {
    case 'az':
      arr.sort((a, b) => a.username.localeCompare(b.username));
      break;
    case 'popular':
    default:
      arr.sort((a, b) => (b.followers_count - a.followers_count) || a.username.localeCompare(b.username));
      break;
  }
  return arr;
}
export function filterPeople(people: any[], query: string): any[] {
  const q = (query || '').trim().toLowerCase();
  if (!q) return people;
  return people.filter(
    (p) => (p.display_name || '').toLowerCase().includes(q) || p.username.toLowerCase().includes(q),
  );
}

// ── Profile (screenshot seed) ────────────────────────────────────────────────
// The profile screen (the creator page: banner + stats + the posts tab with
// its grid | feed view lens) reads these. Seeded so the PR shots render with
// realistic content and no backend — the feed view shows the facebook-shaped
// card stream (text + media + the engagement bar), the grid the insta tiles.
// The stubs above (readMyPosts / readReactions / countComments /
// resolveMediaRefs) read these seeds.

const PROFILE_MEDIA: Record<string, Record<string, unknown>> = {
  'pf-avatar': { ...creative('NOVA', 400, 400, '#8b5cf6', '#2e1065', 'image/png'), _id: 'pf-avatar' },
  'pf-banner': { ...creative('SYNTHWAVE', 1600, 500, '#7c3aed', '#1e1b4b', 'image/png'), _id: 'pf-banner' },
  'pf-media-1': { ...creative('LIVE SET', 1280, 720, '#8b5cf6', '#2e1065', 'image/png'), _id: 'pf-media-1' },
  'pf-media-2': { ...creative('VERTICAL', 720, 1280, '#7c3aed', '#4c1d95'), _id: 'pf-media-2' },
  'pf-media-3': { ...creative('STILL', 1000, 1000, '#a78bfa', '#1e1b4b', 'image/png'), _id: 'pf-media-3' },
  'pf-audio': { ...MUSIC_TRACKS[0].media, _id: 'pf-audio', thumbnail_url: undefined },
};

const PROFILE_POSTS = [
  {
    _id: 'pp-audio',
    author_username: 'me',
    author_provider: 'web10',
    title: 'After hours',
    text: 'A new track from the studio.',
    created_at: minsAgo(20),
    tags: ['music'],
    media_refs: ['pf-audio'],
  },
  {
    _id: 'pp-1',
    author_username: 'me',
    author_provider: 'web10',
    text: 'Late night synth session — the new drop is almost ready. Feedback welcome 🎧',
    created_at: minsAgo(38),
    tags: ['music', 'synthwave'],
    media_refs: ['pf-media-1'],
  },
  {
    _id: 'pp-2',
    author_username: 'me',
    author_provider: 'web10',
    text: 'Vertical cut from the studio day. No algorithm between you and the post — it just arrives.',
    created_at: minsAgo(60 * 5),
    tags: ['creators', 'behind-the-scenes'],
    media_refs: ['pf-media-2', 'pf-media-3'],
  },
  {
    _id: 'pp-3',
    author_username: 'me',
    author_provider: 'web10',
    text: 'Headphones on, world off. Lo-fi study room is live.',
    created_at: minsAgo(60 * 26),
    tags: ['music', 'study'],
  },
  {
    _id: 'pp-4',
    author_username: 'me',
    author_provider: 'web10',
    title: 'No algorithm between you and the post',
    text: 'It just arrives. That is the whole thing — your audience, your node, your data.',
    created_at: minsAgo(60 * 30),
    tags: ['creators'],
  },
  {
    _id: 'pp-5',
    author_username: 'me',
    author_provider: 'web10',
    text: 'The rack is finally quiet. Swapped the PSUs and the whole thing idles cold now.',
    created_at: minsAgo(60 * 48),
    tags: ['studio'],
  },
];

// Profile pins (profile-pins.md) — the pure helpers are REAL (stateless; the
// harness's ordering / slot-limit behavior must match the app's). The two
// async seams are stubs: the seed's pins (pp-3 + pp-1, on readProfile above)
// are all on the loaded page, so the gap read returns nothing; the owner
// menu's write is a stateless echo (the capture is static, not a flow).
export { MAX_PROFILE_PINS, orderPinnedPosts, togglePinnedPostIds, movePinnedPostId, normalizePinnedPostIds } from '@/data/profilePins';
export async function readPinnedPosts(): Promise<never[]> { return []; }
export async function savePinnedPostIds(profile: Record<string, unknown>, ids: string[]): Promise<Record<string, unknown>> {
  return { ...profile, pinned_post_ids: ids };
}
