import { ReliableImage } from './ReliableImage';
import { useRef, useState } from 'react';
import { cn } from './utils';
import { VideoPlayer, sourceFromMedia } from './VideoPlayer';
import type { MediaItem } from './types';
import { AudioPlayer, audioArtwork } from './AudioPlayer';

/**
 * The shared multi-media carousel (video-player.md) — a fixed frame + a
 * scroll-snap strip of all the post's media, with a position indicator (1/N).
 * Video slides render through `<VideoPlayer fill>` (tap-to-play); image slides
 * are `<img>`. Both the feed and discover compose it, so the "no surface owns
 * a `<video>`" rule holds. The frame ratio is explicit (discover = 16:9) or
 * the first item's natural ratio (feed), so swiping never shifts the layout.
 */
export interface MediaCarouselProps {
  items: MediaItem[];
  /** contain = letterbox (never crops); cover = fill the frame (crops). */
  fit?: 'contain' | 'cover';
  /** The frame's aspect ratio (w/h). Absent → the first item's natural ratio. */
  ratio?: number;
  /** Cap the frame height (contain only). */
  maxHeight?: string;
  /** testid for the frame container. */
  testId?: string;
  className?: string;
  audioTitle?: string;
  audioArtist?: string;
  audioArtistAvatarUrl?: string;
  audioLabel?: string;
  audioTagLabel?: string;
}

export function MediaCarousel({ items, fit = 'contain', ratio, maxHeight, testId, className, audioTitle, audioArtist, audioArtistAvatarUrl, audioLabel, audioTagLabel }: MediaCarouselProps) {
  const stripRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const count = items.length;
  const first = items[0];
  const frameRatio = ratio ?? (first?.width && first?.height ? first.width / first.height : 4 / 3);
  // A height cap only bites for a portrait frame (ratio < 1): a landscape frame
  // at full width is already shorter than the cap, so the cap is a no-op for it.
  // A portrait frame's box shrinks to fit the capped height — center it in the
  // full-width card (the "photobox" letterbox) instead of leaving it left-aligned
  // with a gap on the right (the same shape the video player's heightCapped cap
  // produces). An explicit landscape `ratio` (e.g. DiscoverCard's 16:9) is never
  // affected.
  const heightCapped = !!maxHeight && frameRatio < 1;

  const onScroll = () => {
    const el = stripRef.current;
    if (!el || el.clientWidth === 0) return;
    const i = Math.round(el.scrollLeft / el.clientWidth);
    setIndex(Math.min(count - 1, Math.max(0, i)));
  };

  const frame = (
    <div
      data-testid={testId}
      className={cn('bg-elevated relative overflow-hidden', heightCapped && 'mx-auto', className)}
      style={{ aspectRatio: frameRatio, maxHeight }}
    >
      <div
        ref={stripRef}
        onScroll={onScroll}
        data-testid={testId ? `${testId}-strip` : undefined}
        className="flex h-full w-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="group"
        aria-label={`${count} media items`}
      >
        {items.map((item, i) => {
          const isVideo = item.mime_type?.startsWith('video/');
          // A film plus a poster must not silently bypass HLS/renewal.
          const source = sourceFromMedia(item);
          return (
            <div key={item._id || i} className="h-full w-full shrink-0 snap-start">
              {item.mime_type?.startsWith('audio/') ? (
                <div className="flex h-full items-center p-4"><AudioPlayer src={item.url} durationSeconds={item.duration_seconds} title={audioTitle} artist={audioArtist} artworkUrl={audioArtwork(item, items, audioArtistAvatarUrl)} label={audioLabel} tagLabel={audioTagLabel} /></div>
              ) : isVideo ? (
                <VideoPlayer
                  source={source}
                  mode="inline"
                  fit={fit}
                  fill
                  showDuration={false}
                  testId={testId ? `${testId}-video-${i}` : undefined}
                />
              ) : (
                // An image slide renders the ORIGINAL (the thumbnailing
                // contract: an image doc's representative is its read_url —
                // `thumbnail_url` is the client's 480px tile rendition + the
                // video poster + the audio cover). Preferring the thumbnail
                // upscaled it to fill the frame and read as grainy (the
                // feed-vs-profile operator report, 25.11.2026).
                <ReliableImage
                  src={item.url || item.thumbnail_url}
                  alt={item.alt_text || ''}
                  className={cn('h-full w-full', fit === 'cover' ? 'object-cover' : 'object-contain')}
                  loading="lazy"
                  data-testid={testId ? `${testId}-image-${i}` : undefined}
                />
              )}
            </div>
          );
        })}
      </div>

      {count > 1 && (
        <div
          className="absolute right-2 top-2 flex items-center justify-center rounded-full bg-background/70 px-2 py-0.5 text-xs font-semibold tabular-nums text-foreground backdrop-blur-sm"
          data-testid={testId ? `${testId}-position` : 'media-position'}
          aria-label={`Item ${index + 1} of ${count}`}
        >
          {index + 1}/{count}
        </div>
      )}
    </div>
  );

  // A portrait frame (first item's ratio < 1, capped at maxHeight) is centered
  // in a FULL-WIDTH BLACK "photobox" (the same shape the video player's
  // heightCapped cap produces: a black outer box, the media centered, black
  // bars on the sides). A landscape frame is full-width (no cap) and renders
  // the frame directly.
  if (heightCapped) {
    return <div className="w-full bg-black">{frame}</div>;
  }
  return frame;
}
