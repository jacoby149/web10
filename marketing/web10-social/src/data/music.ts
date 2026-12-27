import { getV3Client } from './v3';
import { readPostById, resolveMediaRefs } from './posts';
import { createCollection, getMyCollections, readCollection, savePostToCollection, removePostFromCollection, type CollectionRecord } from './saved';
import { musicTrackFromPost, type ListeningTag, type MusicTrack } from './musicTrack';
export { musicTrackFromPost } from './musicTrack';

/** Reserved group path segment. CollectionRecord.slug strips its first saved-. */
export const SAVED_MUSIC_SLUG = 'saved-saved-music';

const savedSlug = (tag: ListeningTag) => tag === 'podcast' ? 'saved-podcasts' : tag === 'shiur' ? 'saved-shiurim' : 'saved-music';

export function findSavedMusicCollection(collections: CollectionRecord[], tag: ListeningTag = 'music'): CollectionRecord | undefined {
  return collections.find((collection) => collection.slug === savedSlug(tag));
}

function sessionCheck(assertCurrent?: () => void) {
  assertCurrent?.();
  const client = getV3Client();
  const token = client.readToken();
  const key = token ? JSON.stringify([token.provider, token.username]) : '';
  const expires = token?.expires;
  return { key, check: () => {
    assertCurrent?.();
    const current = getV3Client().readToken();
    if (getV3Client() !== client || (current ? JSON.stringify([current.provider, current.username]) : '') !== key || current?.expires !== expires) {
      throw new Error('Music session changed');
    }
  } };
}

export async function readMusicCollection(groupId: string, tag: ListeningTag = 'music'): Promise<{ tracks: MusicTrack[]; skipped: number; name: string; visibility: 'private' | 'public' }> {
  const session = sessionCheck();
  console.log('[music-library] collection read start');
  const contents = await readCollection(groupId);
  session.check();
  // The anon access asymmetry (the D42 read gate): for a logged-out reader a
  // private/unknown collection reads as EMPTY instead of a 403 (anon is
  // exempt from the authenticated access-failure branch — "an empty board is
  // a valid result"). A public collection always carries a NAMED face (the
  // app writes it on creation), so an empty face + zero items for an anon
  // reader means NO ACCESS, not an empty playlist: throw into MusicScreen's
  // honest "private or no longer available" state. (Signed-in visitors 403 on
  // the saved read instead — that path is unchanged.)
  if (!session.key && !contents.face?.name && contents.posts.length === 0) {
    console.log('[music-library] collection read — anon no-access state (empty face + zero items)');
    throw new Error('This playlist is private or no longer available.');
  }
  const tracks: MusicTrack[] = [];
  for (const item of contents.posts) {
    if (item.unavailable || !item.post) continue;
    const track = musicTrackFromPost(item.post, Object.values(contents.mediaMap), tag);
    if (track) tracks.push(track);
  }
  const skipped = contents.posts.length - tracks.length;
  console.log('[music-library] collection read complete', { tracks: tracks.length, skipped });
  return {
    tracks,
    skipped,
    name: contents.face.name || '',
    // The face's visibility intent (D58's grant enforces it) — the open
    // collection's D107 replay state: a public playlist the visitor opened is
    // public content, an unreadable/unknown one stays masked.
    visibility: contents.face.visibility === 'public' ? 'public' : 'private',
  };
}

export async function readMusicTrack(postId: string, tag: ListeningTag = 'music'): Promise<MusicTrack | null> {
  const session = sessionCheck();
  const post = await readPostById(postId);
  session.check();
  if (!post) return null;
  const media = await resolveMediaRefs(post.media_refs || []);
  session.check();
  return musicTrackFromPost(post, media, tag);
}

/** saved is the CURRENT state: true removes; false saves. Caller serializes mutations
 * and supplies a mount/session-generation guard; no creation is shared across lifecycles. */
export async function toggleSavedMusic(postId: string, saved: boolean, assertCurrent?: () => void, tag: ListeningTag = 'music'): Promise<{ groupId: string }> {
  if (!postId) throw new Error('cannot save a post without an id');
  const session = sessionCheck(assertCurrent);
  if (!session.key || !getV3Client().isSignedIn()) throw new Error('not authenticated');
  console.log('[music-library] mutation start', { remove: saved });
  const collections = await getMyCollections();
  session.check();
  let groupId = findSavedMusicCollection(collections, tag)?.groupId;
  if (!groupId && !saved) {
    session.check();
    groupId = await createCollection(tag === 'podcast' ? 'Saved Podcasts' : tag === 'shiur' ? 'Saved Shiurim' : 'Saved Music', { slug: savedSlug(tag), assertCurrent: session.check });
    session.check();
  }
  if (!groupId) throw new Error('Saved Music collection not found');
  session.check();
  if (saved) await removePostFromCollection(groupId, postId, session.check);
  else await savePostToCollection(groupId, postId, undefined, session.check);
  session.check();
  console.log('[music-library] mutation complete', { remove: saved });
  return { groupId };
}
