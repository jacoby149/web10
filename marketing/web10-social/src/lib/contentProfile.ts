// Content profile & content-kind helpers (client-side only; zero node surface, D60).
//
// The shared web10-social bundle serves both social.web10.app (default profile)
// and partner-branded deployments such as torah.web10.app (VITE_CONTENT_PROFILE=torah).
// On the torah profile:
//   - Nav order: Feed, Video, Shorts, Shiurim, Music (Music secondary).
//   - Media posts carry content_kind: 'shiur' | 'music' | 'general' (default 'shiur').
//   - Shorts are videos strictly under 10 minutes (< 600s), any orientation.
//   - Video is full-length videos (>= 600s or unknown duration), any orientation.
//   - Shiurim is every post whose kind is 'shiur' (audio + full-length + short video).
//   - Music is every post whose kind is 'music', and nothing else.

export type ContentKind = 'shiur' | 'music' | 'general';
export type ContentProfile = 'default' | 'torah';

/** Videos strictly shorter than 10 minutes (600s) belong on Shorts under the torah profile. */
export const SHORT_VIDEO_MAX_SECONDS = 600;

export function parseContentKind(value: unknown): ContentKind | undefined {
  return value === 'shiur' || value === 'music' || value === 'general' ? value : undefined;
}

export function getContentProfile(): ContentProfile {
  return import.meta.env.VITE_CONTENT_PROFILE === 'torah' ? 'torah' : 'default';
}

export function isTorahProfile(): boolean {
  return getContentProfile() === 'torah';
}

/** Resolve the effective content kind from the explicit field, falling back to machine tags. */
export function resolveContentKind(post: { content_kind?: ContentKind; tags?: string[] }): ContentKind | undefined {
  const explicit = parseContentKind(post.content_kind);
  if (explicit) return explicit;
  if (post.tags?.includes('shiur')) return 'shiur';
  if (post.tags?.includes('music')) return 'music';
  return undefined;
}

/** True when a resolved video attachment is a short clip under the 10-minute rule. */
export function isDurationShortVideo(media: { mime_type?: string | null; duration_seconds?: number | null }): boolean {
  const duration = media.duration_seconds;
  return !!media.mime_type?.startsWith('video/')
    && typeof duration === 'number'
    && Number.isFinite(duration)
    && duration > 0
    && duration < SHORT_VIDEO_MAX_SECONDS;
}

/** True when a resolved video attachment belongs on the full-length Video surface under the torah profile. */
export function isFullLengthVideo(media: { mime_type?: string | null; duration_seconds?: number | null }): boolean {
  return !!media.mime_type?.startsWith('video/') && !isDurationShortVideo(media);
}

/** Human-readable card overline label for an audio post, following content kind. */
export function audioCardLabel(
  post: { content_kind?: ContentKind; tags?: string[] },
  fallback = 'Audio',
): string {
  const kind = resolveContentKind(post);
  if (kind === 'shiur') return 'Shiur';
  if (kind === 'music') return 'Music';
  return fallback;
}

/** Display hashtag matching a post's content kind (`#shiur` or `#music`), or undefined for general/untagged. */
export function audioKindTag(
  post: { content_kind?: ContentKind; tags?: string[] },
): '#shiur' | '#music' | undefined {
  const kind = resolveContentKind(post);
  if (kind === 'shiur') return '#shiur';
  if (kind === 'music') return '#music';
  return undefined;
}

/** Allowed composer choices for the content kind selector. */
export function composerKindChoices(mediaType: 'audio' | 'video'): { value: ContentKind; label: string; hint: string }[] {
  if (mediaType === 'audio') {
    return [
      { value: 'shiur', label: 'Shiur', hint: 'Appears in Shiurim and Feed with #shiur' },
      { value: 'music', label: 'Music', hint: 'Appears in Music and Feed with #music' },
    ];
  }
  return [
    { value: 'shiur', label: 'Shiur', hint: 'Appears in Shiurim as well as Video or Shorts' },
    { value: 'general', label: 'General', hint: 'Appears in Video or Shorts, not Shiurim' },
  ];
}
