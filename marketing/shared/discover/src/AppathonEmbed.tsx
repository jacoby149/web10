import { useState } from 'react';
import { ExternalLink, Gamepad2, Palette, Play, Compass, X } from 'lucide-react';
import { ReliableImage } from './ReliableImage';

export interface AppathonCatalogItem {
  title: string;
  description: string;
  kind: 'games' | 'art' | 'hubs';
  embeddable?: boolean;
  embedLabel?: string;
}

const CATALOG: Record<string, AppathonCatalogItem> = {
  // 17 games
  'games/web10-worlds': { title: 'Web10 Worlds', description: 'An endless world of biomes, a bag of blocks and eight wands.', kind: 'games', embeddable: true, embedLabel: 'Explore live' },
  'games/web10-paintball': { title: 'web10 paintball', description: 'Chill paintball for floating shapes. Eight maps, live standings, bots, and friends.', kind: 'games', embeddable: false },
  'games/diggity-run': { title: 'Diggity Run', description: 'Stream human-narrated audiobooks while hopping across a skyline.', kind: 'games', embeddable: true, embedLabel: 'Play here' },
  'games/web10-quest': { title: 'Web10 Quest', description: 'Real-time 2D pixel adventure with endless 8-dungeon worlds and A/B weapon combos.', kind: 'games', embeddable: true, embedLabel: 'Play here' },
  'games/math-run': { title: 'Math Run', description: 'Run across tiled multiplication rectangles to build instant math intuition.', kind: 'games', embeddable: true, embedLabel: 'Play here' },
  'games/tetris': { title: 'Tetris', description: 'Tetris on a pocket-sized green screen.', kind: 'games', embeddable: true, embedLabel: 'Play here' },
  'games/minesweeper': { title: 'Minesweeper', description: 'Minesweeper, the way you remember it.', kind: 'games', embeddable: true, embedLabel: 'Play here' },
  'games/sky-flap': { title: 'Sky Flap', description: 'One-tap arcade flight through painted sky pillars with instant retries.', kind: 'games', embeddable: true, embedLabel: 'Play here' },
  'games/2048': { title: '2048', description: 'Slide and merge warm ceramic tiles to reach 2048 and beyond in 4×4 or 5×5 modes.', kind: 'games', embeddable: true, embedLabel: 'Play here' },
  'games/stack': { title: 'Stack', description: 'One-tap isometric tower builder with crisp slicing and shifting skies.', kind: 'games', embeddable: true, embedLabel: 'Play here' },
  'games/web10-blocks': { title: 'Web10 Blocks', description: 'Drag jewel blocks onto an 8×8 board, sweep rows and columns, and stack combos.', kind: 'games', embeddable: true, embedLabel: 'Play here' },
  'games/logic-grid': { title: 'Logic Grid', description: 'Classic deduction logic grid puzzles in Small, Medium, and Large.', kind: 'games', embeddable: true, embedLabel: 'Play here' },
  'games/solitaire': { title: 'Solitaire', description: 'Klondike on green felt.', kind: 'games', embeddable: true, embedLabel: 'Play here' },
  'games/spider': { title: 'Spider', description: 'Spider Solitaire. Eight runs to clear.', kind: 'games', embeddable: true, embedLabel: 'Play here' },
  'games/brick-breaker': { title: 'Brick Breaker', description: 'Three walls of metal. One ball.', kind: 'games', embeddable: true, embedLabel: 'Play here' },
  'games/bubble-shooter': { title: 'Bubble Shooter', description: 'Aim, pop, drop the lot before the wall closes in.', kind: 'games', embeddable: true, embedLabel: 'Play here' },
  'games/snake': { title: 'Snake', description: 'Classic pixel-art Snake on a seamless field, with an optional Bonus mode.', kind: 'games', embeddable: true, embedLabel: 'Play here' },
  // 4 art tools
  'art/voxel-painter': { title: 'Voxel Painter', description: 'Build small worlds out of blocks.', kind: 'art', embeddable: true, embedLabel: 'Open here' },
  'art/painter-studio': { title: 'Painter', description: 'A sheet of paper and a tray of paint.', kind: 'art', embeddable: true, embedLabel: 'Open here' },
  'art/art-toys': { title: 'Art Toys', description: 'Three generative toys to poke at.', kind: 'art', embeddable: true, embedLabel: 'Open here' },
  'art/fractal-maker': { title: 'Fractal Maker', description: 'Draw recursive polyline fractals, zoom in forever, and share wallpapers.', kind: 'art', embeddable: true, embedLabel: 'Open here' },
  // 5 hubs
  'hubs/chesshub': { title: 'ChessHub', description: 'One home for your chess identities and games across services.', kind: 'hubs', embeddable: false },
  'hubs/musichub': { title: 'MusicHub', description: 'Connect separate music identities and collections to your web10 profile.', kind: 'hubs', embeddable: false },
  'hubs/streamhub': { title: 'StreamHub', description: 'A private watchlist across streaming services shared only on your terms.', kind: 'hubs', embeddable: false },
  'hubs/gameshub': { title: 'GamesHub', description: 'A curated profile hub for the games and streamers you follow.', kind: 'hubs', embeddable: false },
  'hubs/torahhub': { title: 'TorahHub', description: 'Collect Sefaria sources, Torah Anytime lectures, and study ideas.', kind: 'hubs', embeddable: false },
};

const CURATED_BOOKS: Record<string, string> = {
  alice_in_wonderland_librivox: "Alice's Adventures in Wonderland",
  art_of_war_librivox: 'The Art of War',
  pride_and_prejudice_librivox: 'Pride and Prejudice',
  adventures_holmes: 'The Adventures of Sherlock Holmes',
  timemachine_sjm_librivox: 'The Time Machine',
  frankenstein_shelley: 'Frankenstein',
  odyssey_butler_librivox: 'The Odyssey',
  meditations_0708_librivox: 'Meditations',
  treasure_island_ap_librivox: 'Treasure Island',
  greatgatsby_2101_librivox: 'The Great Gatsby',
  dracula_librivox: 'Dracula',
  moby_dick_librivox: 'Moby-Dick',
};

const SAFE_JOIN = /^([a-z0-9][a-z0-9-]{0,29})~([a-z0-9-]{8,64})$/;
const SAFE_DOC = /^[A-Za-z0-9_-]{8,64}$/;
const SAFE_SEED = /^[A-Za-z0-9_-]{1,32}$/;
const SAFE_WORLD = /^[A-Za-z0-9 .,'_-]{1,40}$/;
const SAFE_BOOK = /^[A-Za-z0-9_-]{1,80}$/;
const SAFE_PARAM = /^[A-Za-z0-9_-]{1,24}$/;

export interface AppathonLink {
  key: string;
  kind: 'games' | 'art' | 'hubs';
  slug: string;
  title: string;
  description: string;
  badge: string;
  meta: string | null;
  open: string;
  embed: string | null;
  embedLabel: string;
  previewImage: string;
}

/**
 * Parses a trusted web10 games/art/hubs URL into a rich card/embed descriptor.
 * Only Appathon's own origins qualify: look-alike hosts stay plain links.
 */
export function parseAppathonLink(
  href: string,
  page = typeof window === 'undefined' ? '' : window.location.hostname,
): AppathonLink | null {
  let url: URL;
  try { url = new URL(href); } catch { return null; }
  if (url.username || url.password) return null;

  const local = page === 'localhost' || page.endsWith('.localhost') || page === '127.0.0.1';
  const trusted = url.protocol === 'https:'
    ? !url.port && ['games.web10.app', 'games.dev.web10.app'].includes(url.hostname)
    : local && url.protocol === 'http:' && ['games.localhost', 'localhost', '127.0.0.1'].includes(url.hostname);
  if (!trusted) return null;

  const path = url.pathname.replace(/\/+$/, '');
  const match = /^\/(games|art|hubs)\/([a-z0-9-]+)$/.exec(path);
  if (!match) return null;

  const kind = match[1] as 'games' | 'art' | 'hubs';
  const slug = match[2]!;
  const key = `${kind}/${slug}`;
  const item = CATALOG[key];
  if (!item) return null;

  const safeParams = new URLSearchParams();
  let badge = kind === 'art' ? 'web10 art' : kind === 'hubs' ? 'web10 hub' : 'web10 game';
  let meta: string | null = null;
  let title = item.title;

  const join = url.searchParams.get('join');
  if (slug === 'web10-worlds' && join && SAFE_JOIN.test(join)) {
    safeParams.set('join', join);
    const owner = join.split('~')[0]!;
    badge = 'Shared World';
    meta = `@${owner}`;
  }
  const worldName = url.searchParams.get('world')?.trim();
  if (slug === 'web10-worlds' && worldName && SAFE_WORLD.test(worldName)) {
    safeParams.set('world', worldName);
    title = `${worldName} · Web10 Worlds`;
    if (!meta) badge = 'World Seed';
  }
  const seed = url.searchParams.get('seed');
  if (seed && SAFE_SEED.test(seed)) {
    safeParams.set('seed', seed);
    if (slug === 'logic-grid') {
      badge = 'Shared Puzzle';
      meta = `Seed ${seed}`;
    } else if (!meta) {
      meta = `Seed ${seed}`;
    }
  }
  const visit = url.searchParams.get('visit');
  if (slug === 'web10-quest' && visit && SAFE_DOC.test(visit)) {
    safeParams.set('visit', visit);
    badge = 'Shared Quest';
  }
  const book = url.searchParams.get('book');
  if (slug === 'diggity-run' && book && SAFE_BOOK.test(book)) {
    safeParams.set('book', book);
    badge = 'Audiobook';
    const knownTitle = CURATED_BOOKS[book];
    if (knownTitle) title = `${knownTitle} · Diggity Run`;
    const ch = url.searchParams.get('ch');
    if (ch && /^\d{1,3}$/.test(ch)) {
      safeParams.set('ch', ch);
      meta = `Ch. ${Number(ch)}`;
    }
  }
  if (slug === 'web10-paintball') {
    const map = url.searchParams.get('map');
    if (map && SAFE_PARAM.test(map)) {
      safeParams.set('map', map);
      meta = map.replaceAll('-', ' ');
    }
    const pjoin = url.searchParams.get('join');
    if (pjoin && /^[\w.@+-]{1,64}$/.test(pjoin)) {
      safeParams.set('join', pjoin);
      badge = 'Paintball Invite';
      meta = `@${pjoin}`;
    }
  }
  for (const k of ['size', 'mode', 'preset', 'suits', 'draw', 'difficulty', 'sides', 'palette', 'table']) {
    const v = url.searchParams.get(k);
    if (v && SAFE_PARAM.test(v)) {
      safeParams.set(k, v);
      if (k === 'size' && slug === '2048' && (v === '4' || v === '5')) meta = `${v}×${v}`;
      if (k === 'size' && slug === 'logic-grid') meta = meta ? `${v} · ${meta}` : v;
      if (k === 'mode' && (slug === 'snake' || slug === 'bubble-shooter' || slug === 'art-toys')) meta = v.charAt(0).toUpperCase() + v.slice(1);
      if (k === 'suits' && slug === 'spider') meta = `${v}-suit`;
      if (k === 'draw' && slug === 'solitaire') meta = `Draw ${v}`;
      if (k === 'difficulty' && slug === 'minesweeper') meta = v.charAt(0).toUpperCase() + v.slice(1);
      if (k === 'table' && slug === 'math-run') meta = `${v}× table`;
      if (k === 'preset' && slug === 'fractal-maker') {
        badge = 'Fractal';
        meta = v.charAt(0).toUpperCase() + v.slice(1);
      }
    }
  }

  const qs = safeParams.toString();
  const basePath = `${url.origin}/${kind}/${slug}/`;
  const open = qs ? `${basePath}?${qs}` : basePath;
  const embedParams = new URLSearchParams(safeParams);
  embedParams.set('embed', '1');
  const embed = item.embeddable ? `${basePath}?${embedParams.toString()}` : null;

  return {
    key,
    kind,
    slug,
    title,
    description: item.description,
    badge,
    meta,
    open,
    embed,
    embedLabel: item.embedLabel || 'Play here',
    previewImage: `${basePath}og-image.png`,
  };
}

/** Rich visual card for Appathon games, art tools, and hubs; click swaps to an inline live iframe. */
export function AppathonEmbed({ link }: { link: AppathonLink }) {
  const [active, setActive] = useState(false);
  const Icon = link.kind === 'art' ? Palette : link.kind === 'hubs' ? Compass : Gamepad2;
  const openLabel = link.kind === 'games' ? `Open ${link.title.includes('·') ? 'in Web10 Worlds' : link.title}` : `Open ${link.title}`;

  return (
    <span
      className="my-2 block w-full overflow-hidden rounded-xl border border-border bg-surface transition-colors duration-150 hover:border-brand/40"
      data-testid="appathon-embed"
      data-appathon-key={link.key}
      onClick={(event) => event.stopPropagation()}
    >
      {active && link.embed ? (
        <span className="relative block aspect-[16/10] w-full bg-black">
          <iframe
            src={link.embed}
            title={link.title}
            loading="lazy"
            className="block h-full w-full border-0"
            sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-pointer-lock"
            allow="fullscreen; pointer-lock"
            referrerPolicy="strict-origin-when-cross-origin"
          />
          <button
            type="button"
            onClick={() => setActive(false)}
            aria-label={`Close ${link.title} preview`}
            className="absolute right-2 top-2 inline-flex min-h-8 min-w-8 items-center justify-center rounded-full bg-background/85 text-foreground backdrop-blur-sm transition-colors hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </span>
      ) : (
        <span className="relative block aspect-[1200/630] w-full overflow-hidden bg-elevated">
          <ReliableImage
            src={link.previewImage}
            alt={`${link.title} preview artwork`}
            loading="lazy"
            className="block h-full w-full object-cover"
          />
          <span className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-gradient-to-t from-black/80 via-black/35 to-transparent p-3">
            <span className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-black/65 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur-sm">
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {link.badge}
              </span>
              {link.meta ? (
                <span className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm">
                  {link.meta}
                </span>
              ) : null}
            </span>
          </span>
        </span>
      )}

      <span className="flex flex-wrap items-center gap-2 border-t border-border px-3 py-2.5">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-foreground">{link.title}</span>
          <span className="block truncate text-xs text-muted-foreground">{link.description}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {link.embed && !active ? (
            <button
              type="button"
              onClick={() => setActive(true)}
              data-testid="appathon-embed-play"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-brand px-3 text-xs font-semibold text-brand-foreground transition-colors hover:bg-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              {link.embedLabel}
            </button>
          ) : null}
          <a
            href={link.open}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="appathon-embed-open"
            aria-label={openLabel}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-elevated px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span>Open</span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </a>
        </span>
      </span>
    </span>
  );
}
