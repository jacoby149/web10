export const SHORT_CROP_RATIO = 9 / 16;
export const VIDEO_CROP_RATIO = 16 / 9;

export function shortMediaRefs<T>(post: { media_refs?: T[]; short_media_ref?: T; short_media_unavailable?: boolean }): T[] {
  return post.short_media_unavailable ? [] : post.short_media_ref ? [post.short_media_ref] : post.media_refs || [];
}

export function isPostShortMedia(
  post: { media_refs?: unknown[]; short_media_ref?: unknown; short_media_original?: boolean },
  media: { mime_type?: string | null; width?: number | null; height?: number | null },
): boolean {
  const { width, height } = media;
  return !!media.mime_type?.startsWith('video/') && !!width && !!height && width > 0 && width < height
    && (!post.short_media_ref || (post.media_refs?.length === 1 && (post.short_media_original === true || isShortCrop(width, height))));
}

// FFmpeg crops to even pixel dimensions, rounding down by less than two pixels.
export function isShortCrop(width?: number | null, height?: number | null): boolean {
  return !!width && !!height && width > 0 && width < height && Math.abs(width - height * SHORT_CROP_RATIO) <= 2;
}

export function isVideoCrop(width: number, height: number): boolean {
  return width > height && height > 0 && Math.abs(height - width / VIDEO_CROP_RATIO) <= 2;
}
