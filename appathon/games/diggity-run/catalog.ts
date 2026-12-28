/** Verified Archive.org LibriVox audiobook catalog, Wikisource full-text search,
 * built-in classic texts, and visual themes for Diggity Run.
 *
 * ZERO network calls run on page load (`assistant-contract.json`: user-initiated).
 * Every remote endpoint below was live-verified to return `Access-Control-Allow-Origin: *`:
 * - `archive.org/advancedsearch.php?q=collection:librivoxaudio...`
 * - `archive.org/metadata/<id>/files`
 * - `archive.org/download/<id>/<file>.mp3` (`206 Partial Content`, seeking supported)
 * - `en.wikisource.org/w/api.php?action=parse&origin=*...`
 */

import { cleanBookText, parseDurationSec } from './sync'

export type SkyThemeId = 'neon' | 'library' | 'sunset' | 'aurora'

export interface SkyTheme {
  id: SkyThemeId
  label: string
  skyTop: string
  skyMid: string
  skyBot: string
  glowA: string
  glowB: string
  moonFill: string
  moonGlow: string
  moonCut: string
  farTower: string
  nearTower: string
  windowColor: string
  ground: string
  cloudColor: string
  platTop: string
  platBot: string
  platVisitedTop: string
  platVisitedBot: string
  platActiveTop: string
  platActiveBot: string
  platBorder: string
  platActiveBorder: string
  platText: string
  platActiveText: string
}

export const SKY_THEMES: Record<SkyThemeId, SkyTheme> = {
  neon: {
    id: 'neon',
    label: 'Neon Night',
    skyTop: '#0d103d',
    skyMid: '#2a1769',
    skyBot: '#100c2f',
    glowA: 'rgba(255, 94, 168, 0.26)',
    glowB: 'rgba(56, 189, 248, 0.24)',
    moonFill: '#fef08a',
    moonGlow: '#fde047',
    moonCut: '#181450',
    farTower: '#252365',
    nearTower: '#13133e',
    windowColor: 'rgba(253, 224, 71, 0.48)',
    ground: '#080820',
    cloudColor: 'rgba(224, 231, 255, 0.19)',
    platTop: '#6d28d9',
    platBot: '#3b0764',
    platVisitedTop: '#4c1d95',
    platVisitedBot: '#2e1065',
    platActiveTop: '#9333ea',
    platActiveBot: '#581c87',
    platBorder: 'rgba(196, 181, 253, 0.5)',
    platActiveBorder: '#fde047',
    platText: '#f8fafc',
    platActiveText: '#fef08a',
  },
  library: {
    id: 'library',
    label: 'Cozy Library',
    skyTop: '#161124',
    skyMid: '#2c1b2e',
    skyBot: '#191019',
    glowA: 'rgba(251, 191, 36, 0.22)',
    glowB: 'rgba(249, 115, 22, 0.16)',
    moonFill: '#fde68a',
    moonGlow: '#f59e0b',
    moonCut: '#221528',
    farTower: '#352236',
    nearTower: '#1f1422',
    windowColor: 'rgba(251, 191, 36, 0.56)',
    ground: '#120a14',
    cloudColor: 'rgba(254, 243, 199, 0.12)',
    platTop: '#78350f',
    platBot: '#451a03',
    platVisitedTop: '#5b280d',
    platVisitedBot: '#2e1102',
    platActiveTop: '#b45309',
    platActiveBot: '#78350f',
    platBorder: 'rgba(253, 230, 138, 0.42)',
    platActiveBorder: '#fde68a',
    platText: '#fffbeb',
    platActiveText: '#fef08a',
  },
  sunset: {
    id: 'sunset',
    label: 'Sunset Vapor',
    skyTop: '#1f1147',
    skyMid: '#6b215f',
    skyBot: '#c2415c',
    glowA: 'rgba(251, 146, 60, 0.34)',
    glowB: 'rgba(244, 114, 182, 0.3)',
    moonFill: '#fed7aa',
    moonGlow: '#fb923c',
    moonCut: '#4c1854',
    farTower: '#4a1c54',
    nearTower: '#251038',
    windowColor: 'rgba(254, 215, 170, 0.5)',
    ground: '#160926',
    cloudColor: 'rgba(255, 228, 230, 0.24)',
    platTop: '#be185d',
    platBot: '#701a75',
    platVisitedTop: '#831843',
    platVisitedBot: '#4a044e',
    platActiveTop: '#db2777',
    platActiveBot: '#86198f',
    platBorder: 'rgba(251, 207, 232, 0.55)',
    platActiveBorder: '#fed7aa',
    platText: '#fff1f2',
    platActiveText: '#fef3c7',
  },
  aurora: {
    id: 'aurora',
    label: 'Aurora Drift',
    skyTop: '#061529',
    skyMid: '#0c2c44',
    skyBot: '#071b2d',
    glowA: 'rgba(52, 211, 153, 0.26)',
    glowB: 'rgba(56, 189, 248, 0.26)',
    moonFill: '#e0f2fe',
    moonGlow: '#38bdf8',
    moonCut: '#081d33',
    farTower: '#113049',
    nearTower: '#091c2e',
    windowColor: 'rgba(110, 231, 183, 0.45)',
    ground: '#040e1a',
    cloudColor: 'rgba(186, 230, 253, 0.16)',
    platTop: '#0f766e',
    platBot: '#134e4a',
    platVisitedTop: '#115e59',
    platVisitedBot: '#0f3636',
    platActiveTop: '#0d9488',
    platActiveBot: '#115e59',
    platBorder: 'rgba(153, 246, 228, 0.48)',
    platActiveBorder: '#6ee7b7',
    platText: '#f0fdfa',
    platActiveText: '#d1fae5',
  },
}

export const SKY_THEME_ORDER: readonly SkyThemeId[] = ['neon', 'library', 'sunset', 'aurora']

export interface AudiobookEntry {
  id: string
  title: string
  author: string
  runtimeLabel: string
  downloads?: number
  description?: string
  /** Optional matching Wikisource page hint for one-click/silent background read-along text. */
  wikisourceHint?: string
  /** Exact Wikisource chapter template using `{n}` (Arabic) or `{R}` (Roman) for the number, or `{title}` for story-titled MP3s. */
  wikisourceTemplate?: string
  /** Optional special-case page titles keyed by 0-based chapter index (e.g. Frankenstein letters / Moby-Dick etymology). */
  wikisourceSpecial?: Record<number, readonly string[]>
  /** Optional suffix pages appended on specific MP3 titles (e.g. Moby-Dick "and Epilogue"). */
  suggestedTheme?: SkyThemeId
}

export interface AudiobookChapter {
  index: number
  title: string
  filename: string
  url: string
  durationSec: number
  sizeBytes: number
  /** Optional sibling VTT/SRT cue file found in Archive.org metadata. */
  subtitleUrl?: string
  /** Optional sibling plain-text transcript found in Archive.org metadata (must be substantial). */
  textUrl?: string
}

/** Curated public-domain LibriVox audiobooks verified on Archive.org + Wikisource (28.12.2026). */
export const CURATED_AUDIOBOOKS: readonly AudiobookEntry[] = [
  {
    id: 'alice_in_wonderland_librivox',
    title: "Alice's Adventures in Wonderland",
    author: 'Lewis Carroll',
    runtimeLabel: '2h 58m',
    description: 'Whimsical classic · 12 short chapters',
    wikisourceHint: "Alice's Adventures in Wonderland (1866)/Chapter 1",
    wikisourceTemplate: "Alice's Adventures in Wonderland (1866)/Chapter {n}",
    suggestedTheme: 'neon',
  },
  {
    id: 'art_of_war_librivox',
    title: 'The Art of War',
    author: 'Sun Tzu',
    runtimeLabel: '1h 12m',
    description: 'Crisp, punchy strategy classic',
    wikisourceHint: 'The Art of War (Sun)/Section I',
    wikisourceTemplate: 'The Art of War (Sun)/Section {R}',
    suggestedTheme: 'library',
  },
  {
    id: 'pride_and_prejudice_librivox',
    title: 'Pride and Prejudice',
    author: 'Jane Austen',
    runtimeLabel: '13h 06m',
    description: 'Witty romance & sharp dialogue',
    wikisourceHint: 'Pride and Prejudice (1817)/Chapter 1',
    wikisourceTemplate: 'Pride and Prejudice (1817)/Chapter {n}',
    suggestedTheme: 'sunset',
  },
  {
    id: 'adventures_holmes',
    title: 'The Adventures of Sherlock Holmes',
    author: 'Arthur Conan Doyle',
    runtimeLabel: '10h 17m',
    description: '12 crisp detective mysteries',
    wikisourceHint: 'The Adventures of Sherlock Holmes (1892, US)/A Scandal in Bohemia',
    // The bare story titles are index pages listing editions, not the stories.
    wikisourceTemplate: 'The Adventures of Sherlock Holmes (1892, US)/{title}',
    suggestedTheme: 'library',
  },
  {
    id: 'timemachine_sjm_librivox',
    title: 'The Time Machine',
    author: 'H. G. Wells',
    runtimeLabel: '3h 39m',
    description: 'Sci-fi journey to the far future',
    wikisourceHint: 'The Time Machine (Heinemann text)/Chapter 1',
    wikisourceTemplate: 'The Time Machine (Heinemann text)/Chapter {n}',
    // The recording follows the 12-chapter edition; Wikisource splits the same text into 16.
    wikisourceSpecial: Object.fromEntries(
      [[1, 2], [3], [4], [5, 6], [7, 8], [9], [10], [11], [12], [13], [14], [15, 16]].map((chapters, i) => [
        i,
        chapters.map((n) => `The Time Machine (Heinemann text)/Chapter ${n}`),
      ]),
    ),
    suggestedTheme: 'aurora',
  },
  {
    id: 'frankenstein_shelley',
    title: 'Frankenstein',
    author: 'Mary Shelley',
    runtimeLabel: '8h 14m',
    description: 'Gothic science fiction masterpiece',
    wikisourceHint: 'Frankenstein, or the Modern Prometheus (Revised Edition, 1831)/Chapter 1',
    wikisourceTemplate: 'Frankenstein, or the Modern Prometheus (Revised Edition, 1831)/Chapter {n}',
    wikisourceSpecial: {
      0: [
        'Frankenstein, or the Modern Prometheus (Revised Edition, 1831)/Letter 1',
        'Frankenstein, or the Modern Prometheus (Revised Edition, 1831)/Letter 2',
        'Frankenstein, or the Modern Prometheus (Revised Edition, 1831)/Letter 3',
        'Frankenstein, or the Modern Prometheus (Revised Edition, 1831)/Letter 4',
      ],
      // The last recording also reads Walton's closing letters, a separate page.
      21: [
        'Frankenstein, or the Modern Prometheus (Revised Edition, 1831)/Chapter 24',
        'Frankenstein, or the Modern Prometheus (Revised Edition, 1831)/Walton',
      ],
    },
    suggestedTheme: 'aurora',
  },
  {
    id: 'odyssey_butler_librivox',
    title: 'The Odyssey',
    author: 'Homer',
    runtimeLabel: '11h 18m',
    description: 'Epic voyage home across the wine-dark sea',
    wikisourceHint: 'The Odyssey (Butler)/Book I',
    wikisourceTemplate: 'The Odyssey (Butler)/Book {R}',
    suggestedTheme: 'sunset',
  },
  {
    id: 'meditations_0708_librivox',
    title: 'Meditations',
    author: 'Marcus Aurelius',
    runtimeLabel: '6h 59m',
    description: 'Timeless Stoic reflections',
    wikisourceHint: 'The Thoughts of the Emperor Marcus Aurelius Antoninus/Book I',
    wikisourceTemplate: 'The Thoughts of the Emperor Marcus Aurelius Antoninus/Book {R}',
    wikisourceSpecial: {
      // Bonus intro & George Long essays aren't Books I–XII; let Whisper transcribe them verbatim.
      0: [],
      13: [],
      14: [],
    },
    suggestedTheme: 'library',
  },
  {
    id: 'treasure_island_ap_librivox',
    title: 'Treasure Island',
    author: 'Robert Louis Stevenson',
    runtimeLabel: '7h 32m',
    description: 'High-seas adventure & buried gold',
    wikisourceHint: 'Treasure Island (1883)/Chapter 1',
    wikisourceTemplate: 'Treasure Island (1883)/Chapter {n}',
    suggestedTheme: 'sunset',
  },
  {
    id: 'greatgatsby_2101_librivox',
    title: 'The Great Gatsby',
    author: 'F. Scott Fitzgerald',
    runtimeLabel: '5h 38m',
    description: 'Jazz Age longing & green lights',
    wikisourceHint: 'The Great Gatsby (1953)/Chapter 1',
    wikisourceTemplate: 'The Great Gatsby (1953)/Chapter {n}',
    suggestedTheme: 'neon',
  },
  {
    id: 'dracula_librivox',
    title: 'Dracula',
    author: 'Bram Stoker',
    runtimeLabel: '16h 31m',
    description: 'Late-night epistolary horror',
    wikisourceHint: 'Dracula/Chapter 1',
    wikisourceTemplate: 'Dracula/Chapter {n}',
    suggestedTheme: 'library',
  },
  {
    id: 'moby_dick_librivox',
    title: 'Moby-Dick',
    author: 'Herman Melville',
    runtimeLabel: '24h 37m',
    description: 'The grand American sea epic',
    wikisourceHint: 'Moby-Dick (1851) US edition/Chapter 1',
    wikisourceTemplate: 'Moby-Dick (1851) US edition/Chapter {n}',
    wikisourceSpecial: {
      0: ['Moby-Dick (1851) US edition/Etymology', 'Moby-Dick (1851) US edition/Extracts'],
      43: ['Moby-Dick (1851) US edition/Chapter 135', 'Moby-Dick (1851) US edition/Epilogue'],
    },
    suggestedTheme: 'aurora',
  },
]

interface ArchiveSearchDoc {
  identifier?: string
  title?: string
  creator?: string | string[]
  runtime?: string
  downloads?: number
  description?: string | string[]
}

/** Pure parser for Archive.org `advancedsearch.php` JSON responses. */
export function parseArchiveSearch(payload: unknown): AudiobookEntry[] {
  const docs = (payload as { response?: { docs?: ArchiveSearchDoc[] } })?.response?.docs
  if (!Array.isArray(docs)) return []
  const seen = new Set<string>()
  const out: AudiobookEntry[] = []
  for (const d of docs) {
    const id = typeof d.identifier === 'string' ? d.identifier.trim() : ''
    const title = typeof d.title === 'string' ? d.title.trim() : ''
    if (!id || !title || seen.has(id)) continue
    seen.add(id)
    const creator = Array.isArray(d.creator) ? d.creator.join(', ') : (d.creator ?? 'Unknown author')
    const rawDesc = Array.isArray(d.description) ? d.description[0] ?? '' : (d.description ?? '')
    const description = rawDesc.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
    out.push({
      id,
      title,
      author: creator.trim() || 'Unknown author',
      runtimeLabel: typeof d.runtime === 'string' && d.runtime.trim() ? d.runtime.trim() : 'Audiobook',
      downloads: typeof d.downloads === 'number' ? d.downloads : undefined,
      description,
    })
  }
  return out
}

interface ArchiveFileRecord {
  name?: string
  format?: string
  title?: string
  track?: string
  length?: string | number
  size?: string | number
}

function parseTrackNumber(track: string | undefined, fallbackIndex: number): number {
  if (!track) return fallbackIndex
  const num = Number.parseInt(track.split('/')[0] ?? '', 10)
  return Number.isFinite(num) && num > 0 ? num : fallbackIndex
}

function cleanChapterTitle(rawTitle: string | undefined, filename: string, index: number): string {
  const candidate = (rawTitle ?? '').trim()
  if (candidate && !candidate.endsWith('.mp3') && !/^[a-z0-9_]+$/i.test(candidate)) {
    return candidate
  }
  const stem = filename
    .replace(/_64kb\.mp3$/i, '')
    .replace(/\.mp3$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\d{1,3}\b/, (m) => ` ${m} `)
    .replace(/\s+/g, ' ')
    .trim()
  if (!stem) return `Chapter ${index + 1}`
  return stem.replace(/\b\w/g, (ch) => ch.toUpperCase())
}

/** Pure parser & deduplicator for Archive.org `metadata/<id>/files`.
 * Prefers `64Kbps MP3` (half the bandwidth, crisp speech, fast mobile seeks),
 * falls back to `128Kbps MP3` or `VBR MP3`, deduplicates by track/stem, and sorts by track order. */
export function parseArchiveChapters(identifier: string, payload: unknown): AudiobookChapter[] {
  const records = (payload as { result?: ArchiveFileRecord[] })?.result
  if (!Array.isArray(records)) return []

  const mp3s = records.filter((f) => {
    const name = typeof f.name === 'string' ? f.name : ''
    const format = typeof f.format === 'string' ? f.format : ''
    return (
      name.toLowerCase().endsWith('.mp3') &&
      (format === '64Kbps MP3' || format === '128Kbps MP3' || format === 'VBR MP3')
    )
  })
  if (mp3s.length === 0) return []

  const rank = (format?: string): number => {
    if (format === '64Kbps MP3') return 0
    if (format === '128Kbps MP3') return 1
    return 2
  }

  // Group duplicate encodings of the same chapter by normalized stem,
  // preserving `track` and `title` metadata from VBR siblings when 64Kbps lacks them.
  const byStem = new Map<string, ArchiveFileRecord>()
  for (const rec of mp3s) {
    const name = rec.name!
    const stem = name.toLowerCase().replace(/_(?:64|128)kb\.mp3$/i, '.mp3')
    const existing = byStem.get(stem)
    if (!existing) {
      byStem.set(stem, { ...rec })
    } else if (rank(rec.format) < rank(existing.format)) {
      byStem.set(stem, {
        ...rec,
        track: rec.track ?? existing.track,
        title: rec.title ?? existing.title,
      })
    } else {
      if (!existing.track && rec.track) existing.track = rec.track
      if (!existing.title && rec.title) existing.title = rec.title
    }
  }

  const ordered = Array.from(byStem.values())
    .map((rec, i) => ({
      rec,
      order: parseTrackNumber(rec.track, 10000 + i),
    }))
    .sort((a, b) => a.order - b.order || (a.rec.name ?? '').localeCompare(b.rec.name ?? ''))

  const safeId = encodeURIComponent(identifier)
  const fileUrl = (name: string): string =>
    `https://archive.org/download/${safeId}/${name.split('/').map((seg) => encodeURIComponent(seg)).join('/')}`

  // Detect optional subtitle (.vtt/.srt) or substantial plain-text sibling files (never 2KB DjVu cover sheets).
  const subFiles = records.filter((f) => {
    const low = (typeof f.name === 'string' ? f.name : '').toLowerCase()
    return low.endsWith('.vtt') || low.endsWith('.srt')
  })
  const txtFiles = records.filter((f) => {
    const low = (typeof f.name === 'string' ? f.name : '').toLowerCase()
    const size = Number(f.size) || 0
    return low.endsWith('.txt') && !low.includes('readme') && !low.includes('license') && size >= 8000
  })

  const matchSibling = (mp3Name: string, pool: ArchiveFileRecord[]): ArchiveFileRecord | undefined => {
    if (pool.length === 0) return undefined
    const stem = mp3Name.toLowerCase().replace(/_(?:64|128)kb\.mp3$/i, '').replace(/\.mp3$/i, '')
    const exact = pool.find((f) => {
      const n = (f.name ?? '').toLowerCase()
      return n === `${stem}.vtt` || n === `${stem}.srt` || n === `${stem}.txt`
    })
    if (exact) return exact
    return pool.find((f) => (f.name ?? '').toLowerCase().startsWith(stem))
  }

  return ordered.map(({ rec }, index) => {
    const filename = rec.name!
    const sub = matchSibling(filename, subFiles)
    const txt = matchSibling(filename, txtFiles)
    return {
      index,
      title: cleanChapterTitle(rec.title, filename, index),
      filename,
      url: fileUrl(filename),
      durationSec: parseDurationSec(rec.length),
      sizeBytes: Number(rec.size) || 0,
      ...(sub?.name ? { subtitleUrl: fileUrl(sub.name) } : {}),
      ...(txt?.name ? { textUrl: fileUrl(txt.name) } : {}),
    }
  })
}

export async function searchAudiobooks(query: string): Promise<AudiobookEntry[]> {
  const clean = query.trim().replace(/"/g, ' ')
  if (!clean) return [...CURATED_AUDIOBOOKS]
  const q = `collection:librivoxaudio AND mediatype:audio AND (title:(${clean}) OR creator:(${clean}))`
  const params = new URLSearchParams({
    q,
    'fl[]': 'identifier',
    rows: '16',
    output: 'json',
  })
  // URLSearchParams can append repeated fl[] keys safely:
  params.append('fl[]', 'title')
  params.append('fl[]', 'creator')
  params.append('fl[]', 'runtime')
  params.append('fl[]', 'downloads')
  params.append('fl[]', 'description')
  params.append('sort[]', 'downloads desc')
  const res = await fetch(`https://archive.org/advancedsearch.php?${params.toString()}`)
  if (!res.ok) throw new Error(`Archive search failed (${res.status})`)
  return parseArchiveSearch(await res.json())
}

export async function fetchAudiobookChapters(identifier: string): Promise<AudiobookChapter[]> {
  const res = await fetch(`https://archive.org/metadata/${encodeURIComponent(identifier)}/files`)
  if (!res.ok) throw new Error(`Chapter load failed (${res.status})`)
  return parseArchiveChapters(identifier, await res.json())
}

export interface WikisourceHit {
  title: string
  snippet: string
  size: number
}

/** Search Wikisource for full public-domain chapters/books (CORS `origin=*`). */
export async function searchWikisource(query: string, signal?: AbortSignal): Promise<WikisourceHit[]> {
  const q = query.trim()
  if (!q) return []
  const params = new URLSearchParams({
    action: 'query',
    origin: '*',
    format: 'json',
    list: 'search',
    srsearch: q,
    srlimit: '12',
  })
  const res = await fetch(`https://en.wikisource.org/w/api.php?${params.toString()}`, { signal })
  if (!res.ok) throw new Error(`Wikisource search failed (${res.status})`)
  const data = (await res.json()) as {
    query?: { search?: Array<{ title?: string; snippet?: string; size?: number }> }
  }
  const items = data.query?.search ?? []
  return items
    .filter((i) => typeof i.title === 'string' && i.title.length > 0)
    .map((i) => ({
      title: i.title!,
      snippet: (i.snippet ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(),
      size: i.size ?? 0,
    }))
}

/** Convert Wikisource parsed HTML into clean readable book prose without navigation chrome. */
export function extractWikisourceText(html: string): string {
  // Prefer real DOM pruning in browsers so nested ws-noexport/wst-header blocks never leak.
  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(html, 'text/html')
      doc
        .querySelectorAll(
          'style, script, .ws-noexport, .wst-header, .ws-header, .headertemplate, .footertemplate, .header, .noprint, .printfooter, .sistersitebox, .mw-editsection, .pagenum, sup.reference, table.ambox, .toc',
        )
        .forEach((el) => el.remove())
      doc.querySelectorAll('p, div, br, h1, h2, h3, h4, h5, h6, li, blockquote').forEach((el) => {
        el.append('\n\n')
      })
      const raw = doc.body.textContent ?? ''
      const cleaned = cleanBookText(raw)
      if (cleaned) return cleaned
    } catch {
      // Fall back to regex stripper below.
    }
  }

  const stripped = html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<table[^>]*class="[^"]*(?:headertemplate|ws-header|wst-header|footertemplate|noprint)[^"]*"[^>]*>[\s\S]*?<\/table>/gi, ' ')
    .replace(/<div[^>]*class="[^"]*(?:ws-header|wst-header|header|noprint|printfooter|sistersitebox|mw-editsection|pagenum|ws-noexport)[^"]*"[^>]*>[\s\S]*?<\/div>/gi, ' ')
    .replace(/<sup[^>]*class="[^"]*reference[^"]*"[^>]*>[\s\S]*?<\/sup>/gi, '')
    .replace(/<span[^>]*class="[^"]*(?:pagenum|mw-editsection|ws-noexport)[^"]*"[^>]*>[\s\S]*?<\/span>/gi, '')
    .replace(/<\/?(?:p|div|br|h[1-6]|li|blockquote)[^>]*>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&mdash;|&#8212;/g, '—')
    .replace(/&ndash;|&#8211;/g, '–')
    .replace(/&lsquo;|&rsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
  return cleanBookText(stripped)
}

export async function fetchWikisourcePage(pageTitle: string, signal?: AbortSignal): Promise<string> {
  const params = new URLSearchParams({
    action: 'parse',
    origin: '*',
    format: 'json',
    formatversion: '2',
    redirects: '1',
    prop: 'text',
    page: pageTitle,
  })
  const res = await fetch(`https://en.wikisource.org/w/api.php?${params.toString()}`, { signal })
  if (res.status === 429) {
    const err = new Error('Wikisource rate limit (429)')
    ;(err as Error & { status?: number }).status = 429
    throw err
  }
  if (!res.ok) throw new Error(`Wikisource load failed (${res.status})`)
  const data = (await res.json()) as { parse?: { text?: string } }
  const html = data.parse?.text ?? ''
  if (!html) throw new Error('Page had no readable text.')
  return extractWikisourceText(html)
}
