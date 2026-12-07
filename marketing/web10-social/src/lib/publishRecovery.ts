import type { PostRecord } from '@/data/types';

export function ensureDraftActive(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('The draft was closed.', 'AbortError');
}

export function makePublishMarker(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/** An attempted write is not safe to replay just because its reply was lost. */
export class UncertainPostPublish extends Error {
  constructor(readonly check: () => Promise<PostRecord | undefined>) {
    super('We couldn’t confirm whether your post was published. Check post status before trying again.');
    this.name = 'UncertainPostPublish';
  }
}

export function postWriteWasRejected(error: unknown): boolean {
  const status = error && typeof error === 'object' && 'status' in error ? error.status : undefined;
  return typeof status === 'number' && [400, 401, 403, 404, 405, 413, 415, 422].includes(status);
}
