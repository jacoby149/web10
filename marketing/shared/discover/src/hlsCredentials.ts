// Opt-in same-site cookie gate support for hls.js XHR requests.
// Default state is empty (off): standard deployments call `new Hls()` with no
// arguments and never send ambient credentials. When an isolated deployment
// enables gate mode, it registers its exact allowed origins (e.g.
// `https://api.torah.web10.app` and `https://minio.torah.web10.app`), so
// redirects to foreign hosts never receive the gate cookie.

let allowedGateOrigins: ReadonlySet<string> = new Set();

function normalizeOrigin(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function configureHlsGateOrigins(origins: readonly string[]): void {
  const next = new Set<string>();
  for (const raw of origins) {
    const normalized = normalizeOrigin(raw);
    if (normalized) next.add(normalized);
  }
  allowedGateOrigins = next;
}

export function isHlsGateOrigin(url: string): boolean {
  if (allowedGateOrigins.size === 0) return false;
  try {
    const base = typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : undefined;
    const parsed = base ? new URL(url, base) : new URL(url);
    return allowedGateOrigins.has(parsed.origin);
  } catch {
    return false;
  }
}

export function createHlsInstance<T>(HlsCtor: new (config?: Record<string, unknown>) => T): T {
  if (allowedGateOrigins.size === 0) return new HlsCtor();
  return new HlsCtor({
    xhrSetup: (xhr: XMLHttpRequest, url: string) => {
      if (isHlsGateOrigin(url)) xhr.withCredentials = true;
    },
  });
}
