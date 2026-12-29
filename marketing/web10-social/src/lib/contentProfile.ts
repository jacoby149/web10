// Content-kind helpers (client-side only; zero node surface, D60).
//
// A node whose operator turns kinds on (Node Settings, Content) asks authors what
// a media post is: 'shiur', 'music' or 'general'.
//   - Shiurim is every post whose kind is 'shiur' (audio + video).
//   - Music is every post whose kind is 'music', and nothing else.
//   - Shorts and Video split by orientation on every node: portrait
//     (height > width) is a Short, landscape and square are Video.

import { getSocialSettings, type ContentKind } from './socialSettings';

export type { ContentKind };

export function parseContentKind(value: unknown): ContentKind | undefined {
  return value === 'shiur' || value === 'music' || value === 'general' ? value : undefined;
}

/** Does this node ask authors for a content kind? */
export function usesContentKinds(): boolean {
  return getSocialSettings().kinds.length > 0;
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
  const { kinds } = getSocialSettings();
  const choices: { value: ContentKind; label: string; hint: string }[] = mediaType === 'audio' ? [
    { value: 'shiur', label: 'Shiur', hint: 'Appears in Shiurim and Feed with #shiur' },
    { value: 'music', label: 'Music', hint: 'Appears in Music and Feed with #music' },
  ] : [
    { value: 'shiur', label: 'Shiur', hint: 'Appears in Shiurim as well as Video or Shorts' },
    { value: 'general', label: 'General', hint: 'Appears in Video or Shorts, not Shiurim' },
  ];
  return choices.filter((choice) => kinds.includes(choice.value));
}
