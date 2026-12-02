export const SHORT_CROP_RATIO = 9 / 16;
export const VIDEO_CROP_RATIO = 16 / 9;

// FFmpeg crops to even pixel dimensions, rounding down by less than two pixels.
export function isShortCrop(width?: number | null, height?: number | null): boolean {
  return !!width && !!height && width > 0 && width < height && Math.abs(width - height * SHORT_CROP_RATIO) <= 2;
}

export function isVideoCrop(width: number, height: number): boolean {
  return width > height && height > 0 && Math.abs(height - width / VIDEO_CROP_RATIO) <= 2;
}
