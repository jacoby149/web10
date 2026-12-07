import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { setVideoMuted } from '../../../shared/discover/src/videoSound';
import { lucideMock } from './helpers/lucideMock';
vi.mock('lucide-react', () => lucideMock);

// Fake hls.js (the vendored script attaches window.Hls) — the same surface
// the player uses: isSupported / loadSource / attachMedia / on / destroy.
class FakeHls {
  static Events = { MANIFEST_PARSED: 'manifestParsed', LEVEL_SWITCHED: 'levelSwitched', ERROR: 'error' };
  static isSupported = vi.fn(() => true);
  static instances: FakeHls[] = [];
  loadSource = vi.fn();
  attachMedia = vi.fn();
  destroy = vi.fn();
  on = vi.fn();
  off = vi.fn();
  levels: { height: number }[] = [];
  currentLevel = -1;
  constructor() { FakeHls.instances.push(this); }
}

beforeEach(() => {
  setVideoMuted(false);
  FakeHls.instances = [];
  vi.clearAllMocks();
  window.Hls = FakeHls as unknown as typeof window.Hls;
});

describe('VideoPlayer — the shared video surface (video-player.md)', () => {
  it('keeps inline controls synchronized with native/system play and pause', async () => {
    const { VideoPlayer } = await import('@/components/Feed/VideoPlayer');
    render(<VideoPlayer source={{ type: 'file', url: 'https://media.example/clip.mp4' }} mode="inline" testId="system-video" />);
    const frame = screen.getByTestId('system-video');
    const video = frame.querySelector('video')!;
    fireEvent.play(video);
    expect(frame).toHaveAttribute('aria-label', 'Pause video');
    fireEvent.pause(video);
    expect(frame).toHaveAttribute('aria-label', 'Play video');
    fireEvent.play(video);
    expect(frame).toHaveAttribute('aria-label', 'Pause video');
  });

  it('hls source renders the full rack (the existing HlsVideoPlayer)', async () => {
    const { VideoPlayer } = await import('@/components/Feed/VideoPlayer');
    render(<VideoPlayer source={{ type: 'hls', manifestUrl: '/v3/media/hls/manifest?doc_id=m1&sig=abc' }} mode="inline" />);
    expect(screen.getByTestId('hls-video-player')).toBeInTheDocument();
    expect(FakeHls.instances.length).toBeGreaterThan(0);
    expect(FakeHls.instances[0].loadSource).toHaveBeenCalledWith(expect.stringContaining('/v3/media/hls/manifest?doc_id=m1&sig=abc'));
  });

  it('file source + inline renders the shared tap-to-play <video>', async () => {
    const { VideoPlayer } = await import('@/components/Feed/VideoPlayer');
    render(
      <VideoPlayer
        source={{ type: 'file', url: 'http://x/v.mp4', width: 1080, height: 1920, durationSeconds: 42 }}
        mode="inline"
        fit="contain"
        testId="vp-inline"
      />,
    );
    const container = screen.getByTestId('vp-inline');
    expect(container.querySelector('video')?.getAttribute('src')).toBe('http://x/v.mp4');
  });

  it('a portrait file clip at a height cap is centered (the "photobox" letterbox), not left-aligned', async () => {
    const { VideoPlayer } = await import('@/components/Feed/VideoPlayer');
    render(
      <VideoPlayer
        source={{ type: 'file', url: 'http://x/v.mp4', width: 720, height: 1280, durationSeconds: 42 }}
        mode="inline"
        fit="contain"
        maxHeight="60vh"
        testId="vp-portrait"
      />,
    );
    const container = screen.getByTestId('vp-portrait');
    // The frame reserves the clip's natural portrait ratio…
    expect(parseFloat(container.style.aspectRatio)).toBeCloseTo(720 / 1280, 5);
    // …and the 60vh cap bites (portrait), so the frame is centered (mx-auto) in
    // a FULL-WIDTH BLACK "photobox" wrapper — black bars on the sides, the same
    // shape HlsVideoPlayer's heightCapped cap produces (not grey card sides).
    expect(container.className).toContain('mx-auto');
    const box = container.parentElement as HTMLElement;
    expect(box.className).toContain('bg-black');
    expect(box.className).toContain('w-full');
  });

  it('file source + cover + 16:9 renders a uniform aspect-video tile (the discover/youtube case)', async () => {
    const { VideoPlayer } = await import('@/components/Feed/VideoPlayer');
    render(
      <VideoPlayer
        source={{ type: 'file', url: 'http://x/v.mp4', width: 1080, height: 1920 }}
        mode="inline"
        fit="cover"
        ratio={16 / 9}
        testId="vp-cover"
      />,
    );
    const container = screen.getByTestId('vp-cover');
    expect(container.className).toMatch(/aspect-video/);
    const video = container.querySelector('video');
    expect(video?.className).toMatch(/object-cover/);
    expect(video?.className).not.toMatch(/object-contain/);
  });

  it('file source + full renders native <video controls> (the lightbox non-transcoded path)', async () => {
    const { VideoPlayer } = await import('@/components/Feed/VideoPlayer');
    render(<VideoPlayer source={{ type: 'file', url: 'http://x/v.mp4' }} mode="full" testId="vp-full" />);
    const video = screen.getByTestId('vp-full') as HTMLVideoElement;
    expect(video.tagName).toBe('VIDEO');
    expect(video.hasAttribute('controls')).toBe(true);
    expect(video.getAttribute('src')).toBe('http://x/v.mp4');
  });

  it('file source + full surfaces the designed error when the native load fails', async () => {
    const { VideoPlayer } = await import('@/components/Feed/VideoPlayer');
    render(<VideoPlayer source={{ type: 'file', url: 'http://x/v.mp4' }} mode="full" testId="vp-full" />);
    const video = screen.getByTestId('vp-full') as HTMLVideoElement;
    // A failed load (403/404/expired presigned URL, undecodable codec) fires
    // `error` on the <video> — the player must degrade to the designed state,
    // not a silent black box (the iOS Safari gap).
    fireEvent.error(video);
    expect(await screen.findByTestId('video-error')).toBeInTheDocument();
    expect(screen.queryByTestId('vp-full')).toBeNull();
  });

  it('youtube source renders an iframe (the Shorts path — a source case, not a component)', async () => {
    const { VideoPlayer } = await import('@/components/Feed/VideoPlayer');
    render(<VideoPlayer source={{ type: 'youtube', id: 'abc123' }} mode="inline" testId="vp-yt" />);
    const iframe = screen.getByTestId('vp-yt').querySelector('iframe');
    expect(iframe).toBeTruthy();
    expect(iframe!.getAttribute('src')).toContain('youtube.com/embed/abc123');
  });

  it('sourceFromMedia: transcoded (done + manifest) → hls; anything else → file', async () => {
    const { sourceFromMedia } = await import('@/components/Feed/VideoPlayer');
    const transcoded = sourceFromMedia({
      url: 'http://x/raw.mp4',
      created_at: '',
      mime_type: 'video/mp4',
      transcoding_settings: { status: 'done', manifest_url: '/m?sig=x', variants: [{ width: 360, height: 640 }] },
    });
    expect(transcoded.type).toBe('hls');
    if (transcoded.type === 'hls') expect(transcoded.manifestUrl).toBe('/m?sig=x');

    const processing = sourceFromMedia({
      url: 'http://x/raw.mp4',
      created_at: '',
      mime_type: 'video/mp4',
      transcoding_settings: { status: 'processing' },
    });
    expect(processing.type).toBe('file');

    const raw = sourceFromMedia({ url: 'http://x/raw.mp4', created_at: '', mime_type: 'video/mp4' });
    expect(raw.type).toBe('file');
  });

  it('the inline tap never reaches the card (the modal-yank invariant)', async () => {
    const { InlineVideo } = await import('@/components/Feed/VideoPlayer');
    const parentClicks = vi.fn();
    render(
      <div onClick={parentClicks}>
        <InlineVideo url="http://x/v.mp4" testId="vp-stop" />
      </div>,
    );
    fireEvent.click(screen.getByTestId('vp-stop'));
    expect(parentClicks).not.toHaveBeenCalled();
  });

  // ── immersive (the Shorts slide — the video fills the frame the surface
  //    gives it; no own ratio box, no phone-width column, no control rack) ──

  it('hls + immersive renders the video-only fill (no rack, no phone-width column)', async () => {
    const { VideoPlayer } = await import('@/components/Feed/VideoPlayer');
    const { container } = render(
      <VideoPlayer
        source={{ type: 'hls', manifestUrl: '/v3/media/hls/manifest?doc_id=m1&sig=abc', width: 720, height: 1280 }}
        mode="inline"
        fit="cover"
        immersive
        active
        testId="vp-imm-hls"
      />,
    );
    // The hls.js source is attached…
    expect(FakeHls.instances.length).toBeGreaterThan(0);
    // …the video fills the frame (absolute inset-0, object-cover)…
    const video = screen.getByTestId('immersive-hls-video') as HTMLVideoElement;
    expect(video.className).toMatch(/object-cover/);
    // …there is NO full rack (the scrubber/quality/speed belong to the
    // lightbox's mode="full")…
    expect(screen.queryByTestId('player-controls')).toBeNull();
    expect(screen.queryByTestId('quality-select')).toBeNull();
    expect(screen.queryByTestId('scrubber')).toBeNull();
    // …and NO phone-width column (the feed's max-w-[280px] is a feed layout).
    expect(container.querySelector('.max-w-\\[280px\\]')).toBeNull();
  });

  it('file + immersive fills the frame (no own aspect-ratio, video absolute + cover)', async () => {
    const { VideoPlayer } = await import('@/components/Feed/VideoPlayer');
    const { container } = render(
      <VideoPlayer
        source={{ type: 'file', url: 'http://x/v.mp4', width: 720, height: 1280 }}
        mode="inline"
        fit="cover"
        immersive
        testId="vp-imm-file"
      />,
    );
    const frame = screen.getByTestId('vp-imm-file');
    // No own aspect-ratio — the frame takes the size the surface gives it.
    expect(frame.style.aspectRatio).toBe('');
    const video = frame.querySelector('video')!;
    expect(video.className).toMatch(/object-cover/);
    expect(video.className).toMatch(/absolute/);
    // No duration badge on the immersive slide (the surface shows its own).
    expect(frame.textContent).not.toContain('42s');
  });

  it('immersive + active requests sound-on playback; inactive pauses', async () => {
    const { VideoPlayer } = await import('@/components/Feed/VideoPlayer');
    const { rerender } = render(
      <VideoPlayer
        source={{ type: 'file', url: 'http://x/v.mp4', width: 720, height: 1280 }}
        mode="inline"
        fit="cover"
        immersive
        active
        testId="vp-imm-loop"
      />,
    );
    const video = screen.getByTestId('vp-imm-loop').querySelector('video')!;
    expect(video.muted).toBe(false);

    // The slide scrolls off-screen (active → false) → paused.
    const pause = vi.spyOn(video, 'pause').mockImplementation(() => {});
    rerender(
      <VideoPlayer
        source={{ type: 'file', url: 'http://x/v.mp4', width: 720, height: 1280 }}
        mode="inline"
        fit="cover"
        immersive
        active={false}
        testId="vp-imm-loop"
      />,
    );
    await waitFor(() => {
      expect(pause).toHaveBeenCalled();
    });
    expect(video.muted).toBe(false);
  });

  it('immersive: a tap toggles play/pause in place and never escapes the slide', async () => {
    const { VideoPlayer } = await import('@/components/Feed/VideoPlayer');
    const slideClicks = vi.fn();
    render(
      <div onClick={slideClicks}>
        <VideoPlayer
          source={{ type: 'file', url: 'http://x/v.mp4', width: 720, height: 1280 }}
          mode="inline"
          fit="cover"
          immersive
          active
          testId="vp-imm-tap"
        />
      </div>,
    );
    const frame = screen.getByTestId('vp-imm-tap');
    const video = frame.querySelector('video')!;
    // Sound-on by default — the tap toggles PLAY, observed via
    // the element's pause/play calls. The spies install after the initial
    // autoplay, so they count only the tap-driven calls.
    expect(video.muted).toBe(false);
    const pause = vi.spyOn(video, 'pause').mockImplementation(() => {});
    const play = vi.spyOn(video, 'play').mockResolvedValue(undefined);
    fireEvent.click(frame);
    await waitFor(() => {
      expect(pause).toHaveBeenCalledTimes(1); // tapped → paused
    });
    expect(slideClicks).not.toHaveBeenCalled(); // the tap never escapes
    fireEvent.click(frame);
    await waitFor(() => {
      expect(play).toHaveBeenCalledTimes(1); // tapped again → playing
    });
  });

  it('immersive: the muted seam un-mutes (the surface speaker toggle)', async () => {
    setVideoMuted(true);
    const { VideoPlayer } = await import('@/components/Feed/VideoPlayer');
    const { rerender } = render(
      <VideoPlayer
        source={{ type: 'file', url: 'http://x/v.mp4', width: 720, height: 1280 }}
        mode="inline"
        fit="cover"
        immersive
        active
        testId="vp-imm-mute"
      />,
    );
    const video = screen.getByTestId('vp-imm-mute').querySelector('video')!;
    expect(video.muted).toBe(true); // default: muted autoplay
    // The surface flips the seam (Shorts' speaker icon) → the element follows.
    rerender(
      <VideoPlayer
        source={{ type: 'file', url: 'http://x/v.mp4', width: 720, height: 1280 }}
        mode="inline"
        fit="cover"
        immersive
        active
        muted={false}
        testId="vp-imm-mute"
      />,
    );
    await waitFor(() => {
      expect(video.muted).toBe(false);
    });
  });

  it('inline (file) shows the poster as a backdrop <img> and reveals the video only once it is playing (the no-gray idiom)', async () => {
    const { InlineVideo } = await import('@/components/Feed/VideoPlayer');
    const { container } = render(
      <InlineVideo url="http://x/v.mp4" poster="http://x/poster.jpg" width={720} height={1280} testId="vp-poster" />,
    );
    const video = container.querySelector('video')!;
    // The poster is a real <img> backdrop — the thumbnail shows first,
    // independently of the video, so the frame is never a gray/black void.
    const poster = container.querySelector('img') as HTMLImageElement;
    expect(poster).toBeTruthy();
    expect(poster.getAttribute('src')).toBe('http://x/poster.jpg');
    // The video is hidden until it has actually played (the `playing` event).
    expect(video.className).toMatch(/opacity-0/);
    fireEvent.playing(video);
    await waitFor(() => expect(video.className).toMatch(/opacity-100/));
    // The element ALSO carries the native poster attribute (6.37.20): never the
    // visible face (the backdrop <img> is), but the feed Media Session reads
    // element.poster for the phone's system-controls artwork — without it a
    // feed video owns the controls with no thumbnail (OS app-icon fallback).
    expect(video.getAttribute('poster')).toBe('http://x/poster.jpg');
  });

  it('immersive hls shows the poster as a backdrop <img> and reveals the video only once it is playing (the no-gray idiom)', async () => {
    const { VideoPlayer } = await import('@/components/Feed/VideoPlayer');
    const { container } = render(
      <VideoPlayer
        source={{ type: 'hls', manifestUrl: '/v3/media/hls/manifest?doc_id=m1&sig=abc', poster: 'http://x/poster.jpg', width: 720, height: 1280 }}
        mode="inline"
        fit="cover"
        immersive
        active
        testId="vp-imm-poster"
      />,
    );
    const video = screen.getByTestId('immersive-hls-video') as HTMLVideoElement;
    const poster = container.querySelector('img') as HTMLImageElement;
    expect(poster).toBeTruthy();
    expect(poster.getAttribute('src')).toBe('http://x/poster.jpg');
    expect(video.className).toMatch(/opacity-0/);
    fireEvent.playing(video);
    await waitFor(() => expect(video.className).toMatch(/opacity-100/));
  });
});
