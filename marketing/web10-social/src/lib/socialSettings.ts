import { getNodeTheme, subscribeNodeTheme } from '../../../shared/appearance/nodeTheme';

// What a node's operator can change about this app without a rebuild. The node
// stores it under `app_settings['web10-social']` and does not interpret it, so
// every field is checked here and a bad one falls back to its default.

export const APP_ID = 'web10-social';
export const SURFACES = ['posts', 'video', 'shorts', 'shiurim', 'music', 'podcasts'] as const;
export const KINDS = ['shiur', 'music', 'general'] as const;
export type Surface = (typeof SURFACES)[number];
export type ContentKind = (typeof KINDS)[number];

export interface SocialSettings {
  /** Shown in this order. Posts is home and is always present. */
  surfaces: Surface[];
  /** Kinds an author picks from. Empty = no picker; audio is simply music. */
  kinds: ContentKind[];
  limits: { videoMb: number; audioMb: number; videoMinutes: number };
}

/** The API's own upload ceiling is 500 MB, so a larger value could not work. */
export const LIMIT_BOUNDS = { videoMb: 500, audioMb: 500, videoMinutes: 360 } as const;

const LIMITS = { videoMb: 500, audioMb: 500, videoMinutes: 240 };
const CACHE = 'web10-social:node-settings';

function defaults(): SocialSettings {
  // The build flag remains the starting point for a node with nothing saved.
  return import.meta.env.VITE_CONTENT_PROFILE === 'torah'
    ? { surfaces: ['posts', 'video', 'shorts', 'shiurim', 'music'], kinds: [...KINDS], limits: { ...LIMITS } }
    : { surfaces: ['posts', 'video', 'shorts', 'music', 'podcasts'], kinds: [], limits: { ...LIMITS } };
}

function pick<T extends string>(raw: unknown, allowed: readonly T[]): T[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return [...new Set(raw)].filter((value): value is T => (allowed as readonly unknown[]).includes(value));
}

export function parseSocialSettings(raw: unknown): SocialSettings {
  const base = defaults();
  if (!raw || typeof raw !== 'object') return base;
  const value = raw as Record<string, unknown>;
  const surfaces = pick(value.surfaces, SURFACES);
  const limits = (value.limits && typeof value.limits === 'object' ? value.limits : {}) as Record<string, unknown>;
  const limit = (key: keyof typeof LIMIT_BOUNDS) => {
    const n = limits[key];
    return typeof n === 'number' && Number.isFinite(n) && n >= 1 && n <= LIMIT_BOUNDS[key] ? n : base.limits[key];
  };
  return {
    surfaces: surfaces ? (surfaces.includes('posts') ? surfaces : ['posts', ...surfaces]) : base.surfaces,
    kinds: pick(value.kinds, KINDS) ?? base.kinds,
    limits: { videoMb: limit('videoMb'), audioMb: limit('audioMb'), videoMinutes: limit('videoMinutes') },
  };
}

/** Last known settings paint first, so the menu does not rearrange on load. */
export function getSocialSettings(): SocialSettings {
  const theme = getNodeTheme();
  if (theme.loaded) return parseSocialSettings(theme.appSettings?.[APP_ID]);
  try { return parseSocialSettings(JSON.parse(localStorage.getItem(CACHE) || 'null')); }
  catch { return defaults(); }
}

/** Is this surface switched off here, so its address should lead home? */
export function isSurfaceHidden(surface: Surface): boolean {
  if (getSocialSettings().surfaces.includes(surface)) return false;
  // Shiurim was reachable by address before surfaces were a setting; only an
  // operator's saved choice closes it.
  return surface !== 'shiurim' || !!getNodeTheme().appSettings?.[APP_ID];
}

export function installSocialSettingsCache(): void {
  subscribeNodeTheme((theme) => {
    if (!theme.loaded) return;
    try { localStorage.setItem(CACHE, JSON.stringify(theme.appSettings?.[APP_ID] ?? null)); }
    catch { console.warn('[social-settings] cache unavailable; settings load from the node each time'); }
  });
}
