// The deterministic client-side transcode engine (ffmpeg.wasm).
//
// Replaces the old real-time `canvas.captureStream` + `MediaRecorder` re-encode,
// which dropped/mis-timed audio samples (the "Darth Vader" pitch effect) and
// drifted A/V whenever the main thread stuttered. ffmpeg.wasm runs the full
// FFmpeg binary in a Web Worker as a file-to-file operation: no playback, no
// real-time capture, frame-accurate trim + crop, guaranteed A/V sync.
//
// Self-hosted: the ~32MB core is imported with `?url` so Vite emits it as an
// asset served from OUR origin (not unpkg). The single-threaded core needs no
// COOP/COEP headers. Lazy-loaded on editor open (the intent signal) — the
// no-op fast path (unedited videos) never touches it.

import { FFmpeg, FFFSType } from '@ffmpeg/ffmpeg';
// Self-host the core: `?url` makes Vite emit each file as an asset served from
// OUR origin (not unpkg). `@ffmpeg/core` → the JS loader, `@ffmpeg/core/wasm`
// → the WASM binary (the package's two export subpaths).
import coreURL from '@ffmpeg/core?url';
import wasmURL from '@ffmpeg/core/wasm?url';

let ffmpeg: FFmpeg | null = null;
let loading: Promise<FFmpeg> | null = null;
let editTail: Promise<unknown> = Promise.resolve();
export const VIDEO_WORKER_IDLE_MS = 120_000;

function canceledEdit() { return new DOMException('Video edit canceled.', 'AbortError'); }

function retireWorker(ff: FFmpeg) {
  if (ffmpeg === ff) ffmpeg = null;
  ff.terminate();
}

function watchWorker<T>(ff: FFmpeg, work: (activity: () => void) => Promise<T>, signal?: AbortSignal, disposeOnFailure = false): Promise<T> {
  if (signal?.aborted) return Promise.reject(canceledEdit());
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout>;
    let finished = false;
    const cleanup = () => {
      finished = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
    };
    const stop = (error: Error) => {
      cleanup();
      reject(error); // preserve the reason, not the worker's generic termination error
      retireWorker(ff);
    };
    const cancel = () => stop(canceledEdit());
    const activity = () => {
      if (finished) return;
      clearTimeout(timer);
      timer = setTimeout(() => stop(new Error('The video editor stopped responding. Try the edit again.')), VIDEO_WORKER_IDLE_MS);
    };
    signal?.addEventListener('abort', cancel, { once: true });
    activity();
    work(activity).then(result => {
      if (!finished) { cleanup(); resolve(result); }
    }, error => {
      if (!finished) {
        if (disposeOnFailure) stop(error);
        else { cleanup(); reject(error); }
      }
    });
  });
}

/**
 * Warm one ffmpeg.wasm worker for the next edit. The core assets may be cached
 * by the browser, but a used worker is retired to release its heap. Call this when the user
 * opens the editor (the intent signal) so the download runs in the background
 * while they adjust trim/crop — NOT on app load (most users never edit).
 */
export function loadFFmpeg(): Promise<FFmpeg> {
  if (ffmpeg) return Promise.resolve(ffmpeg);
  if (loading) return loading;
  const attempt = (async () => {
    const ff = new FFmpeg();
    await watchWorker(ff, async () => { await ff.load({ coreURL, wasmURL }); }, undefined, true);
    ffmpeg = ff;
    return ff;
  })();
  loading = attempt;
  const clear = () => { if (loading === attempt) loading = null; };
  void attempt.then(clear, clear);
  return attempt;
}

export interface TranscodeOptions {
  /** In-point in seconds. */
  startTime: number;
  /** Out-point in seconds. */
  endTime: number;
  /** An ffmpeg `-vf` filter (e.g. `crop=…:scale=…`). Null = no video filter. */
  filter: string | null;
}

/**
 * Trim + optionally crop a video deterministically via ffmpeg.wasm. Returns the
 * finished MP4 blob. The node re-transcodes to HLS, so the output just needs to
 * be valid + trimmed + cropped — the preset is `veryfast` (fast, good enough for
 * social; the node's ffmpeg is the final-quality path).
 */
export function transcodeWithFFmpeg(
  file: File,
  opts: TranscodeOptions,
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  const edit = editTail.then(() => runEdit(file, opts, onProgress, signal));
  editTail = edit.catch(() => {}); // a failed edit must not poison the next one
  return edit;
}

async function runEdit(file: File, opts: TranscodeOptions, onProgress?: (fraction: number) => void, signal?: AbortSignal): Promise<Blob> {
  if (signal?.aborted) throw canceledEdit();
  const ff = await loadFFmpeg();
  const inputDir = '/edit-source';
  const inputName = `${inputDir}/input`;
  const outputName = 'output.mp4';

  // ffmpeg.wasm emits progress events as it processes the input — a good
  // spinner estimate for a trim (the output is shorter, so it's approximate).
  let activity: (() => void) | undefined;
  let encodedTime = 0;
  const onFFProgress = ({ progress, time }: { progress: number; time: number }) => {
    if (Number.isFinite(time) && time > encodedTime) {
      encodedTime = time;
      activity?.();
    }
    if (Number.isFinite(progress) && !signal?.aborted) onProgress?.(Math.max(0, Math.min(1, progress)));
  };
  ff.on('progress', onFFProgress);

  const duration = Math.max(0, opts.endTime - opts.startTime);
  const args = [
    '-ss',
    String(opts.startTime),
    '-i',
    inputName,
    '-t',
    String(duration),
    ...(opts.filter ? ['-vf', opts.filter] : []),
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-ar',
    '48000',
    '-movflags',
    '+faststart',
    outputName,
  ];

  try {
    return await watchWorker(ff, async beat => {
      activity = beat;
      // Mount rather than copying the entire source into worker memory.
      await ff.createDir(inputDir);
      beat();
      const mounted = await ff.mount(FFFSType.WORKERFS, { blobs: [{ name: 'input', data: file }] }, inputDir);
      if (!mounted) throw new Error('Could not open the video in the editor.');
      beat();
      const code = await ff.exec(args);
      if (code !== 0) throw new Error(`ffmpeg exited with code ${code}`);
      beat();
      const data = await ff.readFile(outputName);
      if (typeof data === 'string' || !data.byteLength) throw new Error('No video was produced. Your original is unchanged.');
      return new Blob([data], { type: 'video/mp4' });
    }, signal);
  } finally {
    ff.off('progress', onFFProgress);
    // WebAssembly memory does not shrink after unlinking files. Release the
    // whole used heap even after success; the result lives in its own Blob.
    if (ffmpeg === ff) retireWorker(ff);
  }
}
