import { audioArtwork } from '@web10/discover/audio-artwork';
import { resolveContentKind } from '@/lib/contentProfile';
import { mediaRefId, type PostRecord, type MediaRecord } from './types';

export interface MusicTrack {
  /** No home-node mutations/recovery for a track read from another source. */
  readOnlySource?: boolean;
  post: PostRecord;
  media: MediaRecord;
  /** The resolved cover for this track — the shared artwork precedence
   *  (the audio's own thumbnail, otherwise the post's supporting image,
   *  otherwise the author/group profile photo, never the recording itself).
   *  Feeds every in-app player surface and the browser Media Session artwork. */
  artworkUrl?: string;
}

export const musicTrackKey = (track: MusicTrack) => track.post.source_key || track.post._id;
export const musicTitle = (track: MusicTrack) => track.post.title || track.post.text?.slice(0, 60) || 'Untitled track';
export const musicArtist = (track: MusicTrack) => track.post.group_identity?.name || track.post.profile?.display_name || `@${track.post.author_username || 'Unknown artist'}`;

/** Shared attachment gate; audience authorization belongs to the read path. */
export function musicTrackFromPost(post: PostRecord, media: MediaRecord[], tag: ListeningTag = 'music'): MusicTrack | null {
  if (tag === 'shiur') {
    if (resolveContentKind(post) !== 'shiur' || !post.media_refs?.length) return null;
  } else if (tag === 'music') {
    const kind = resolveContentKind(post);
    if (kind === 'shiur' || kind === 'general') return null;
    if (listeningTag(post) !== 'music' || !(kind === 'music' || post.tags?.includes('music')) || !post.media_refs?.length) return null;
  } else if (listeningTag(post) !== tag || !post.tags?.includes(tag) || !post.media_refs?.length) {
    return null;
  }
  const ids = new Set(post.media_refs.map(mediaRefId));
  if (ids.has('')) return null;
  const resolved = media.filter((m) => m._id && ids.has(m._id));
  if (![...ids].every((id) => resolved.some((m) => m._id === id))) return null;
  if (!resolved.every((m) => /^(audio|video|image)\//.test(m.mime_type || ''))) return null;
  const playable = resolved.filter((m) => /^(audio|video)\//.test(m.mime_type || ''));
  if (playable.length !== 1) return null;
  const track: MusicTrack = { post, media: playable[0] };
  // One shared selector keeps the in-app player and the phone's system media
  // controls on the same cover: the audio's own thumbnail, otherwise the
  // post's supporting image, otherwise the author/group profile photo, never
  // the recording URL.
  track.artworkUrl = audioArtwork(track.media, resolved, post.avatar_url);
  return track;
}

export type ListeningTag = 'music' | 'podcast' | 'shiur';
export const listeningTag = (post: PostRecord): ListeningTag => {
  if (post.tags?.includes('podcast')) return 'podcast';
  if (resolveContentKind(post) === 'shiur') return 'shiur';
  return 'music';
};
export const listeningPath = (tag: ListeningTag) => tag === 'podcast' ? '/podcasts' : tag === 'shiur' ? '/shiurim' : '/music';

/** Preserve the loaded board's order and source boundaries; no extra reads. */
export function musicQueueFromPosts(posts: PostRecord[], mediaForPost: (post: PostRecord) => MediaRecord[], isForeign: (post: PostRecord) => boolean): MusicTrack[] {
  const seen = new Set<string | undefined>();
  return posts.flatMap(post => {
    const targetTag = listeningTag(post) === 'shiur' ? 'shiur' : 'music';
    const track = musicTrackFromPost(post, mediaForPost(post), targetTag);
    if (!track || !musicTrackKey(track) || seen.has(musicTrackKey(track))) return [];
    seen.add(musicTrackKey(track));
    return [{ ...track, readOnlySource: isForeign(post) }];
  });
}
