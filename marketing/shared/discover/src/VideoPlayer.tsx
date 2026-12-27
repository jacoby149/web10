import { ReliableImage } from './ReliableImage';
import { ReliableVideo } from './ReliableVideo';
import { hasMediaRecovery, recoverMediaUrl } from './mediaRecovery';
import { useMediaPlaybackBudget, useMediaVisibility } from './mediaVisibility';
import { useVideoSound } from './videoSound';
import { useContext, useEffect, useRef, useState, type CSSProperties, type ChangeEvent } from 'react';
import { Play, Pause, TriangleAlert, Volume2, VolumeX, Maximize2, Gauge } from 'lucide-react';
import { cn } from './utils';
import { HlsVideoPlayer, HlsRenewalContext, RackMenu, type ManifestRefresh } from './HlsVideoPlayer';
import { IconBtn } from './ui';
import { API_ORIGIN, resolveManifestHref } from './config';
import { createHlsInstance } from './hlsCredentials';
import type { HlsInstance } from './hls';
import type { MediaItem } from './types';

const LOG = (...args: unknown[]) => console.log('[discover:video]', ...args);

/** m:ss — the time readout (current / total). */
function fmtTime(s: number): string {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, '0')}`;
}

/** The playback-speed options (the rack's speed menu). Index → rate. */
const SPEEDS = ['1x', '1.5x', '2x'] as const;

/**
 * The shared video surface (video-player.md) — the one both apps' discover
 * cards compose (D73).
 *
 * The rule: **no surface owns a `<video>` element.** Every surface composes
 * `<VideoPlayer>` and says *what* it wants (a source, a mode, a fit, a ratio)
 * — never *how* the pixels get there.
 *
 * Two axes:
 *   source  — where the bytes come from: `hls` (transcoded, D44) | `file`
 *             (direct <video>) | `youtube` (an <iframe> — the Shorts path).
 *   mode    — how it presents: `inline` (tap-to-play ambient) | `full`
 *             (the hls.js control rack).
 *
 * Plus a layout axis: `immersive` (default off). Off, the player reserves its
 * own box (the source's ratio). On, the video fills the frame the surface
 * gives it — and for the `hls` source no control rack (video only).
 */

// The pure source selector lives in ./videoSource (the /face seam pattern —
// the data layer and the music transport import that subpath directly so a
// `vi.mock('@/data')` never drags in the React barrel); re-exported here for
// the barrel's existing consumers.
import { sourceFromMedia, type VideoSource } from './videoSource';
export { sourceFromMedia, type VideoSource };

export interface VideoPlayerProps {
  source: VideoSource;
  /** inline = tap-to-play ambient (feed/discover); full = the hls.js rack. */
  mode?: 'inline' | 'full';
  /** contain = letterbox (never crops); cover = fill the frame (crops). */
  fit?: 'contain' | 'cover';
  /** Explicit w/h ratio (e.g. 16/9). Absent → the source's natural ratio. */
  ratio?: number;
  /** Cap the height (contain only) so a portrait clip can't blow up a card. */
  maxHeight?: string;
  /** Cap the frame width (the lightbox's portrait case) — a 9:16 clip in a
    *  wide modal reserves a box ~1.78× the viewport tall; capping + centering
    *  it in a black letterbox keeps the whole clip + the rack in view. */
  maxWidth?: string;
  /** Hide the inline duration badge (a surface that shows its own time badge). */
  showDuration?: boolean;
  /** Fill a parent frame (w-full h-full, no own aspect-ratio) — carousel slides. */
  fill?: boolean;
  /**
   * The video fills the frame the surface gives it (the Shorts slide): no own
   * aspect-ratio, and for the `hls` source no control rack (video only).
   */
  immersive?: boolean;
  /**
   * The ambient-autoplay seam (with `immersive`): the surface tells the player
   * when this is the active slide. Active → request play; inactive → pause.
   */
  active?: boolean;
  /**
   * The immersive sound override (otherwise the loaded-app video choice).
   * Shorts passes the same app choice through its speaker-control seam.
   */
  muted?: boolean;
  /** testid for the outer container — surfaces keep their existing testids. */
  testId?: string;
  className?: string;
  /**
   * Seek to this time (seconds) once playback is ready (the watch page's
   * `?t=`). Applied on the `seeked` event (metadata + seek landed). Absent →
   * start at 0 (unchanged).
   */
  initialTime?: number;
  /**
   * Fired on every `timeupdate` with the current playback position (seconds) —
   * the watch page's `?t=` write-back. Absent → no callback (unchanged).
   */
  onTimeUpdate?: (t: number) => void;
  /**
   * Loop the clip (default `true` — the ambient feed/shorts behavior). A
   * surface that plays a video once (the watch page) passes `false`.
   */
  loop?: boolean;
  /** Fresh authorized carrier read for long-form HLS playback. */
  refreshManifest?: ManifestRefresh;
}

export function VideoPlayer({ source, mode = 'inline', fit = 'contain', ratio, maxHeight, maxWidth, showDuration = true, fill = false, immersive = false, active = false, muted, testId, className, initialTime, onTimeUpdate, loop = true, refreshManifest }: VideoPlayerProps) {
  LOG('video player — source:', source.type, 'mode:', mode, 'fit:', fit, 'ratio:', ratio ?? 'natural', 'immersive:', immersive, 'active:', active, 'muted:', muted, 'initialTime:', initialTime ?? 0, 'loop:', loop);

  if (source.type === 'hls') {
    if (immersive) {
      return (
        <ImmersiveHls
          manifestUrl={source.manifestUrl}
          poster={source.poster}
          width={source.width}
          height={source.height}
          active={active}
          muted={muted}
          testId={testId}
          className={className}
          onTimeUpdate={onTimeUpdate}
        />
      );
    }
    return (
      <HlsVideoPlayer
        manifestUrl={source.manifestUrl}
        refreshManifest={refreshManifest}
        fill={fill}
        poster={source.poster}
        width={source.width}
        height={source.height}
        className={className}
        maxWidth={maxWidth}
        maxHeight={maxHeight}
        initialTime={initialTime}
        onTimeUpdate={onTimeUpdate}
        loop={loop}
      />
    );
  }

  if (source.type === 'youtube') {
    return <YouTubeEmbed id={source.id} ratio={ratio} testId={testId} className={className} />;
  }

  // file + full → native controls (the lightbox's non-transcoded path).
  if (mode === 'full') {
    return <NativeVideo url={source.url} poster={source.poster} testId={testId} className={className} initialTime={initialTime} onTimeUpdate={onTimeUpdate} loop={loop} />;
  }

  // file + inline → the shared tap-to-play (the feed/discover path).
  return (
    <InlineVideo
      url={source.url}
      poster={source.poster}
      width={source.width}
      height={source.height}
      durationSeconds={source.durationSeconds}
      fit={fit}
      ratio={ratio}
      maxHeight={maxHeight}
      maxWidth={maxWidth}
      showDuration={showDuration}
      fill={fill}
      immersive={immersive}
      active={active}
      muted={muted}
      testId={testId}
      className={className}
    />
  );
}

/**
 * The designed "can't play" state — the same one HlsVideoPlayer renders on a
 * fatal hls.js error. The native/file paths had none: a failed load (a
 * 403/404/expired presigned URL, a codec the browser can't decode) left a
 * silent black box. Now every video surface degrades to this.
 */
function VideoError({ className, onRetry }: { className?: string; onRetry?: () => void }) {
  return (
    <div
      data-testid="video-error"
      className={cn('bg-elevated flex flex-col items-center justify-center gap-2 py-10 px-4 text-center', className)}
    >
      <TriangleAlert className="w-6 h-6 text-warning" strokeWidth={1.75} />
      <p className="text-sm text-muted-foreground">Video unavailable. Check your connection or try again.</p>
      {onRetry && <button type="button" className="min-h-11 px-3 text-sm text-brand-300 focus-visible:ring-2 focus-visible:ring-ring" onClick={onRetry}>Retry video</button>}
    </div>
  );
}

function NativeVideo({ url, poster, testId, className, initialTime, onTimeUpdate, loop = true }: { url: string; poster?: string; testId?: string; className?: string; initialTime?: number; onTimeUpdate?: (t: number) => void; loop?: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useVideoSound();
  const [failed, setFailed] = useState(false);

  // Seek to the initial time once metadata is ready (the watch page's ?t=).
  useEffect(() => {
    const el = videoRef.current;
    if (!el || initialTime == null || initialTime <= 0) return;
    const onMeta = () => {
      el.currentTime = initialTime;
      LOG('native video — seeked to initial time', initialTime);
    };
    if (el.readyState >= 1) onMeta();
    else el.addEventListener('loadedmetadata', onMeta, { once: true });
    return () => el.removeEventListener('loadedmetadata', onMeta);
  }, [url, initialTime]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !onTimeUpdate) return;
    const onTime = () => onTimeUpdate(el.currentTime);
    el.addEventListener('timeupdate', onTime);
    return () => el.removeEventListener('timeupdate', onTime);
  }, [url, onTimeUpdate]);

  if (failed) return <VideoError className={className} onRetry={() => setFailed(false)} />;
  return (
    <ReliableVideo
      key={url}
      ref={videoRef}
      src={url}
      poster={poster}
      controls
      muted={muted}
      onVolumeChange={event => setMuted(event.currentTarget.muted)}
      playsInline
      loop={loop}
      onError={() => {
        LOG('video — native load failed');
        setFailed(true);
      }}
      data-testid={testId}
      className={cn('w-full object-contain', className)}
    />
  );
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return m > 0 ? `${m}:${String(s).padStart(2, '0')}` : `${s}s`;
}

export function ImmersiveHls({ manifestUrl, poster, width, height, active = false, muted: mutedOverride, testId, className, onTimeUpdate }: {
  manifestUrl: string;
  poster?: string;
  width?: number;
  height?: number;
  active?: boolean;
  /** Optional sound override; otherwise inherit the sound-on app video choice.
     *  toggle passes `false` so the user can hear the video (shorts.md). */
  muted?: boolean;
  testId?: string;
  className?: string;
  /**
   * Fired on every `timeupdate` with the current playback position (seconds) —
   * the D86 viewport tier's `watched_ms` source (the surface reports how far
   * the reader got through the clip). Absent → no callback (unchanged).
   */
  onTimeUpdate?: (t: number) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  useMediaPlaybackBudget(videoRef);
  const [videoMuted, setVideoMuted] = useVideoSound();
  const muted = mutedOverride ?? videoMuted;
  const hlsRef = useRef<HlsInstance | null>(null);
  const [failed, setFailed] = useState(false);
  const [tapped, setTapped] = useState(false);
  const playing = active && !tapped;
  const visible = useMediaVisibility(videoRef, failed);
  const renewCarrier = useContext(HlsRenewalContext);
  const recovery = useRef<() => void>(() => {});
  const position = useRef(0);
  const pendingPosition = useRef<number | null>(null);
  const authorization = useRef<(() => boolean) | undefined>(undefined);
  useEffect(() => { setTapped(false); }, [active]);
  useEffect(() => { setFailed(false); authorization.current = undefined; }, [manifestUrl]);
  // The poster→video reveal latch (the no-gray idiom, 3.165.1): the video fades
  // in only once it has actually played (frames on screen — the `playing`
  // event, NOT `canplay`). Once set it never clears, so a paused short keeps
  // its frame. The poster `<img>` is the backdrop the whole time.
  const [revealed, setRevealed] = useState(false);
  useEffect(() => { if (failed) setRevealed(false); }, [failed]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !active || !visible || failed) return;
    const manifestHref = resolveManifestHref(manifestUrl);
    LOG('immersive hls — attach');
    let live = true;
    let attempted = false;
    let recovering = false;
    let hls: HlsInstance | undefined;
    const onMeta = () => {
      if (authorization.current && !authorization.current()) { el.autoplay = false; el.pause(); setFailed(true); return; }
      const hasPending = pendingPosition.current !== null;
      const restore = pendingPosition.current ?? position.current;
      pendingPosition.current = null;
      position.current = restore;
      if (hasPending || restore > 0) el.currentTime = restore;
    };
    el.addEventListener('loadedmetadata', onMeta);
    recovery.current = () => {
      if (!live || recovering) return;
      if (attempted) { setFailed(true); return; }
      attempted = true;
      recovering = true;
      const read = hasMediaRecovery(manifestUrl) || !renewCarrier ? recoverMediaUrl(manifestUrl) : renewCarrier(manifestUrl);
      void read.then(result => {
        if (!live) return;
        if (typeof result !== 'string' && !result.isCurrent()) throw new Error('Media reader changed');
        authorization.current = typeof result === 'string' ? undefined : result.isCurrent;
        position.current = el.currentTime || position.current;
        pendingPosition.current = position.current;
        const url = typeof result === 'string' ? result : result.url;
        if (hls) hls.loadSource(new URL(url, API_ORIGIN).href);
        else { el.src = new URL(url, API_ORIGIN).href; el.load(); }
      }).catch(() => { if (live) setFailed(true); }).finally(() => { recovering = false; });
    };
    const release = () => {
      live = false;
      position.current = el.currentTime || position.current;
      pendingPosition.current = pendingPosition.current ?? position.current;
      el.pause(); hls?.destroy(); hlsRef.current = null;
      el.removeEventListener('loadedmetadata', onMeta);
      el.removeAttribute('src'); el.load();
    };

    if (window.Hls && window.Hls.isSupported()) {
      const Hls = window.Hls;
      hls = createHlsInstance(Hls);
      hlsRef.current = hls;
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (!live) return;
        LOG('immersive hls — error, fatal:', data.fatal);
        if (data.fatal || data.response?.code === 403) recovery.current();
      });
      hls.loadSource(manifestHref);
      hls.attachMedia(el);
      return release;
    }

    if (el.canPlayType('application/vnd.apple.mpegurl')) {
      LOG('immersive hls — native HLS (Safari)');
      el.src = manifestHref;
      return release;
    }

    LOG('immersive hls — no HLS support in this browser');
    setFailed(true);
    return release;
  }, [manifestUrl, active, visible, failed]);

  // The poster→video reveal latch: the video fades in only once it has actually
  // played (frames on screen — the `playing` event, NOT `canplay`). Once set it
  // never clears, so a paused short keeps its frame instead of snapping back to
  // the poster. Listens for the element's lifetime (the source attaches async).
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const onPlaying = () => {
      if (authorization.current && !authorization.current()) { el.pause(); setFailed(true); return; }
      setRevealed(true);
    };
    el.addEventListener('playing', onPlaying);
    return () => el.removeEventListener('playing', onPlaying);
  }, [failed]);

  // The D86 viewport tier: report the playback position (watched_ms) on every
  // timeupdate. The surface accumulates the max position and reports it when
  // the slide leaves. Absent → no listener (unchanged).
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const onTime = () => {
      if (pendingPosition.current !== null) return;
      position.current = el.currentTime; onTimeUpdate?.(el.currentTime);
    };
    const onSeek = () => {
      position.current = el.currentTime;
      if (pendingPosition.current !== null) pendingPosition.current = el.currentTime;
    };
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('seeking', onSeek);
    return () => { el.removeEventListener('timeupdate', onTime); el.removeEventListener('seeking', onSeek); };
  }, [onTimeUpdate, failed]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    let live = true;
    if (playing && visible) {
      hlsRef.current?.startLoad?.();
      el.muted = muted;
      const p = el.play();
      if (p && typeof p.catch === 'function') p.catch(() => { if (live) { setTapped(true); LOG('audible autoplay not started; waiting for play'); } });
    } else {
      el.pause();
      hlsRef.current?.stopLoad?.();
    }
    return () => { live = false; };
  }, [playing, visible]);

  // The sound toggle can flip while the slide is paused (the user taps the
  // speaker on a paused short) — apply it to the element either way so the
  // next play starts at the right volume.
  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = muted;
  }, [muted]);

  if (failed) {
    return <VideoError className={cn('h-full w-full', className)} onRetry={() => setFailed(false)} />;
  }

  return (
    <div
      data-testid={testId}
      className={cn('bg-black overflow-hidden relative cursor-pointer h-full w-full', className)}
      onClick={(e) => {
        e.stopPropagation();
        setTapped((t) => !t);
      }}
      role="button"
      tabIndex={0}
      aria-label={playing ? 'Pause video' : 'Play video'}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          setTapped((t) => !t);
        }
      }}
    >
      {/* The poster — always the backdrop (the thumbnail-first face). It shows
          while the manifest + first segment load, then the video fades in over
          it once frames are on screen (the no-gray idiom, 3.165.1). Both are
          `absolute inset-0` so they occupy the SAME box (stacked). */}
      {poster && (
        <ReliableImage
          src={poster}
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      <video
        ref={videoRef}
        data-testid="immersive-hls-video"
        width={width}
        height={height}
        className={cn(
          'absolute inset-0 w-full h-full object-cover transition-opacity duration-200',
          revealed ? 'opacity-100' : 'opacity-0',
        )}
        muted={muted}
        onVolumeChange={event => setVideoMuted(event.currentTarget.muted)}
        autoPlay={playing && visible}
        loop
        playsInline
        preload="none"
        onError={() => {
          LOG('immersive hls — native video error, code:', videoRef.current?.error?.code);
          recovery.current();
        }}
      />
      {!playing && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/20">
          <div className="flex items-center justify-center w-14 h-14 rounded-full bg-background/80 backdrop-blur-sm">
            <Play className="w-6 h-6 text-foreground ml-0.5" strokeWidth={2} fill="currentColor" />
          </div>
        </div>
      )}
      {playing && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <Pause className="w-8 h-8 text-foreground/60 animate-pulse" strokeWidth={1.5} />
        </div>
      )}
    </div>
  );
}

interface InlineVideoProps {
  url: string;
  poster?: string;
  width?: number;
  height?: number;
  durationSeconds?: number;
  fit?: 'contain' | 'cover';
  ratio?: number;
  maxHeight?: string;
  /** Cap the frame width (the portrait case) + center it in a black letterbox. */
  maxWidth?: string;
  showDuration?: boolean;
  fill?: boolean;
  immersive?: boolean;
  active?: boolean;
   /** Optional immersive override; normal video shares the app choice and
    * never resets mute just because playback paused. */
  muted?: boolean;
  testId?: string;
  className?: string;
}

export function InlineVideo({ url, poster, width, height, durationSeconds, fit = 'contain', ratio, maxHeight, maxWidth, showDuration = true, fill = false, immersive = false, active = false, muted: immersiveMutedOverride, testId, className }: InlineVideoProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [tapped, setTapped] = useState(false);
  const playing = immersive ? active && !tapped : tapped;
  // The poster→video reveal latch: the video fades in only once it has actually
  // played (frames on screen — the `playing` event, NOT `canplay`). Once set it
  // never clears, so a paused video keeps its frame. The poster `<img>` is the
  // backdrop the whole time → the thumbnail shows first, then the video.
  const [revealed, setRevealed] = useState(false);

  // ── Control-rack state (the file path gets the same rack as the hls path) ──
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playingRef = useRef(false);
  const pointerOverRef = useRef(false);
  const [controlsVisible, setControlsVisible] = useState(false);
  const [pointerOver, setPointerOver] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useVideoSound();
  const immersiveMuted = immersiveMutedOverride ?? muted;
  const [speed, setSpeed] = useState(0);

  useEffect(() => {
    if (!playing || !videoRef.current) return;
    const el = videoRef.current;
    let live = true;
    const p = el.play();
    if (p && typeof p.catch === 'function') p.catch(() => { if (live) { setTapped(immersive); LOG('audible playback not started; waiting for play'); } });
    return () => {
      live = false;
      el.pause();
    };
  }, [playing]);

  // Sound changes update the element without restarting paused playback.
  // Non-immersive video uses the same loaded-app choice directly.
  useEffect(() => {
    if (immersive && videoRef.current) videoRef.current.muted = immersiveMuted;
  }, [immersive, immersiveMuted]);

  // Keep the DOM in sync with playback events + drive the rack's auto-hide.
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const show = () => {
      setControlsVisible(true);
      if (hideTimer.current) clearTimeout(hideTimer.current);
      hideTimer.current = setTimeout(() => {
        if (playingRef.current && !pointerOverRef.current) setControlsVisible(false);
      }, 2500);
    };
    const onPlay = () => { playingRef.current = true; if (!immersive) setTapped(true); show(); };
    const onPause = () => { playingRef.current = false; if (!immersive) setTapped(false); setControlsVisible(true); };
    // The poster→video reveal latch: fires only when frames are on screen.
    // Once set it never clears — a paused video keeps its frame.
    const onPlaying = () => setRevealed(true);
    const onTime = () => setCurrent(el.currentTime);
    const onMeta = () => setDuration(el.duration || 0);
    const onVol = () => { setVolume(el.volume); setMuted(el.muted); };
    const onEnd = () => setControlsVisible(true);
    el.addEventListener('play', onPlay);
    el.addEventListener('pause', onPause);
    el.addEventListener('playing', onPlaying);
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('loadedmetadata', onMeta);
    el.addEventListener('durationchange', onMeta);
    el.addEventListener('volumechange', onVol);
    el.addEventListener('ended', onEnd);
    return () => {
      el.removeEventListener('play', onPlay);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('playing', onPlaying);
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('loadedmetadata', onMeta);
      el.removeEventListener('durationchange', onMeta);
      el.removeEventListener('volumechange', onVol);
      el.removeEventListener('ended', onEnd);
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = videoRef.current;
    if (el) el.playbackRate = parseFloat(SPEEDS[speed]);
  }, [speed]);

  function togglePlay() {
    setTapped((t) => !t);
  }
  function seek(e: ChangeEvent<HTMLInputElement>) {
    const el = videoRef.current;
    if (!el) return;
    const t = parseFloat(e.target.value);
    el.currentTime = t;
    setCurrent(t);
  }
  function changeVolume(e: ChangeEvent<HTMLInputElement>) {
    const el = videoRef.current;
    if (!el) return;
    const v = parseFloat(e.target.value);
    el.volume = v;
    el.muted = v === 0;
  }
  function toggleMute() {
    const el = videoRef.current;
    if (!el) return;
    el.muted = !el.muted;
  }
  function toggleFullscreen() {
    const el = videoRef.current;
    if (!el) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else el.requestFullscreen().catch(() => {});
  }

  const cover = fit === 'cover' || immersive;
  const effectiveRatio = ratio ?? (width && height ? width / height : 4 / 3);
  const isAspectVideo = !fill && !immersive && cover && Math.abs(effectiveRatio - 16 / 9) < 0.001;
  const capped = !fill && !immersive && !!maxWidth;
  // A height cap only bites for a portrait clip (ratio < 1): a landscape clip at
  // full width is already shorter than the cap, so the cap is a no-op for it. A
  // portrait clip's frame shrinks to fit the capped height — center it in the
  // full-width black letterbox (the same shape HlsVideoPlayer's heightCapped
  // cap produces) instead of leaving it left-aligned with a gap on the right.
  const heightCapped = !fill && !immersive && !isAspectVideo && !!maxHeight && effectiveRatio < 1;
  const containerStyle: CSSProperties = fill || immersive ? {} : isAspectVideo ? {} : { aspectRatio: effectiveRatio, maxHeight, ...(capped ? { maxWidth } : {}) };
  const progress = duration > 0 ? (current / duration) * 100 : 0;
  const rackVisible = controlsVisible || pointerOver;

  const player = (
    <div
      data-testid={testId}
      className={cn(
        'overflow-hidden group relative cursor-pointer bg-black',
        fill || immersive ? 'h-full w-full' : isAspectVideo && 'aspect-video',
        (capped || heightCapped) && 'mx-auto',
        className,
      )}
      style={containerStyle}
      onClick={(e) => {
        e.stopPropagation();
        setTapped((t) => !t);
      }}
      role="button"
      tabIndex={0}
      aria-label={playing ? 'Pause video' : 'Play video'}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          setTapped((t) => !t);
        }
      }}
      onMouseEnter={() => { pointerOverRef.current = true; setPointerOver(true); setControlsVisible(true); }}
      onMouseMove={() => { setControlsVisible(true); if (hideTimer.current) clearTimeout(hideTimer.current); hideTimer.current = setTimeout(() => { if (playingRef.current && !pointerOverRef.current) setControlsVisible(false); }, 2500); }}
      onMouseLeave={() => { pointerOverRef.current = false; setPointerOver(false); if (hideTimer.current) clearTimeout(hideTimer.current); hideTimer.current = setTimeout(() => { if (playingRef.current && !pointerOverRef.current) setControlsVisible(false); }, 2500); }}
    >
      {/* The poster — always the backdrop (the thumbnail-first face). It shows
          while the source loads, then the video fades in over it once frames
          are on screen (the no-gray idiom, 3.165.1). Both are `absolute inset-0`
          so they occupy the SAME box (stacked) — the video overlays the poster,
          never flows below it. The <video> ALSO carries the native `poster`
          attribute (6.39.3): never the visible face (the element stays
          opacity-0 until it has played, and this <img> is what the reader
          sees), but the phone's system media controls read `element.poster`
          for their artwork — without it a feed video owns the controls with
          no thumbnail (the OS falls back to the app icon). */}
      {poster && (
        <ReliableImage
          src={poster}
          alt=""
          className={cn(
            'absolute inset-0 h-full w-full',
            cover ? 'object-cover' : 'object-contain',
          )}
        />
      )}
      <ReliableVideo
        ref={videoRef}
        src={url}
        poster={poster}
        className={cn(
          'absolute inset-0 w-full h-full transition-opacity duration-200',
          cover ? 'object-cover' : 'object-contain',
          revealed ? 'opacity-100' : 'opacity-0',
        )}
        preload="none"
        playsInline
        muted={immersive ? immersiveMuted : muted}
        loop
      />
      {!playing && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/20">
          <div className="flex items-center justify-center w-14 h-14 rounded-full bg-background/80 backdrop-blur-sm">
            <Play className="w-6 h-6 text-foreground ml-0.5" strokeWidth={2} fill="currentColor" />
          </div>
        </div>
      )}
      {playing && !rackVisible && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <Pause className="w-8 h-8 text-foreground/60 animate-pulse" strokeWidth={1.5} />
        </div>
      )}
      {/* The control rack — the same surface as the hls path (consistency). */}
      {playing && (
        <div
          data-testid="player-controls"
          className={cn(
            'absolute inset-x-0 bottom-0 flex flex-col gap-1.5 px-3 pb-2.5 pt-8 transition-opacity duration-200',
            'bg-gradient-to-t from-black/80 via-black/30 to-transparent',
            rackVisible ? 'opacity-100' : 'opacity-0 pointer-events-none',
          )}
        >
          <div className="group/scrub relative flex h-4 items-center">
            <div className="absolute inset-x-0 h-1 rounded-full bg-white/25" />
            <div className="absolute h-1 rounded-full bg-brand" style={{ width: `${progress}%` }} aria-hidden />
            <input
              type="range"
              data-testid="scrubber"
              aria-label="Seek"
              min={0}
              max={duration || 0}
              step={0.1}
              value={current}
              onChange={seek}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full cursor-pointer appearance-none bg-transparent
                [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-3
                [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-foreground
                [&::-webkit-slider-thumb]:opacity-0 group-hover/scrub:[&::-webkit-slider-thumb]:opacity-100
                [&::-moz-range-thumb]:h-3 [&::-moz-range-thumb]:w-3 [&::-moz-range-thumb]:rounded-full
                [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-foreground"
            />
          </div>
          <div className="flex items-center gap-1">
            <IconBtn aria-label={playing ? 'Pause' : 'Play'} data-testid="play-pause-button" onClick={(e) => { e.stopPropagation(); togglePlay(); }} className="h-8 w-8">
              {playing ? <Pause className="w-4 h-4" strokeWidth={2} /> : <Play className="w-4 h-4 ml-0.5" strokeWidth={2} fill="currentColor" />}
            </IconBtn>
            <IconBtn aria-label={muted ? 'Unmute' : 'Mute'} data-testid="volume-toggle" onClick={(e) => { e.stopPropagation(); toggleMute(); }} className="h-8 w-8">
              {muted || volume === 0 ? <VolumeX className="w-4 h-4" strokeWidth={2} /> : <Volume2 className="w-4 h-4" strokeWidth={2} />}
            </IconBtn>
            <input
              type="range"
              data-testid="volume-slider"
              aria-label="Volume"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={changeVolume}
              onClick={(e) => e.stopPropagation()}
              className="hidden w-12 cursor-pointer accent-brand sm:block"
            />
            <span data-testid="time-display" className="ml-1 text-xs font-mono tabular-nums text-foreground/90">
              {fmtTime(current)}<span className="text-foreground/50"> / {fmtTime(duration)}</span>
            </span>
            <div className="ml-auto flex items-center gap-1">
              <RackMenu label="Playback speed" testId="speed-select" value={speed} options={[...SPEEDS]} onPick={setSpeed} icon={<Gauge className="w-4 h-4" strokeWidth={2} />} />
              <IconBtn aria-label="Fullscreen" data-testid="fullscreen-button" onClick={(e) => { e.stopPropagation(); toggleFullscreen(); }} className="h-8 w-8">
                <Maximize2 className="w-4 h-4" strokeWidth={2} />
              </IconBtn>
            </div>
          </div>
        </div>
      )}
      {showDuration && durationSeconds && !playing && (
        <div className="absolute bottom-1.5 right-1.5 bg-background/80 rounded px-1.5 text-[0.625rem] font-mono tabular-nums text-foreground">
          {formatDuration(durationSeconds)}
        </div>
      )}
    </div>
  );

  // A portrait clip at a height cap is centered in a FULL-WIDTH BLACK "photobox"
  // (the same shape HlsVideoPlayer's heightCapped cap produces: a black outer
  // box, the clip centered, black bars on the sides) instead of a centered box
  // with grey (card) sides. A landscape clip is full-width (no cap) and renders
  // the player directly.
  if (heightCapped) {
    return <div className="w-full bg-black">{player}</div>;
  }
  return player;
}

function YouTubeEmbed({ id, ratio, testId, className }: { id: string; ratio?: number; testId?: string; className?: string }) {
  const ar = ratio ?? 16 / 9;
  return (
    <div
      data-testid={testId}
      className={cn('bg-elevated overflow-hidden relative', className)}
      style={{ aspectRatio: ar }}
    >
      <iframe
        src={`https://www.youtube.com/embed/${id}`}
        title="YouTube video"
        className="absolute inset-0 h-full w-full"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowFullScreen
      />
    </div>
  );
}
