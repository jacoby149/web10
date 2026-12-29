// Shared runtime node-branding loader (DEMO1 / GET /theme + GET /theme.css).
// Keeps styling zero-flash via a single <link rel="stylesheet" href=".../theme.css">
// while fetching structured brand metadata (name, logos, favicon, tagline,
// announcement banner, and nav display labels) from /theme.
// Zero dependencies, zero arbitrary CSS; degrades cleanly to web10 defaults.

export interface NodeTheme {
  brandName: string;
  logoLight: string;
  logoDark: string;
  favicon: string;
  tagline: string;
  banner: string;
  bannerLink: string;
  bannerCta: string;
  navLabels: Record<string, string>;
  /** Operator settings keyed by app id. Untrusted: each app validates its own. */
  appSettings: Record<string, unknown>;
  loaded: boolean;
}

const DEFAULT_THEME: NodeTheme = {
  brandName: 'web10',
  logoLight: '',
  logoDark: '',
  favicon: '',
  tagline: '',
  banner: '',
  bannerLink: '',
  bannerCta: '',
  navLabels: {},
  appSettings: {},
  loaded: false,
};

const ALLOWED_NAV_KEYS = new Set(['people', 'posts', 'video', 'shorts', 'music', 'shiurim', 'podcasts']);

let currentTheme: NodeTheme = DEFAULT_THEME;
let currentRequestSeq = 0;
const listeners = new Set<(theme: NodeTheme) => void>();

function notify(): void {
  for (const listener of listeners) listener(currentTheme);
}

function safeUrl(raw: unknown): string {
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

function safeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim();
  if (!cleaned || cleaned.length > maxLen) return '';
  return cleaned;
}

function safeNavLabels(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!ALLOWED_NAV_KEYS.has(key)) continue;
    const cleaned = safeText(value, 24);
    if (cleaned) out[key] = cleaned;
  }
  return out;
}

function normalizeOrigin(apiOrigin: string): string {
  return apiOrigin.replace(/\/+$/, '');
}

function applyFavicon(faviconUrl: string): void {
  if (typeof document === 'undefined' || !faviconUrl) return;
  let icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!icon) {
    icon = document.createElement('link');
    icon.rel = 'icon';
    document.head.appendChild(icon);
  }
  icon.setAttribute('href', faviconUrl);
  if (faviconUrl.toLowerCase().endsWith('.svg')) {
    icon.setAttribute('type', 'image/svg+xml');
  } else {
    icon.removeAttribute('type');
  }
  const appleIcon = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
  if (appleIcon) appleIcon.setAttribute('href', faviconUrl);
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
    const data = (await res.json()) as Record<string, unknown>;
    if (seq !== currentRequestSeq) return currentTheme;
    const rawName = safeText(data?.brand_name, 80);
    currentTheme = {
      brandName: rawName || 'web10',
      logoLight: safeUrl(data?.logo_light),
      logoDark: safeUrl(data?.logo_dark),
      favicon: safeUrl(data?.favicon),
      tagline: safeText(data?.tagline, 160),
      banner: safeText(data?.banner, 240),
      bannerLink: safeUrl(data?.banner_link),
      bannerCta: safeText(data?.banner_cta, 40),
      navLabels: safeNavLabels(data?.nav_labels),
      appSettings: data?.app_settings && typeof data.app_settings === 'object' ? data.app_settings as Record<string, unknown> : {},
      loaded: true,
    };
    if (typeof document !== 'undefined') {
      if (currentTheme.brandName !== 'web10') document.title = currentTheme.brandName;
      if (currentTheme.favicon) applyFavicon(currentTheme.favicon);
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
