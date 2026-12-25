// Shared runtime node-branding loader (DEMO1 / GET /theme + GET /theme.css).
// Keeps styling zero-flash via a single <link rel="stylesheet" href=".../theme.css">
// while fetching structured brand metadata (name + light/dark logos) from /theme.
// Zero dependencies, zero arbitrary CSS; degrades cleanly to web10 defaults.

export interface NodeTheme {
  brandName: string;
  logoLight: string;
  logoDark: string;
  loaded: boolean;
}

const DEFAULT_THEME: NodeTheme = {
  brandName: 'web10',
  logoLight: '',
  logoDark: '',
  loaded: false,
};

let currentTheme: NodeTheme = DEFAULT_THEME;
let currentRequestSeq = 0;
const listeners = new Set<(theme: NodeTheme) => void>();

function notify(): void {
  for (const listener of listeners) listener(currentTheme);
}

function safeLogoUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim();
  if (!cleaned) return '';
  if (cleaned.startsWith('/') && !cleaned.startsWith('//')) return cleaned;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return cleaned;
  } catch {
    return '';
  }
  return '';
}

function normalizeOrigin(apiOrigin: string): string {
  return apiOrigin.replace(/\/+$/, '');
}

/** Attach or refresh `<link rel="stylesheet" href="${apiOrigin}/theme.css">` in `<head>`. */
export function attachNodeThemeStylesheet(apiOrigin: string, cacheBust?: string | number): void {
  if (typeof document === 'undefined' || !apiOrigin) return;
  const origin = normalizeOrigin(apiOrigin);
  const href = cacheBust != null ? `${origin}/theme.css?v=${encodeURIComponent(String(cacheBust))}` : `${origin}/theme.css`;
  let link = document.querySelector<HTMLLinkElement>('link[data-w10-node-theme="true"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'stylesheet';
    link.dataset.w10NodeTheme = 'true';
    document.head.appendChild(link);
  }
  if (link.getAttribute('href') !== href) {
    link.setAttribute('href', href);
  }
}

/** Fetch structured brand metadata from `GET ${apiOrigin}/theme`. Fail-soft to web10 defaults. */
export async function loadNodeTheme(apiOrigin: string, init?: RequestInit): Promise<NodeTheme> {
  if (!apiOrigin || typeof fetch !== 'function') return currentTheme;
  const seq = ++currentRequestSeq;
  const origin = normalizeOrigin(apiOrigin);
  try {
    const res = await fetch(`${origin}/theme`, init);
    if (!res.ok) return currentTheme;
    const data = (await res.json()) as {
      brand_name?: unknown;
      logo_light?: unknown;
      logo_dark?: unknown;
    };
    if (seq !== currentRequestSeq) return currentTheme;
    const rawName = typeof data?.brand_name === 'string' ? data.brand_name.trim().slice(0, 80) : '';
    currentTheme = {
      brandName: rawName || 'web10',
      logoLight: safeLogoUrl(data?.logo_light),
      logoDark: safeLogoUrl(data?.logo_dark),
      loaded: true,
    };
    if (typeof document !== 'undefined' && currentTheme.brandName !== 'web10') {
      document.title = currentTheme.brandName;
    }
    notify();
  } catch {
    // Offline or unconfigured node: keep current/default web10 branding.
  }
  return currentTheme;
}

export function getNodeTheme(): NodeTheme {
  return currentTheme;
}

export function resetNodeThemeForTests(): void {
  currentRequestSeq++;
  currentTheme = DEFAULT_THEME;
  listeners.clear();
}

export function subscribeNodeTheme(listener: (theme: NodeTheme) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
