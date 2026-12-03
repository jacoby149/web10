// Leave slow but moving uploads alone. This also bounds the wait for a
// response after the last byte (or for a preflight that never answers).
export const STORAGE_UPLOAD_IDLE_MS = 120_000;

export async function withAbortDeadline<T>(milliseconds: number, request: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), milliseconds);
  try {
    return await request(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

type Failure = 'unreachable' | 'aborted' | 'idle' | 'http';

function storageUploadMessage(kind: Failure, status?: number): string {
  if (kind === 'idle') return 'The upload stopped responding. Your draft is still open; try posting again.';
  if (kind === 'aborted') return 'The upload was interrupted. Try posting again.';
  if (kind === 'unreachable') return 'Couldn’t get a response from media storage. Check your connection and try posting again.';
  if (status === 413) return 'Media storage rejected this file as too large. Try a smaller copy.';
  if (status === 401 || status === 403) return 'Media storage rejected the upload. Try posting again to get a fresh upload link.';
  if (status === 429 || (status !== undefined && status >= 500)) return 'Media storage couldn’t accept the upload right now. Try again shortly.';
  return `Media upload failed: ${status}`;
}

export class StorageUploadError extends Error {
  readonly kind: Failure;
  // This is NOT the SDK's `status` (node app permission).
  readonly storageStatus?: number;

  constructor(kind: Failure, storageStatus?: number) {
    super(storageUploadMessage(kind, storageStatus));
    this.name = 'StorageUploadError';
    this.kind = kind;
    this.storageStatus = storageStatus;
  }
}

function postWithProgress(url: string, body: FormData, onProgress: (fraction: number) => void): Promise<number> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let timer: ReturnType<typeof setTimeout>;
    let loaded = 0;

    function cleanup() {
      clearTimeout(timer);
      xhr.upload.onprogress = xhr.onload = xhr.onerror = xhr.onabort = xhr.ontimeout = null;
    }

    function fail(kind: Failure) {
      cleanup();
      reject(new StorageUploadError(kind));
    }

    function armIdleTimer() {
      clearTimeout(timer);
      timer = setTimeout(() => {
        fail('idle');
        xhr.abort(); // handlers are detached; abort cannot overwrite the idle result
      }, STORAGE_UPLOAD_IDLE_MS);
    }

    // Register before open for browsers that require it. Upload listeners make
    // cross-origin requests preflight; do not replay a failed POST via fetch.
    xhr.upload.onprogress = event => {
      if (event.loaded <= loaded) return;
      loaded = event.loaded;
      armIdleTimer();
      if (event.lengthComputable && event.total > 0) onProgress(Math.min(1, loaded / event.total));
    };
    xhr.onload = () => {
      cleanup();
      resolve(xhr.status);
    };
    xhr.onerror = () => fail('unreachable');
    xhr.onabort = () => fail('aborted');
    xhr.ontimeout = () => fail('idle');
    try {
      xhr.open('POST', url);
      armIdleTimer();
      xhr.send(body);
    } catch {
      fail('unreachable');
    }
  });
}

export async function postStorageForm(
  url: string, body: FormData, onProgress?: (fraction: number) => void, thumbnail = false,
): Promise<number> {
  let status: number;
  if (onProgress) {
    status = await postWithProgress(url, body, onProgress);
  } else {
    const post = async (deadline?: AbortSignal) => {
      try {
        return (await fetch(url, { method: 'POST', body, ...(deadline && { signal: deadline }) })).status;
      } catch (error) {
        if (deadline?.aborted) throw new StorageUploadError('idle');
        throw new StorageUploadError(error instanceof Error && error.name === 'AbortError' ? 'aborted' : 'unreachable');
      }
    };
    status = thumbnail ? await withAbortDeadline(STORAGE_UPLOAD_IDLE_MS, post) : await post();
  }
  if (status === 0) throw new StorageUploadError('unreachable');
  if (status < 200 || status >= 300) throw new StorageUploadError('http', status);
  return status;
}
