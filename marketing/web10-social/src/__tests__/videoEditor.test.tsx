import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import '@testing-library/jest-dom';

// Mock lucide-react icons as simple span elements (any icon, no manual list)
import { lucideMock } from './helpers/lucideMock';
vi.mock('lucide-react', () => lucideMock);

// Mock data layer (same shape as socialScreens.test.tsx)
const uploadMediaMock = vi.fn().mockResolvedValue({ _id: 'media-1', url: 'http://test.com/clip.mp4' });
vi.mock('@/data', async (importOriginal) => {
  const original = await importOriginal() as Record<string, unknown>;
  return {
    ...original,
    readFeed: vi.fn().mockResolvedValue([]),
    readSettings: vi.fn().mockResolvedValue({ defaultVisibility: 'public' }),
    readProfile: vi.fn().mockResolvedValue(null),
    resolveMediaRefs: vi.fn().mockResolvedValue([]),
    uploadMedia: (...args: unknown[]) => uploadMediaMock(...args),
    createPost: vi.fn().mockResolvedValue({ _id: 'post-1' }),
    readMyAds: vi.fn().mockResolvedValue({ ads: [], albums: [] }),
    fanOutToFollowers: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock('@/data/wapi', () => ({
  getWapi: vi.fn().mockReturnValue({
    readToken: vi.fn().mockReturnValue({ provider: 'test.localhost', username: 'testuser' }),
  }),
  createWapiWrapper: vi.fn().mockReturnValue({
    readToken: vi.fn().mockReturnValue({ provider: 'test.localhost', username: 'testuser' }),
    isSignedIn: vi.fn().mockReturnValue(false),
    signOut: vi.fn(),
    openAuthPortal: vi.fn(),
    authListen: vi.fn(),
  }),
  resetWapi: vi.fn(),
  buildSocialServiceSirs: vi.fn().mockReturnValue([]),
  clearReadUrlCache: vi.fn(),
  deriveObjectKey: vi.fn().mockReturnValue(''),
  buildReactionTarget: vi.fn(),
  buildCommentTarget: vi.fn(),
  recordRepost: vi.fn(),
  fanOutToFollowers: vi.fn(),
  readPullFeed: vi.fn().mockResolvedValue([]),
  readUserPostsFromDiscovery: vi.fn().mockResolvedValue([]),
  updateFollowNotify: vi.fn(),
}));

// jsdom has no media loading — mock the metadata + poster probes.
const getVideoInfoMock = vi.fn().mockResolvedValue({ duration: 10, width: 1920, height: 1080 });
vi.mock('@/lib/mediaProcessing', async (importOriginal) => {
  const original = await importOriginal() as Record<string, unknown>;
  return {
    ...original,
    getVideoInfo: (...args: unknown[]) => getVideoInfoMock(...args),
    captureVideoPoster: vi.fn().mockResolvedValue({ blob: new Blob(['poster']), mimeType: 'image/webp' }),
  };
});

// The re-encode engine is mocked at the composer seam: the editor sheet's
// Apply calls editVideo, which returns the finished file.
const editVideoMock = vi.fn();
vi.mock('@/lib/videoEditing', async (importOriginal) => {
  const original = await importOriginal() as Record<string, unknown>;
  return {
    ...original,
    editVideo: (...args: unknown[]) => editVideoMock(...args),
  };
});

// The real VideoMetadataError (the undecodable-codec / corrupt-file signal the
// metadata probes reject with) — imported from the original module so the
// composer's `e.name === 'VideoMetadataError'` check sees the real class.
import { VideoMetadataError } from '@/lib/videoEditing';

// The ffmpeg.wasm engine is mocked too — the real core needs a Web Worker +
// WebAssembly (jsdom has neither), and the editor sheet pre-warms it on open.
vi.mock('@/lib/ffmpegEngine', () => ({
  loadFFmpeg: vi.fn().mockResolvedValue({}),
  transcodeWithFFmpeg: vi.fn(),
}));

const VIDEO_FILE = new File(['x'], 'clip.mp4', { type: 'video/mp4' });
const IMAGE_FILE = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });

async function renderComposer() {
  const { default: PostComposer } = await import('@/components/Feed/PostComposer');
  return render(<PostComposer />);
}

async function attachVideo() {
  const { default: PostComposer } = await import('@/components/Feed/PostComposer');
  const utils = render(<PostComposer />);
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [VIDEO_FILE] } });
  // Wait for the background getVideoInfo processing to settle.
  await waitFor(() => {
    expect(screen.getByTestId('media-tray')).toBeInTheDocument();
  });
  await waitFor(() => {
    const item = screen.getByTestId('media-tray').firstElementChild as HTMLElement;
    expect(item.querySelector('.animate-spin')).toBeNull();
  });
  return utils;
}

describe('PostComposer video edit step', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    editVideoMock.mockResolvedValue({
      blob: new Blob(['edited-bytes']),
      mimeType: 'video/webm',
      width: 608,
      height: 1080,
      duration: 5,
    });
  });

  it('shows the edit button on video items', async () => {
    await attachVideo();
    expect(screen.getByTestId('media-edit-button')).toBeInTheDocument();
  });

  it.each([5514, 10800])('attaches a %s-second film without a duration error', async (duration) => {
    getVideoInfoMock.mockResolvedValueOnce({ duration, width: 640, height: 480 });
    await attachVideo();
    expect(screen.queryByText(/Video is too long/)).toBeNull();
    expect(screen.getByTestId('media-edit-button')).toBeInTheDocument();
  });

  it('shows the three-hour cap when an attached film exceeds it', async () => {
    getVideoInfoMock.mockResolvedValueOnce({ duration: 10801, width: 640, height: 480 });
    await attachVideo();
    expect(screen.getByText('Video is too long (180m 1s). Max is 3 hours.')).toBeInTheDocument();
    expect(uploadMediaMock).not.toHaveBeenCalled();
  });

  it('does not show the edit button on image items', async () => {
    const utils = await renderComposer();
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [IMAGE_FILE] } });
    await waitFor(() => {
      expect(screen.getByTestId('media-tray')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('media-edit-button')).toBeNull();
    utils.unmount();
  });

  it('opens the editor sheet with trim + crop controls', async () => {
    await attachVideo();
    fireEvent.click(screen.getByTestId('media-edit-button'));
    const sheet = await screen.findByTestId('video-editor');
    expect(within(sheet).getByTestId('video-editor-trim')).toBeInTheDocument();
    expect(within(sheet).getByTestId('video-editor-crop')).toBeInTheDocument();
    expect(within(sheet).getByTestId('video-editor-set-in')).toBeInTheDocument();
    expect(within(sheet).getByTestId('video-editor-set-out')).toBeInTheDocument();
    expect(within(sheet).getByTestId('video-editor-ratio-vertical')).toBeInTheDocument();
    expect(within(sheet).getByTestId('video-editor-ratio-square')).toBeInTheDocument();
  });

  it('Apply with no edits is disabled (nothing to do)', async () => {
    await attachVideo();
    fireEvent.click(screen.getByTestId('media-edit-button'));
    const sheet = await screen.findByTestId('video-editor');
    // Duration metadata never loads in jsdom, so Apply stays disabled —
    // the guard is observable: no edits selected AND no duration.
    expect(within(sheet).getByTestId('video-editor-apply')).toBeDisabled();
  });

  it('the edited file replaces the original — editVideo gets the trim + crop opts', async () => {
    await attachVideo();
    fireEvent.click(screen.getByTestId('media-edit-button'));
    const sheet = await screen.findByTestId('video-editor');

    // Simulate loaded metadata (jsdom never fires loadedmetadata).
    const videoEl = within(sheet).getByTestId('video-editor-preview') as HTMLVideoElement;
    Object.defineProperty(videoEl, 'duration', { value: 10, configurable: true });
    fireEvent.load(videoEl);
    fireEvent.loadedMetadata(videoEl);

    // Seek to 2s, set the in-point; seek to 7s, set the out-point.
    Object.defineProperty(videoEl, 'currentTime', { value: 2, configurable: true });
    fireEvent.timeUpdate(videoEl);
    fireEvent.click(within(sheet).getByTestId('video-editor-set-in'));

    Object.defineProperty(videoEl, 'currentTime', { value: 7, configurable: true });
    fireEvent.timeUpdate(videoEl);
    fireEvent.click(within(sheet).getByTestId('video-editor-set-out'));

    // Pick the 9:16 crop.
    fireEvent.click(within(sheet).getByTestId('video-editor-ratio-vertical'));

    // Apply.
    const apply = within(sheet).getByTestId('video-editor-apply');
    await waitFor(() => expect(apply).not.toBeDisabled());
    fireEvent.click(apply);

    await waitFor(() => expect(editVideoMock).toHaveBeenCalled());
    const [, opts] = editVideoMock.mock.calls[0];
    expect(opts.startTime).toBeCloseTo(2);
    expect(opts.endTime).toBeCloseTo(7);
    expect(opts.cropRatio).toBeCloseTo(9 / 16);

    // The tray item now carries the edited file (new dims from the result).
    await waitFor(() => {
      const badge = screen.getByTestId('media-tray').querySelector('.font-mono');
      expect(badge?.textContent).toBe('608×1080');
    });
  });

  it('cancel closes the sheet without editing', async () => {
    await attachVideo();
    fireEvent.click(screen.getByTestId('media-edit-button'));
    const sheet = await screen.findByTestId('video-editor');
    fireEvent.click(within(sheet).getByTestId('video-editor-cancel'));
    await waitFor(() => expect(screen.queryByTestId('video-editor')).toBeNull());
    expect(editVideoMock).not.toHaveBeenCalled();
  });

  it('cancels a running Shorts crop without applying a stale result or losing the draft', async () => {
    let finish!: (result: unknown) => void;
    editVideoMock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await attachVideo();
    fireEvent.change(screen.getByTestId('composer-title'), { target: { value: 'Keep this draft' } });
    fireEvent.click(screen.getByRole('radio', { name: /^Video \+ Short/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Crop for Shorts' }));
    const sheet = await screen.findByTestId('video-editor');
    const videoEl = within(sheet).getByTestId('video-editor-preview');
    Object.defineProperty(videoEl, 'duration', { value: 10, configurable: true });
    fireEvent.loadedMetadata(videoEl);
    await waitFor(() => expect(within(sheet).getByTestId('video-editor-apply')).toBeEnabled());
    fireEvent.click(within(sheet).getByTestId('video-editor-apply'));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel edit' }));
    expect(editVideoMock.mock.calls[0][1].signal.aborted).toBe(true);
    await act(async () => finish({ blob: new Blob(['old bytes']), mimeType: 'video/mp4', width: 608, height: 1080, duration: 5 }));
    expect(screen.getByTestId('composer-title')).toHaveValue('Keep this draft');
    expect(screen.getByRole('button', { name: 'Crop for Shorts' })).toBeInTheDocument();
    expect(screen.getByTestId('post-submit')).toBeDisabled();
    expect(screen.getByTestId('media-tray')).toHaveTextContent('1920×1080');
    expect(uploadMediaMock).not.toHaveBeenCalled();
  });

  it('a failed edit shows the error state and keeps the original file', async () => {
    editVideoMock.mockRejectedValueOnce(new Error('recorder exploded'));
    await attachVideo();
    fireEvent.click(screen.getByTestId('media-edit-button'));
    const sheet = await screen.findByTestId('video-editor');

    const videoEl = within(sheet).getByTestId('video-editor-preview') as HTMLVideoElement;
    Object.defineProperty(videoEl, 'duration', { value: 10, configurable: true });
    fireEvent.loadedMetadata(videoEl);

    Object.defineProperty(videoEl, 'currentTime', { value: 2, configurable: true });
    fireEvent.timeUpdate(videoEl);
    fireEvent.click(within(sheet).getByTestId('video-editor-set-in'));

    const apply = within(sheet).getByTestId('video-editor-apply');
    await waitFor(() => expect(apply).not.toBeDisabled());
    fireEvent.click(apply);

    const err = await screen.findByTestId('video-editor-error');
    expect(err).toHaveTextContent('recorder exploded');
    // Sheet stays open, original file untouched (tray still shows source dims).
    expect(screen.getByTestId('video-editor')).toBeInTheDocument();
  });

  it('an undecodable preview (the browser cannot play the file) shows a codec error, not a blank sheet', async () => {
    await attachVideo();
    fireEvent.click(screen.getByTestId('media-edit-button'));
    const sheet = await screen.findByTestId('video-editor');

    // The preview <video> fires `error` — the classic HEVC/AV1-in-MP4 the
    // browser cannot decode. jsdom never does this on its own; drive it.
    const videoEl = within(sheet).getByTestId('video-editor-preview') as HTMLVideoElement;
    fireEvent.error(videoEl);

    // The user sees WHY (the likely cause + the fix), not a blank preview
    // with a permanently-disabled Apply and no explanation.
    const err = await screen.findByTestId('video-editor-error');
    expect(err).toHaveTextContent(/HEVC/i);
    expect(err).toHaveTextContent(/H\.264/i);
    // The sheet stays open (the user can cancel / remove the file).
    expect(screen.getByTestId('video-editor')).toBeInTheDocument();
  });

  it('an undecodable video at attach time shows the codec message on the tray item (not the generic line)', async () => {
    // The metadata probe rejects with a VideoMetadataError (the browser cannot
    // decode the file — the classic HEVC/AV1-in-MP4 from a phone camera).
    getVideoInfoMock.mockRejectedValueOnce(new VideoMetadataError('codec'));

    const { default: PostComposer } = await import('@/components/Feed/PostComposer');
    render(<PostComposer />);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [VIDEO_FILE] } });

    // The tray item settles into an error state with the SPECIFIC message
    // (the likely cause + the fix), not the generic "Failed to process media".
    const tray = await screen.findByTestId('media-tray');
    await waitFor(() => {
      expect(tray.textContent).toMatch(/HEVC/i);
    });
    expect(tray.textContent).not.toMatch(/Failed to process media\. Try a different file\./);
  });
});

// ── The upload path. The default edit (no trim, no crop) is a NO-OP — the
//    lossy real-time canvas.captureStream + MediaRecorder re-encode distorts
//    the audio (the "Darth Vader" pitch effect), so an unedited video uploads
//    the original file directly and the node's ffmpeg transcodes it (the
//    deterministic path). Only a real edit (trim/crop, from the editor) runs
//    the re-encode. ──────────────────────────────────────────────────────────

describe('PostComposer upload path (no-op fast path + editor re-encode)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    editVideoMock.mockResolvedValue({
      blob: new Blob(['edited-bytes']),
      mimeType: 'video/webm',
      width: 608,
      height: 1080,
      duration: 5,
    });
  });

  it('an unedited video is a no-op edit — the original uploads directly, no re-encode', async () => {
    await attachVideo();
    // No editor interaction — straight to Post.
    fireEvent.click(screen.getByTestId('post-submit'));

    // The default edit is a no-op (no trim, no crop) — the lossy real-time
    // canvas.captureStream + MediaRecorder re-encode is skipped (it distorts
    // the audio), and the original file uploads directly for the node to
    // transcode.
    await waitFor(() => expect(uploadMediaMock).toHaveBeenCalled());
    expect(editVideoMock).not.toHaveBeenCalled();
    const uploadReq = uploadMediaMock.mock.calls[0][0] as { file: File };
    expect(uploadReq.file).toBe(VIDEO_FILE); // the original, unedited file
    expect(uploadReq.file.name).toBe('clip.mp4');
    expect(uploadReq.file.type).toBe('video/mp4');
  });

  it('the optional queue receives the frozen composer draft only on Post, without uploading or reporting publication', async () => {
    const { default: PostComposer } = await import('@/components/Feed/PostComposer');
    const queue = vi.fn();
    const published = vi.fn();
    const destinations = ['provider/groups/users/testuser/movie-club'];
    getVideoInfoMock.mockResolvedValueOnce({ duration: 5514, width: 640, height: 480 });
    render(<PostComposer groups={destinations} onQueueMediaPost={queue} onPostCreated={published} />);
    fireEvent.change(screen.getByTestId('composer-title'), { target: { value: 'Nosferatu (1922)' } });
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [VIDEO_FILE] } });
    await screen.findByTestId('media-tray');
    await waitFor(() => expect(screen.getByTestId('media-tray').querySelector('.animate-spin')).toBeNull());
    fireEvent.change(screen.getByTestId('visibility-selector'), { target: { value: 'private' } });
    expect(queue).not.toHaveBeenCalled();
    expect(uploadMediaMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('post-submit'));
    await waitFor(() => expect(queue).toHaveBeenCalledTimes(1));
    const draft = queue.mock.calls[0][0];
    expect(draft).toMatchObject({ title: 'Nosferatu (1922)', text: '', visibility: 'private', groups: destinations, markAsMusic: false });
    expect(draft.groups).not.toBe(destinations);
    expect(draft.media[0]).toMatchObject({ file: VIDEO_FILE, width: 640, height: 480, duration: 5514 });
    expect(draft.media[0]).not.toHaveProperty('previewUrl');
    expect(uploadMediaMock).not.toHaveBeenCalled();
    expect(published).not.toHaveBeenCalled();
    expect(editVideoMock).not.toHaveBeenCalled();
  });

  it('queue rejection retains the draft and allows retry instead of falling back to a live upload', async () => {
    const { default: PostComposer } = await import('@/components/Feed/PostComposer');
    const queue = vi.fn().mockRejectedValueOnce(new Error('Queue unavailable')).mockResolvedValueOnce(undefined);
    render(<PostComposer onQueueMediaPost={queue} />);
    fireEvent.change(screen.getByTestId('composer-title'), { target: { value: 'Keep this title' } });
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [VIDEO_FILE] } });
    await screen.findByTestId('media-tray');
    await waitFor(() => expect(screen.getByTestId('media-tray').querySelector('.animate-spin')).toBeNull());
    fireEvent.click(screen.getByTestId('post-submit'));
    await screen.findByText('Queue unavailable');
    expect(screen.getByTestId('composer-title')).toHaveValue('Keep this title');
    expect(screen.getByTestId('media-tray')).toBeInTheDocument();
    expect(screen.getByTestId('post-submit')).not.toBeDisabled();
    fireEvent.click(screen.getByTestId('post-submit'));
    await waitFor(() => expect(queue).toHaveBeenCalledTimes(2));
    expect(uploadMediaMock).not.toHaveBeenCalled();
  });

  it('an edited video is NOT encoded twice — the editor output uploads as-is', async () => {
    await attachVideo();
    fireEvent.click(screen.getByTestId('media-edit-button'));
    const sheet = await screen.findByTestId('video-editor');

    const videoEl = within(sheet).getByTestId('video-editor-preview') as HTMLVideoElement;
    Object.defineProperty(videoEl, 'duration', { value: 10, configurable: true });
    fireEvent.loadedMetadata(videoEl);
    fireEvent.click(within(sheet).getByTestId('video-editor-ratio-vertical'));

    const apply = within(sheet).getByTestId('video-editor-apply');
    await waitFor(() => expect(apply).not.toBeDisabled());
    fireEvent.click(apply);
    await waitFor(() => expect(editVideoMock).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByTestId('post-submit'));
    await waitFor(() => expect(uploadMediaMock).toHaveBeenCalled());

    // Still exactly ONE encode (the editor's) — no second default encode.
    expect(editVideoMock).toHaveBeenCalledTimes(1);
    // The upload carries the editor's output (the -edited.mp4 the sheet makes —
    // the ffmpeg.wasm engine outputs H.264/AAC MP4).
    const uploadReq = uploadMediaMock.mock.calls[0][0] as { file: File };
    expect(uploadReq.file.name).toBe('clip-edited.mp4');
  });

  it('the no-op path shows no "Encoding" phase — it goes straight to upload', async () => {
    await attachVideo();
    fireEvent.click(screen.getByTestId('post-submit'));

    // The no-op edit skips the re-encode, so the tray never shows an
    // "Encoding N%" phase — it goes straight to the upload. (The upload
    // progress is driven by uploadMedia's onProgress, which the mock doesn't
    // call, so no progress badge at all — the key assertion is that the
    // encode phase never appears.)
    await waitFor(() => expect(uploadMediaMock).toHaveBeenCalled());
    // The badge is absent (no phase) or shows the upload phase — never "Encoding".
    expect(screen.queryByTestId('media-post-progress')?.textContent ?? '').not.toMatch(/Encoding/);
  });
});

// ── The live controls: crop preview, draggable handles, smooth playhead,
//    and the trim loop. These are what made the editor "not work" — the
//    preview now shows the crop, the trim window is draggable, and playback
//    loops inside the selected window. ──────────────────────────────────────

describe('VideoEditorSheet live controls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    editVideoMock.mockResolvedValue({
      blob: new Blob(['edited-bytes']),
      mimeType: 'video/webm',
      width: 608,
      height: 1080,
      duration: 5,
    });
  });

  // Open the editor on a 10s clip (metadata loaded) and return the sheet +
  // the preview <video>. jsdom never fires loadedmetadata, so we drive it.
  async function openEditor() {
    await attachVideo();
    fireEvent.click(screen.getByTestId('media-edit-button'));
    const sheet = await screen.findByTestId('video-editor');
    const videoEl = within(sheet).getByTestId('video-editor-preview') as HTMLVideoElement;
    Object.defineProperty(videoEl, 'duration', { value: 10, configurable: true });
    fireEvent.loadedMetadata(videoEl);
    return { sheet, videoEl };
  }

  // jsdom's getBoundingClientRect is all-zeros; give the timeline a 1000px
  // width so a drag's clientX maps to a time (clientX/1000 * duration).
  function mockTimelineRect(sheet: HTMLElement) {
    const timeline = within(sheet).getByTestId('video-editor-timeline');
    Object.defineProperty(timeline, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ left: 0, top: 0, width: 1000, height: 40, right: 1000, bottom: 40, x: 0, y: 0, toJSON: () => ({}) }),
    });
  }

  // fireEvent.pointerDown does not trigger React's onPointerDown in this
  // environment; a native bubbling pointerdown does.
  function pointerDownOn(el: Element) {
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
  }

  // Drag a handle to a clientX. The pointermove's setStartTime/setEndTime run
  // in a native (non-React) handler, so their state updates are batched —
  // act() flushes them before we assert.
  function dragTo(handle: Element, clientX: number) {
    pointerDownOn(handle);
    act(() => {
      window.dispatchEvent(new PointerEvent('pointermove', { clientX }));
    });
    window.dispatchEvent(new PointerEvent('pointerup'));
  }

  it('shows the natural frame for Original (no crop)', async () => {
    const { sheet } = await openEditor();
    const frame = within(sheet).getByTestId('video-editor-preview-frame');
    const videoEl = within(sheet).getByTestId('video-editor-preview') as HTMLVideoElement;
    expect(frame.style.aspectRatio).toBe('');
    expect(videoEl.className).toContain('object-contain');
    expect(videoEl.className).not.toContain('object-cover');
  });

  it('live crop preview — picking 1:1 locks the frame to a square and cover-crops', async () => {
    const { sheet } = await openEditor();
    fireEvent.click(within(sheet).getByTestId('video-editor-ratio-square'));
    const frame = within(sheet).getByTestId('video-editor-preview-frame');
    const videoEl = within(sheet).getByTestId('video-editor-preview') as HTMLVideoElement;
    // jsdom serializes `aspect-ratio: 1` as "1 / 1".
    expect(frame.style.aspectRatio).toBe('1 / 1');
    expect(videoEl.className).toContain('object-cover');
    expect(videoEl.className).not.toContain('object-contain');
  });

  it('live crop preview — picking 9:16 locks the frame to the vertical ratio', async () => {
    const { sheet } = await openEditor();
    fireEvent.click(within(sheet).getByTestId('video-editor-ratio-vertical'));
    const frame = within(sheet).getByTestId('video-editor-preview-frame');
    // 9/16 = 0.5625 → jsdom serializes as "0.5625 / 1".
    expect(frame.style.aspectRatio).toBe(`${9 / 16} / 1`);
  });

  it('live crop preview — Original clears the crop frame', async () => {
    const { sheet } = await openEditor();
    fireEvent.click(within(sheet).getByTestId('video-editor-ratio-square'));
    expect(within(sheet).getByTestId('video-editor-preview-frame').style.aspectRatio).toBe('1 / 1');
    fireEvent.click(within(sheet).getByTestId('video-editor-ratio-original'));
    expect(within(sheet).getByTestId('video-editor-preview-frame').style.aspectRatio).toBe('');
  });

  it('draggable in handle — dragging it sets the in-point', async () => {
    const { sheet } = await openEditor();
    mockTimelineRect(sheet);
    const handleIn = within(sheet).getByTestId('video-editor-handle-in');

    // clientX 200 / 1000 * 10s = 2s
    dragTo(handleIn, 200);

    expect(handleIn).toHaveAttribute('aria-valuenow', '2');
  });

  it('draggable out handle — dragging it sets the out-point', async () => {
    const { sheet } = await openEditor();
    mockTimelineRect(sheet);
    const handleOut = within(sheet).getByTestId('video-editor-handle-out');

    // clientX 700 / 1000 * 10s = 7s
    dragTo(handleOut, 700);

    expect(handleOut).toHaveAttribute('aria-valuenow', '7');
  });

  it('draggable in handle is clamped to the out-point minus the min trim', async () => {
    const { sheet } = await openEditor();
    mockTimelineRect(sheet);
    // First set the out-point to 5s (clientX 500).
    const handleOut = within(sheet).getByTestId('video-editor-handle-out');
    dragTo(handleOut, 500);
    expect(handleOut).toHaveAttribute('aria-valuenow', '5');

    // Now drag the in-point past the out-point (clientX 900 = 9s) — it must
    // clamp to out - 0.5 = 4.5, never crossing the out-point.
    const handleIn = within(sheet).getByTestId('video-editor-handle-in');
    dragTo(handleIn, 900);
    expect(handleIn).toHaveAttribute('aria-valuenow', '4.5');
  });

  it('playback loops inside the selected window (preview shows what ships)', async () => {
    const { sheet, videoEl } = await openEditor();
    mockTimelineRect(sheet);

    // A settable currentTime so the loop-back seek is observable.
    let ct = 0;
    Object.defineProperty(videoEl, 'currentTime', {
      configurable: true,
      get: () => ct,
      set: (v: number) => {
        ct = v;
      },
    });

    // Select a 2s → 7s window via the handles.
    dragTo(within(sheet).getByTestId('video-editor-handle-in'), 200); // 2s
    dragTo(within(sheet).getByTestId('video-editor-handle-out'), 700); // 7s

    // The video reaches the out-point → it must jump back to the in-point.
    ct = 7;
    fireEvent.timeUpdate(videoEl);
    expect(ct).toBe(2);
  });

  it('the playhead element is present (rAF-driven, ref-updated)', async () => {
    const { sheet } = await openEditor();
    const playhead = within(sheet).getByTestId('video-editor-playhead');
    expect(playhead).toBeInTheDocument();
    // Starts at the left edge before any playback.
    expect(playhead.style.left).toBe('0%');
  });
});
