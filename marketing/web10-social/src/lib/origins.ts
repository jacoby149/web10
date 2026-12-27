// Backend origins, baked in at build time by vite. Deployed builds get
// these from the Dockerfile ARGs that ubuntu-deployment/
// docker-compose.ecosystem.yml passes per environment (see
// AGENT-OPS.md §4.1); the production origins are the fallback so a
// bare `vite build` still targets prod. The `?local=true` dev-mode
// switch in the adapters overrides all of this with *.localhost.
const env = import.meta.env;

export const AUTH_ORIGIN: string = env?.VITE_AUTH_ORIGIN || 'https://auth.web10.app';

export const API_ORIGIN: string = env?.VITE_API_ORIGIN || 'https://api.web10.app';
// web10 addresses are written provider-host/username
export const API_HOST: string = API_ORIGIN.replace(/^https?:\/\//, '');

// The RTC signaling host tracks the API host so it follows the environment
// (api.localhost → rtc.localhost, api.web10.app → rtc.web10.app) — the e2e /
// local stacks set VITE_API_ORIGIN but not VITE_RTC_ORIGIN, so a hardcoded
// prod RTC host would point the P2P peer at the wrong server. An explicit
// VITE_RTC_ORIGIN still wins (host AND protocol from it).
let rtcHost: string;
let rtcProtocol: 'https' | 'http';
if (env?.VITE_RTC_ORIGIN) {
  rtcHost = env.VITE_RTC_ORIGIN.replace(/^https?:\/\//, '');
  rtcProtocol = env.VITE_RTC_ORIGIN.startsWith('https') ? 'https' : 'http';
} else {
  rtcHost = API_HOST.replace(/^api\./, 'rtc.');
  rtcProtocol = API_ORIGIN.startsWith('https') ? 'https' : 'http';
}
// The RTC endpoint as a bare host (the SDK's rtc subpath takes a host, not a URL)
export const RTC_HOST: string = rtcHost;
export const RTC_ORIGIN: string = `${rtcProtocol}://${rtcHost}`;

// Opt-in same-site cookie gate mode (DEMO2). Default OFF — standard web10
// deployments never send ambient cookies cross-origin. When enabled, credentials
// are attached ONLY to the explicit home origins below, never foreign nodes.
export const GATE_CREDENTIALS: boolean =
  env?.VITE_GATE_CREDENTIALS === 'true' || env?.VITE_GATE_CREDENTIALS === '1';

function safeHttpUrl(raw: string | undefined): string {
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || parsed.username || parsed.password) return '';
    return parsed.href;
  } catch {
    return '';
  }
}

// Opt-in web10 Drive URL (e.g. https://drive.web10.app/drive/ once deployed,
// or http://drive.localhost:4174/drive/ locally). Empty by default so Social
// never links to Drive before it and the 6.56.1 revocation fix are live.
export const DRIVE_URL: string = safeHttpUrl(env?.VITE_DRIVE_URL);

export const GATE_MEDIA_ORIGIN: string = env?.VITE_GATE_MEDIA_ORIGIN || '';

function normalizeOrigin(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export const GATE_ALLOWED_ORIGINS: readonly string[] = GATE_CREDENTIALS
  ? Array.from(
      new Set(
        [API_ORIGIN, AUTH_ORIGIN, GATE_MEDIA_ORIGIN]
          .map(normalizeOrigin)
          .filter((v): v is string => v !== null),
      ),
    )
  : [];

export function isGateOrigin(url: string): boolean {
  if (!GATE_CREDENTIALS || GATE_ALLOWED_ORIGINS.length === 0) return false;
  try {
    const base = typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : undefined;
    const parsed = base ? new URL(url, base) : new URL(url);
    return GATE_ALLOWED_ORIGINS.includes(parsed.origin);
  } catch {
    return false;
  }
}

export function gateFetchInit(url: string, init?: RequestInit): RequestInit | undefined {
  if (!isGateOrigin(url)) return init;
  return { ...init, credentials: 'include' };
}

export function gateCredentialsOption(): RequestCredentials | undefined {
  return GATE_CREDENTIALS ? 'include' : undefined;
}
