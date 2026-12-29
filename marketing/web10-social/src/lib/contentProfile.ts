// Content profile & content-kind helpers (client-side only; zero node surface, D60).
//
// The shared web10-social bundle serves both social.web10.app (default profile)
// and partner-branded deployments such as torah.web10.app (VITE_CONTENT_PROFILE=torah).
// On the torah profile:
//   - Nav order: Feed, Video, Shorts, Shiurim, Music (Music secondary).
//   - Media posts carry content_kind: 'shiur' | 'music' | 'general' (default 'shiur').
//   - Shorts and Video split by orientation, exactly as on the default profile:
//     portrait (height > width) is a Short, landscape and square are Video.
//   - Shiurim is every post whose kind is 'shiur' (audio + video).
//   - Music is every post whose kind is 'music', and nothing else.

export type ContentKind = 'shiur' | 'music' | 'general';
export type ContentProfile = 'default' | 'torah';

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
