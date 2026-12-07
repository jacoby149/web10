import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as v3 from '../../data/v3';
import { uploadMedia, refreshMediaUrls, refreshMediaUrl, resolveMediaRefs } from '../../data/posts';
import { API_ORIGIN } from '../../lib/origins';
import { STORAGE_UPLOAD_IDLE_MS } from '../../lib/storageUpload';

// A tiny valid 1x1 PNG (base64 — no Buffer in the browser tsconfig)
const TINY_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8D4HwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
const TINY_PNG = Uint8Array.from(atob(TINY_PNG_B64), (c) => c.charCodeAt(0));

function mockV3Client(overrides: Record<string, unknown> = {}) {
  const mock = {
    isSignedIn: vi.fn(() => true),
    readToken: vi.fn(() => ({ provider: 'web10.app', username: 'alice' })),
    requestMediaUploadUrl: vi.fn().mockImplementation(async (params: { filename: string }) => ({
      upload_url: 'https://minio.example.com/bucket',
      fields: { key: `alice/${params.filename}`, 'Content-Type': 'image/png' },
      object_key: `alice/${params.filename}`,
      content_type: 'image/png',
    })),
    confirmMediaUpload: vi.fn().mockImplementation(async (metadata: Record<string, unknown>) => ({
      doc_id: 'media-1',
      author_key: 'alice',
      service: 'media_metadata',
      body: metadata,
      ref_value: '',
      tags: [],
      created_at: '2026-08-29T00:00:00',
      updated_at: '2026-08-29T00:00:00',
    })),
    listMedia: vi.fn().mockResolvedValue([]),
    getMediaReadUrl: vi.fn().mockImplementation(async (key: string) => ({
      read_url: `https://minio.example.com/signed/${key}?sig=abc`,
      expires_in: 3600,
    })),
    ...overrides,
  };
  vi.spyOn(v3, 'getV3Client').mockReturnValue(mock as any);
  return mock;
}

function pngFile(name = 'a.png') {
  return new File([TINY_PNG], name, { type: 'image/png' });
}

function waitForFetchAbort(_url: unknown, init: RequestInit): Promise<Response> {
  return new Promise((_, reject) => {
    init.signal!.addEventListener('abort', () => reject(init.signal!.reason), { once: true });
  });
}

describe('media data layer (v3) — the real functions', () => {
  let mock: ReturnType<typeof mockV3Client>;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mock = mockV3Client();
    fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('uploadMedia — the presigned flow', () => {
    it('requests a presigned form, uploads the file, confirms with the object_key', async () => {
      const record = await uploadMedia({ file: pngFile(), service: 'public_media' });

      expect(mock.requestMediaUploadUrl).toHaveBeenCalledWith({
        filename: 'a.png',
        mimeType: 'image/png',
        sizeBytes: TINY_PNG.length,
      });
      // The file was POSTed to the presigned URL
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('https://minio.example.com/bucket');
      expect(init.method).toBe('POST');
      expect(init.body).toBeInstanceOf(FormData);
      expect((init.body as FormData).get('key')).toBe('alice/a.png');
      expect((init.body as FormData).get('file')).toBeInstanceOf(File);
      // The confirm carries the object_key (never a URL) + the service
      expect(mock.confirmMediaUpload).toHaveBeenCalledWith(
        expect.objectContaining({
          object_key: 'alice/a.png',
          filename: 'a.png',
          mime_type: 'image/png',
          size_bytes: TINY_PNG.length,
          service: 'public_media',
        }),
      );
      // The returned record is mapped from the document envelope
      expect(record._id).toBe('media-1');
      expect(record.object_key).toBe('alice/a.png');
      expect(record.mime_type).toBe('image/png');
    });

    it('throws when the object storage upload fails', async () => {
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 400 }));
      await expect(uploadMedia({ file: pngFile() })).rejects.toThrow('Media upload failed: 400');
      // No confirm after a failed upload
      expect(mock.confirmMediaUpload).not.toHaveBeenCalled();
    });

    it('uploads the thumbnail first and stores its object_key', async () => {
      const thumbFile = pngFile('thumb.webp');
      const record = await uploadMedia({ file: pngFile(), thumbnailFile: thumbFile, service: 'media' });
      // Two uploads: thumbnail, then the main file
      expect(mock.requestMediaUploadUrl).toHaveBeenCalledTimes(2);
      expect(mock.requestMediaUploadUrl.mock.calls[0][0].filename).toBe('thumb.webp');
      expect(mock.requestMediaUploadUrl.mock.calls[1][0].filename).toBe('a.png');
      expect(mock.confirmMediaUpload).toHaveBeenCalledTimes(2);
      // The parent metadata carries the thumbnail's object_key
      const parentCall = mock.confirmMediaUpload.mock.calls[1][0] as Record<string, unknown>;
      expect(parentCall.thumbnail_object_key).toBe('alice/thumb.webp');
      expect(record.thumbnail_object_key).toBe('alice/thumb.webp');
    });

    it('does not send bytes if form issuance fails', async () => {
      mock.requestMediaUploadUrl.mockRejectedValueOnce(new Error('API unavailable'));
      await expect(uploadMedia({ file: pngFile() })).rejects.toThrow('API unavailable');
      expect(fetchMock).not.toHaveBeenCalled();
      expect(mock.confirmMediaUpload).not.toHaveBeenCalled();
    });

    it('does not send bytes from a form that arrives after the draft closes', async () => {
      const controller = new AbortController();
      mock.requestMediaUploadUrl.mockImplementationOnce(async () => {
        controller.abort();
        return { upload_url: 'https://minio.example.com/bucket', object_key: 'alice/a.png', fields: {} };
      });
      await expect(uploadMedia({ file: pngFile(), signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(mock.confirmMediaUpload).not.toHaveBeenCalled();
    });

    it('stops at a failed thumbnail and never requests the original form', async () => {
      fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      await expect(uploadMedia({ file: pngFile(), thumbnailFile: pngFile('poster.png') }))
        .rejects.toMatchObject({ kind: 'unreachable' });
      expect(mock.requestMediaUploadUrl).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(mock.confirmMediaUpload).not.toHaveBeenCalled();
    });

    it('aborts a stalled thumbnail without starting the original or confirming metadata', async () => {
      vi.useFakeTimers();
      fetchMock.mockImplementationOnce(waitForFetchAbort);
      const result = uploadMedia({ file: pngFile(), thumbnailFile: pngFile('poster.png'), onProgress: vi.fn() });
      const verdict = expect(result).rejects.toMatchObject({ kind: 'idle' });
      await vi.advanceTimersByTimeAsync(STORAGE_UPLOAD_IDLE_MS);
      await verdict;
      expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
      expect(mock.requestMediaUploadUrl).toHaveBeenCalledTimes(1);
      expect(mock.confirmMediaUpload).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('aborts the thumbnail transfer if the composer closes rather than waiting for its deadline', async () => {
      const controller = new AbortController();
      let started!: () => void;
      const startedTransfer = new Promise<void>(resolve => { started = resolve; });
      fetchMock.mockImplementationOnce((url, init) => {
        const transfer = waitForFetchAbort(url, init);
        started();
        return transfer;
      });
      const result = uploadMedia({ file: pngFile(), thumbnailFile: pngFile('poster.png'), signal: controller.signal });
      const verdict = expect(result).rejects.toMatchObject({ kind: 'aborted' });
      await startedTransfer;
      controller.abort();
      await verdict;
      expect(mock.requestMediaUploadUrl).toHaveBeenCalledTimes(1);
      expect(mock.confirmMediaUpload).not.toHaveBeenCalled();
    });

    it('does not replay bytes or queue a transcode if metadata confirmation fails', async () => {
      const file = new File(['video'], 'clip.mp4', { type: 'video/mp4' });
      mock.confirmMediaUpload.mockRejectedValueOnce(new Error('Confirmation unavailable'));
      await expect(uploadMedia({ file })).rejects.toThrow('Confirmation unavailable');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(mock.confirmMediaUpload).toHaveBeenCalledTimes(1);
    });

    it('recovers a committed confirmation after a lost reply without a second upload or confirm', async () => {
      mock.confirmMediaUpload.mockImplementationOnce(async body => {
        mock.listMedia.mockResolvedValueOnce([
          { doc_id: 'wrong', author_key: 'alice', body: { ...body, size_bytes: 0 } },
          { doc_id: 'recovered', author_key: 'alice', body },
        ]);
        throw new TypeError('connection lost after confirm');
      });
      await expect(uploadMedia({ file: pngFile() })).resolves.toMatchObject({ _id: 'recovered' });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(mock.confirmMediaUpload).toHaveBeenCalledTimes(1);
      expect(mock.listMedia).toHaveBeenCalledWith({ limit: 50 });
    });

    it('refuses confirmation recovery if the signed-in account changes mid-read', async () => {
      mock.confirmMediaUpload.mockImplementationOnce(async body => {
        mock.listMedia.mockImplementationOnce(async () => {
          mock.readToken.mockReturnValue({ provider: 'web10.app', username: 'bob' });
          return [{ doc_id: 'not-for-bob', author_key: 'alice', body }];
        });
        throw new TypeError('connection lost after confirm');
      });
      await expect(uploadMedia({ file: pngFile() })).rejects.toThrow('connection lost after confirm');
      expect(mock.confirmMediaUpload).toHaveBeenCalledTimes(1);
    });

    describe('onProgress — the XHR upload path', () => {
      // fetch() can't report upload progress, so uploadMedia switches to XHR
      // when onProgress is provided. This mock records the progress events.
      class MockXHR {
        upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = {
          onprogress: null,
        };
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        onabort: (() => void) | null = null;
        ontimeout: (() => void) | null = null;
        status = 200;
        url = '';
        sentBody: FormData | null = null;
        open(_method: string, url: string) {
          expect(this.upload.onprogress).toBeTypeOf('function');
          this.url = url;
        }
        abort = vi.fn(() => this.onabort?.());
        send(body: FormData) {
          this.sentBody = body;
          this.upload.onprogress?.({ lengthComputable: true, loaded: 25, total: 100 });
          this.upload.onprogress?.({ lengthComputable: true, loaded: 100, total: 100 });
          this.onload?.();
        }
      }
      let lastXhr: MockXHR;

      beforeEach(() => {
        vi.stubGlobal(
          'XMLHttpRequest',
          class extends MockXHR {
            constructor() {
              super();
              lastXhr = this;
            }
          },
        );
      });

      it('reports the upload fraction via onProgress (XHR, not fetch)', async () => {
        const onProgress = vi.fn();
        await uploadMedia({ file: pngFile(), onProgress });
        // The progress callback saw the fractions, ending at 1
        expect(onProgress).toHaveBeenCalledWith(0.25);
        expect(onProgress).toHaveBeenLastCalledWith(1);
        // The file went out over the XHR to the presigned URL
        expect(lastXhr.url).toBe('https://minio.example.com/bucket');
        expect(lastXhr.sentBody).toBeInstanceOf(FormData);
        expect((lastXhr.sentBody as FormData).get('file')).toBeInstanceOf(File);
        // fetch was NOT used for the upload (only the transcode queue, which
        // is skipped here — no token cookie)
        expect(fetchMock).not.toHaveBeenCalled();
      });

      it('throws when the XHR upload returns a non-2xx status', async () => {
        vi.stubGlobal(
          'XMLHttpRequest',
          class extends MockXHR {
            status = 413;
            constructor() {
              super();
              lastXhr = this;
            }
          },
        );
        await expect(uploadMedia({ file: pngFile(), onProgress: vi.fn() })).rejects.toMatchObject({
          kind: 'http', storageStatus: 413,
        });
        expect(mock.confirmMediaUpload).not.toHaveBeenCalled();
      });

      it('throws a network error when the XHR fails (the "Failed to fetch" class)', async () => {
        vi.stubGlobal(
          'XMLHttpRequest',
          class extends MockXHR {
            send(_body: FormData) {
              this.onerror?.();
            }
          },
        );
        await expect(uploadMedia({ file: pngFile(), onProgress: vi.fn() })).rejects.toMatchObject({ kind: 'unreachable' });
        expect(mock.confirmMediaUpload).not.toHaveBeenCalled();
        expect(fetchMock).not.toHaveBeenCalled(); // XHR may have sent the bytes; never silently fall back
      });

      function holdTransfer() {
        vi.useFakeTimers();
        vi.spyOn(MockXHR.prototype, 'send').mockImplementation(() => {});
        return uploadMedia({ file: pngFile(), onProgress: vi.fn() });
      }

      it.each([['onabort', 'aborted'], ['ontimeout', 'idle']] as const)('handles %s and cleans up', async (event, kind) => {
        const result = holdTransfer();
        const verdict = expect(result).rejects.toMatchObject({ kind });
        await vi.advanceTimersByTimeAsync(0);
        lastXhr[event]?.();
        await verdict;
        expect(vi.getTimerCount()).toBe(0);
        expect(mock.confirmMediaUpload).not.toHaveBeenCalled();
      });

      it('does not let duplicate byte counts hide an idle transfer', async () => {
        const result = holdTransfer();
        const verdict = expect(result).rejects.toMatchObject({ kind: 'idle' });
        await vi.advanceTimersByTimeAsync(0);
        const event = { lengthComputable: true, loaded: 5, total: 100 };
        lastXhr.upload.onprogress?.(event);
        await vi.advanceTimersByTimeAsync(STORAGE_UPLOAD_IDLE_MS - 1);
        lastXhr.upload.onprogress?.(event);
        await vi.advanceTimersByTimeAsync(1);
        await verdict;
        expect(lastXhr.abort).toHaveBeenCalledTimes(1);
        expect(mock.confirmMediaUpload).not.toHaveBeenCalled();
      });

      it('allows a long moving upload but bounds the wait after its final byte', async () => {
        const result = holdTransfer();
        const verdict = expect(result).rejects.toMatchObject({ kind: 'idle' });
        await vi.advanceTimersByTimeAsync(STORAGE_UPLOAD_IDLE_MS - 1);
        lastXhr.upload.onprogress?.({ lengthComputable: false, loaded: 5, total: 0 });
        await vi.advanceTimersByTimeAsync(STORAGE_UPLOAD_IDLE_MS - 1);
        lastXhr.upload.onprogress?.({ lengthComputable: true, loaded: 100, total: 100 });
        expect(lastXhr.abort).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(STORAGE_UPLOAD_IDLE_MS);
        await verdict;
        expect(lastXhr.abort).toHaveBeenCalledTimes(1);
        expect(mock.confirmMediaUpload).not.toHaveBeenCalled();
      });
    });
  });

  describe('uploadMedia — video (D44 transcode queue)', () => {
    function videoFile(name = 'clip.mp4') {
      return new File(['x'], name, { type: 'video/mp4' });
    }
    function setTokenCookie(token: string | null) {
      if (token === null) delete (window as unknown as { web10?: unknown }).web10;
      else (window as unknown as { web10?: unknown }).web10 = { readTokenCookie: () => token };
    }
    function transcodeCalls() {
      return fetchMock.mock.calls.filter(([url]) => String(url).includes('/v3/media/transcode'));
    }

    afterEach(() => {
      setTokenCookie(null);
    });

    it('writes the video minio leaf + queues the transcode with token + doc_id', async () => {
      setTokenCookie('tok-abc');
      await uploadMedia({ file: videoFile(), service: 'public_media' });
      // The confirm carries the video minio leaf (the transcode worker's input)
      expect(mock.confirmMediaUpload).toHaveBeenCalledWith(
        expect.objectContaining({
          object_key: 'alice/clip.mp4',
          video: { type: 'minio', value: 'alice/clip.mp4' },
        }),
      );
      // The transcode is queued (best-effort, after the confirm)
      expect(transcodeCalls()).toHaveLength(1);
      const [url, init] = transcodeCalls()[0];
      expect(String(url)).toBe(`${API_ORIGIN}/v3/media/transcode`);
      expect(JSON.parse(init!.body as string)).toEqual({ token: 'tok-abc', doc_id: 'media-1' });
    });

    it('images get no video leaf and no transcode queue', async () => {
      setTokenCookie('tok-abc');
      await uploadMedia({ file: pngFile() });
      const meta = mock.confirmMediaUpload.mock.calls[0][0] as Record<string, unknown>;
      expect(meta.video).toBeUndefined();
      expect(transcodeCalls()).toHaveLength(0);
    });

    it('a transcode queue failure never fails the upload', async () => {
      setTokenCookie('tok-abc');
      fetchMock.mockImplementation(async (url: unknown) => {
        if (String(url).includes('/v3/media/transcode')) return new Response(null, { status: 500 });
        return new Response(null, { status: 200 });
      });
      const record = await uploadMedia({ file: videoFile() });
      expect(record._id).toBe('media-1');
    });

    it('does not hold a confirmed upload indefinitely when transcode never answers', async () => {
      vi.useFakeTimers();
      setTokenCookie('tok-abc');
      fetchMock.mockImplementationOnce(async () => new Response(null, { status: 204 }))
        .mockImplementationOnce(waitForFetchAbort);
      const result = uploadMedia({ file: videoFile(), service: 'public_media' });
      await vi.advanceTimersByTimeAsync(15_000);
      await expect(result).resolves.toMatchObject({ _id: 'media-1' });
      expect(transcodeCalls()).toHaveLength(1);
      expect(transcodeCalls()[0][1].signal.aborted).toBe(true);
      expect(mock.confirmMediaUpload).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('skips the queue when there is no token cookie (still uploads)', async () => {
      setTokenCookie(null);
      const record = await uploadMedia({ file: videoFile() });
      expect(record._id).toBe('media-1');
      expect(transcodeCalls()).toHaveLength(0);
    });
  });

  describe('refreshMediaUrls — fresh presigned reads', () => {
    it('presigns the url from the object_key', async () => {
      const record = { _id: 'm1', url: '', object_key: 'alice/a.png', created_at: 'x' };
      const [refreshed] = await refreshMediaUrls([record]);
      expect(mock.getMediaReadUrl).toHaveBeenCalledWith('alice/a.png');
      expect(refreshed.url).toBe('https://minio.example.com/signed/alice/a.png?sig=abc');
    });

    it('presigns the thumbnail too', async () => {
      const record = {
        _id: 'm1',
        url: '',
        object_key: 'alice/a.png',
        thumbnail_object_key: 'alice/thumb.webp',
        created_at: 'x',
      };
      const [refreshed] = await refreshMediaUrls([record]);
      expect(refreshed.url).toBe('https://minio.example.com/signed/alice/a.png?sig=abc');
      expect(refreshed.thumbnail_url).toBe('https://minio.example.com/signed/alice/thumb.webp?sig=abc');
    });

    it('returns records without an object_key unchanged (legacy)', async () => {
      const record = { _id: 'm1', url: 'http://stored', created_at: 'x' };
      const [refreshed] = await refreshMediaUrls([record]);
      expect(mock.getMediaReadUrl).not.toHaveBeenCalled();
      expect(refreshed).toBe(record);
    });

    it('degrades to the original record when presigning fails', async () => {
      mock.getMediaReadUrl.mockRejectedValueOnce(new Error('nope'));
      const record = { _id: 'm1', url: '', object_key: 'alice/a.png', created_at: 'x' };
      const refreshed = await refreshMediaUrl(record);
      expect(refreshed).toBe(record);
    });
  });

  describe('resolveMediaRefs — dual-shape refs', () => {
    it('resolves string refs via listMedia(doc_ids) + presign', async () => {
      mock.listMedia.mockResolvedValueOnce([
        {
          doc_id: 'm1',
          author_key: 'alice',
          service: 'media_metadata',
          body: { object_key: 'alice/a.png', mime_type: 'image/png', filename: 'a.png' },
          ref_value: '',
          tags: [],
          created_at: '2026-08-29T00:00:00',
          updated_at: '2026-08-29T00:00:00',
        },
      ]);
      const records = await resolveMediaRefs(['m1']);
      // The exact-ref filter is sent (a bare latest-N list misses older refs)
      expect(mock.listMedia).toHaveBeenCalledWith({ limit: 1, doc_ids: ['m1'] });
      expect(mock.getMediaReadUrl).toHaveBeenCalledWith('alice/a.png');
      expect(records).toHaveLength(1);
      expect(records[0]._id).toBe('m1');
      expect(records[0].url).toBe('https://minio.example.com/signed/alice/a.png?sig=abc');
    });

    it('maps API-resolved object refs directly (the cross-user path)', async () => {
      const records = await resolveMediaRefs([
        {
          doc_id: 'm2',
          object_key: 'bob/b.png',
          mime_type: 'image/png',
          filename: 'b.png',
          size_bytes: 68,
          read_url: 'https://minio.example.com/signed/bob/b.png?sig=fresh',
        },
      ]);
      // No listMedia for resolved refs (listMedia is owner-scoped — the
      // resolved read_url IS the cross-user media path)
      expect(mock.listMedia).not.toHaveBeenCalled();
      expect(records).toHaveLength(1);
      expect(records[0]._id).toBe('m2');
      expect(records[0].url).toBe('https://minio.example.com/signed/bob/b.png?sig=fresh');
      expect(records[0].mime_type).toBe('image/png');
      expect(records[0].size_bytes).toBe(68);
    });

    it('handles mixed refs (resolved objects + string doc_ids)', async () => {
      mock.listMedia.mockResolvedValueOnce([
        {
          doc_id: 'm1',
          author_key: 'alice',
          service: 'media_metadata',
          body: { object_key: 'alice/a.png', mime_type: 'image/png' },
          ref_value: '',
          tags: [],
          created_at: '2026-08-29T00:00:00',
          updated_at: '2026-08-29T00:00:00',
        },
      ]);
      const records = await resolveMediaRefs([
        { doc_id: 'm2', object_key: 'bob/b.png', read_url: 'http://signed/b' },
        'm1',
      ]);
      expect(records).toHaveLength(2);
      expect(records.map((r) => r._id).sort()).toEqual(['m1', 'm2']);
    });

    it('returns [] for empty refs', async () => {
      await expect(resolveMediaRefs([])).resolves.toEqual([]);
      expect(mock.listMedia).not.toHaveBeenCalled();
    });
  });
});
