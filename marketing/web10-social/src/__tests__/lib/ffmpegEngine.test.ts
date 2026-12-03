import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const instances = vi.hoisted(() => [] as Array<{
  load: ReturnType<typeof vi.fn>; exec: ReturnType<typeof vi.fn>; terminate: ReturnType<typeof vi.fn>;
  readFile: ReturnType<typeof vi.fn>;
  progress?: (event: { time: number; progress: number }) => void;
}>);
const plans = vi.hoisted(() => ({ holdLoad: false, holdExec: false }));

vi.mock('@ffmpeg/ffmpeg', () => ({
  FFFSType: { WORKERFS: 'WORKERFS' },
  FFmpeg: class {
    load = vi.fn(() => plans.holdLoad ? new Promise(() => {}) : Promise.resolve(true));
    exec = vi.fn(() => plans.holdExec ? new Promise(() => {}) : Promise.resolve(0));
    terminate = vi.fn();
    createDir = vi.fn().mockResolvedValue(true);
    mount = vi.fn().mockResolvedValue(true);
    readFile = vi.fn().mockResolvedValue(new Uint8Array([1]));
    deleteFile = vi.fn().mockResolvedValue(true);
    deleteDir = vi.fn().mockResolvedValue(true);
    unmount = vi.fn().mockResolvedValue(true);
    progress?: (event: { time: number; progress: number }) => void;
    on(_event: string, callback: typeof this.progress) { this.progress = callback; }
    off() { this.progress = undefined; }
    constructor() { instances.push(this); }
  },
}));

beforeEach(() => { vi.resetModules(); vi.useFakeTimers(); instances.length = 0; plans.holdLoad = false; plans.holdExec = false; });
afterEach(() => vi.useRealTimers());
const file = new File(['fixture'], 'clip.mp4', { type: 'video/mp4' });
const edit = { startTime: 0, endTime: 600, filter: null };

it('terminates a stuck initial load and lets the next attempt start a fresh worker', async () => {
  const { loadFFmpeg, VIDEO_WORKER_IDLE_MS } = await import('@/lib/ffmpegEngine');
  plans.holdLoad = true;
  const verdict = expect(loadFFmpeg()).rejects.toThrow(/stopped responding/i);
  await vi.advanceTimersByTimeAsync(VIDEO_WORKER_IDLE_MS);
  await verdict;
  expect(instances[0].terminate).toHaveBeenCalledTimes(1);
  plans.holdLoad = false;
  await expect(loadFFmpeg()).resolves.toBe(instances[1]);
});

it('keeps a moving encode beyond the idle window but terminates repeated progress with no advance', async () => {
  const { transcodeWithFFmpeg, VIDEO_WORKER_IDLE_MS } = await import('@/lib/ffmpegEngine');
  plans.holdExec = true;
  const verdict = expect(transcodeWithFFmpeg(file, edit)).rejects.toThrow(/stopped responding/i);
  await vi.advanceTimersByTimeAsync(VIDEO_WORKER_IDLE_MS - 1);
  instances[0].progress?.({ time: 1000, progress: 0.1 });
  await vi.advanceTimersByTimeAsync(VIDEO_WORKER_IDLE_MS - 1);
  expect(instances[0].terminate).not.toHaveBeenCalled();
  instances[0].progress?.({ time: 1000, progress: 0.1 });
  await vi.advanceTimersByTimeAsync(1);
  await verdict;
  expect(instances[0].terminate).toHaveBeenCalledTimes(1);
});

it('cancels an active edit, ignores its late result and allows the next edit', async () => {
  const { transcodeWithFFmpeg, loadFFmpeg } = await import('@/lib/ffmpegEngine');
  const controller = new AbortController();
  await loadFFmpeg();
  let finish!: (code: number) => void;
  instances[0].exec.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const verdict = expect(transcodeWithFFmpeg(file, edit, undefined, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  await vi.advanceTimersByTimeAsync(0);
  controller.abort();
  await verdict;
  finish(0);
  expect(instances[0].terminate).toHaveBeenCalledTimes(1);
  await expect(transcodeWithFFmpeg(file, edit)).resolves.toMatchObject({ type: 'video/mp4' });
  expect(instances).toHaveLength(2);
});

it('refuses an empty output even if the encoder exits successfully', async () => {
  const { transcodeWithFFmpeg, loadFFmpeg } = await import('@/lib/ffmpegEngine');
  await loadFFmpeg();
  instances[0].readFile.mockResolvedValueOnce(new Uint8Array());
  await expect(transcodeWithFFmpeg(file, edit)).rejects.toThrow('No video was produced');
  expect(instances[0].terminate).toHaveBeenCalledTimes(1);
  await expect(transcodeWithFFmpeg(file, edit)).resolves.toMatchObject({ type: 'video/mp4' });
  expect(instances[1].terminate).toHaveBeenCalledTimes(1);
});
