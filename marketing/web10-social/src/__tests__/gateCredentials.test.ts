import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureHlsGateOrigins, createHlsInstance, isHlsGateOrigin } from '@web10/discover';

describe('HLS gate credentials (opt-in)', () => {
  afterEach(() => {
    configureHlsGateOrigins([]);
  });

  it('calls new Hls() with no arguments when gate origins are empty (default)', () => {
    const HlsSpy = vi.fn();
    createHlsInstance(HlsSpy as unknown as new (config?: Record<string, unknown>) => unknown);
    expect(HlsSpy).toHaveBeenCalledTimes(1);
    expect(HlsSpy).toHaveBeenCalledWith();
    expect(isHlsGateOrigin('https://api.torah.web10.app/v3/media/hls/manifest')).toBe(false);
  });

  it('sets xhr.withCredentials only for exact configured origins', () => {
    configureHlsGateOrigins([
      'https://api.torah.web10.app',
      'https://minio.torah.web10.app',
    ]);

    let capturedConfig: { xhrSetup?: (xhr: XMLHttpRequest, url: string) => void } | undefined;
    const HlsSpy = vi.fn(function (config?: Record<string, unknown>) {
      capturedConfig = config as typeof capturedConfig;
    });
    createHlsInstance(HlsSpy as unknown as new (config?: Record<string, unknown>) => unknown);

    expect(capturedConfig?.xhrSetup).toBeTypeOf('function');

    const allowApi = { withCredentials: false } as XMLHttpRequest;
    capturedConfig!.xhrSetup!(allowApi, 'https://api.torah.web10.app/v3/media/hls/segment?doc_id=1');
    expect(allowApi.withCredentials).toBe(true);

    const allowMinio = { withCredentials: false } as XMLHttpRequest;
    capturedConfig!.xhrSetup!(allowMinio, 'https://minio.torah.web10.app/web10-media/user/seg.ts');
    expect(allowMinio.withCredentials).toBe(true);

    const denyForeign = { withCredentials: false } as XMLHttpRequest;
    capturedConfig!.xhrSetup!(denyForeign, 'https://evil.example/seg.ts');
    expect(denyForeign.withCredentials).toBe(false);

    const denySpoofSuffix = { withCredentials: false } as XMLHttpRequest;
    capturedConfig!.xhrSetup!(denySpoofSuffix, 'https://api.torah.web10.app.evil.example/seg.ts');
    expect(denySpoofSuffix.withCredentials).toBe(false);
  });
});

describe('origins gateFetchInit (opt-in)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('leaves fetch init untouched when VITE_GATE_CREDENTIALS is off', async () => {
    vi.stubEnv('VITE_API_ORIGIN', 'https://api.torah.web10.app');
    vi.stubEnv('VITE_GATE_CREDENTIALS', '');
    vi.resetModules();
    const { gateFetchInit, gateCredentialsOption, isGateOrigin } = await import('../lib/origins');

    expect(gateCredentialsOption()).toBeUndefined();
    expect(isGateOrigin('https://api.torah.web10.app/v3/query')).toBe(false);
    const init: RequestInit = { method: 'POST' };
    expect(gateFetchInit('https://api.torah.web10.app/v3/query', init)).toBe(init);
  });

  it('adds credentials: include only for exact configured origins when enabled', async () => {
    vi.stubEnv('VITE_API_ORIGIN', 'https://api.torah.web10.app');
    vi.stubEnv('VITE_AUTH_ORIGIN', 'https://auth.torah.web10.app');
    vi.stubEnv('VITE_GATE_MEDIA_ORIGIN', 'https://minio.torah.web10.app');
    vi.stubEnv('VITE_GATE_CREDENTIALS', 'true');
    vi.resetModules();
    const { gateFetchInit, gateCredentialsOption, isGateOrigin } = await import('../lib/origins');

    expect(gateCredentialsOption()).toBe('include');
    expect(isGateOrigin('https://api.torah.web10.app/v3/query')).toBe(true);
    expect(isGateOrigin('https://minio.torah.web10.app/web10-media/file')).toBe(true);
    expect(isGateOrigin('https://auth.torah.web10.app/')).toBe(true);
    expect(isGateOrigin('https://api.web10.app/v3/query')).toBe(false);
    expect(isGateOrigin('https://api.torah.web10.app.evil.example/v3/query')).toBe(false);

    expect(gateFetchInit('https://api.torah.web10.app/v3/query', { method: 'POST' })).toEqual({
      method: 'POST',
      credentials: 'include',
    });
    expect(gateFetchInit('https://other-node.example/v3/query', { method: 'POST' })).toEqual({
      method: 'POST',
    });
  });
});
