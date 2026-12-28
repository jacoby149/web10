/** Safe localStorage persistence for Diggity Run bookmarks & player preferences. */

import type { SkyThemeId } from './catalog'

const PREFS_KEY = 'web10-diggity-run:prefs:v1'
const BOOKMARKS_KEY = 'web10-diggity-run:bookmarks:v1'

export interface DiggityPrefs {
  theme: SkyThemeId
  playbackRate: number
  sfxEnabled: boolean
  ttsEnabled: boolean
  ttsVoice: string
  autoJump: boolean
  showCaptions: boolean
  bestScore: number
}

export interface AudiobookBookmark {
  bookId: string
  title: string
  author: string
  chapterIndex: number
  chapterTitle: string
  timeSec: number
  durationSec: number
  syncOffsetSec: number
  updatedAt: number
}

const DEFAULT_PREFS: DiggityPrefs = {
  theme: 'neon',
  playbackRate: 1.0,
  sfxEnabled: true,
  // Voice (TTS) defaults OFF so players never hear robotic narration unless opted in.
  ttsEnabled: false,
  ttsVoice: '',
  autoJump: false,
  showCaptions: true,
  bestScore: 0,
}

export function loadPrefs(): DiggityPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (!raw) return { ...DEFAULT_PREFS }
    const parsed = JSON.parse(raw) as Partial<DiggityPrefs>
    return {
      theme:
        parsed.theme === 'library' || parsed.theme === 'sunset' || parsed.theme === 'aurora'
          ? parsed.theme
          : 'neon',
      playbackRate:
        typeof parsed.playbackRate === 'number' && parsed.playbackRate >= 0.5 && parsed.playbackRate <= 2.5
          ? parsed.playbackRate
          : 1.0,
      sfxEnabled: typeof parsed.sfxEnabled === 'boolean' ? parsed.sfxEnabled : true,
      ttsEnabled: typeof parsed.ttsEnabled === 'boolean' ? parsed.ttsEnabled : false,
      ttsVoice: typeof parsed.ttsVoice === 'string' ? parsed.ttsVoice : '',
      autoJump: typeof parsed.autoJump === 'boolean' ? parsed.autoJump : false,
      showCaptions: typeof parsed.showCaptions === 'boolean' ? parsed.showCaptions : true,
      bestScore: typeof parsed.bestScore === 'number' && parsed.bestScore > 0 ? Math.floor(parsed.bestScore) : 0,
    }
  } catch {
    return { ...DEFAULT_PREFS }
  }
}

export function savePrefs(patch: Partial<DiggityPrefs>): DiggityPrefs {
  const next = { ...loadPrefs(), ...patch }
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next))
  } catch {
    // Private browsing or quota full.
  }
  return next
}

export function loadBookmarks(): Record<string, AudiobookBookmark> {
  try {
    const raw = localStorage.getItem(BOOKMARKS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, AudiobookBookmark>
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function loadBookmark(bookId: string): AudiobookBookmark | null {
  const all = loadBookmarks()
  return all[bookId] ?? null
}

export function saveBookmark(mark: AudiobookBookmark): void {
  try {
    const all = loadBookmarks()
    all[mark.bookId] = mark
    // Cap history at 30 books so storage stays tiny.
    const keys = Object.keys(all)
    if (keys.length > 30) {
      keys.sort((a, b) => (all[a]?.updatedAt ?? 0) - (all[b]?.updatedAt ?? 0))
      for (const old of keys.slice(0, keys.length - 30)) delete all[old]
    }
    localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(all))
  } catch {
    // Ignore storage errors.
  }
}

export function getMostRecentBookmark(): AudiobookBookmark | null {
  const list = Object.values(loadBookmarks())
  if (list.length === 0) return null
  list.sort((a, b) => b.updatedAt - a.updatedAt)
  return list[0]!
}
