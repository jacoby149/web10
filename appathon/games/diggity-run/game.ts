import { ask, dialogOpen } from '../../shared/play'
import { AudiobookPlayer, SfxEngine, SmartNarrator, listPreferredVoices } from './audio'
import {
  CURATED_AUDIOBOOKS,
  SKY_THEME_ORDER,
  fetchAudiobookChapters,
  fetchWikisourcePage,
  searchAudiobooks,
  searchWikisource,
  type AudiobookChapter,
  type AudiobookEntry,
  type SkyThemeId,
} from './catalog'
import {
  WORLD_H,
  WORLD_W,
  createInitialState,
  requestJump,
  setFastDrop,
  stepGame,
  syncPlatformsToClock,
  togglePause,
  type DiggityState,
  type HeroSkin,
  type PlayMode,
  type StoryId,
} from './engine'
import { renderFrame } from './renderer'
import {
  getMostRecentBookmark,
  loadBookmark,
  loadPrefs,
  saveBookmark,
  savePrefs,
} from './storage'
import {
  buildBeatCues,
  estimatePhraseTimings,
  formatClock,
  parseCueTrack,
  shiftCues,
  splitIntoChapters,
  splitIntoPhrases,
  splitIntoSentences,
  type PhraseCue,
  type TextChapter,
} from './sync'

// DOM references
const canvas = document.querySelector<HTMLCanvasElement>('#diggity-canvas')!
const ctx = canvas.getContext('2d')!
const scoreEl = document.querySelector<HTMLElement>('#diggity-score')!
const comboEl = document.querySelector<HTMLElement>('#diggity-combo')!
const wordsEl = document.querySelector<HTMLElement>('#diggity-words')!
const livesEl = document.querySelector<HTMLElement>('#diggity-lives')!
const progressEl = document.querySelector<HTMLElement>('#diggity-progress')!
const overlay = document.querySelector<HTMLElement>('#diggity-overlay')!
const overlayTitle = document.querySelector<HTMLElement>('#diggity-overlay-title')!
const overlaySub = document.querySelector<HTMLElement>('#diggity-overlay-sub')!
const startBtn = document.querySelector<HTMLButtonElement>('#diggity-start-btn')!
const bookBtn = document.querySelector<HTMLButtonElement>('#diggity-book-btn')!
const resumeBtn = document.querySelector<HTMLButtonElement>('#diggity-resume-btn')!
const statusEl = document.querySelector<HTMLElement>('#diggity-status')!

const sfxBtn = document.querySelector<HTMLButtonElement>('#diggity-sfx')!
const themeBtn = document.querySelector<HTMLButtonElement>('#diggity-theme')!
const pauseBtn = document.querySelector<HTMLButtonElement>('#diggity-pause')!
const restartBtn = document.querySelector<HTMLButtonElement>('#diggity-restart')!
const kittyBtn = document.querySelector<HTMLButtonElement>('#hero-kitty')!
const dogBtn = document.querySelector<HTMLButtonElement>('#hero-dog')!
const modeToggle = document.querySelector<HTMLButtonElement>('#mode-toggle')!
const autoJumpBtn = document.querySelector<HTMLButtonElement>('#auto-jump-toggle')!
const bookOpenBtn = document.querySelector<HTMLButtonElement>('#diggity-book-open')!

// Player dock
const playerBadge = document.querySelector<HTMLElement>('#player-source-badge')!
const playerTitle = document.querySelector<HTMLElement>('#player-title')!
const playerSub = document.querySelector<HTMLElement>('#player-sub')!
const prevChBtn = document.querySelector<HTMLButtonElement>('#p-prev-ch')!
const nextChBtn = document.querySelector<HTMLButtonElement>('#p-next-ch')!
const back15Btn = document.querySelector<HTMLButtonElement>('#p-back-15')!
const fwd30Btn = document.querySelector<HTMLButtonElement>('#p-fwd-30')!
const playMainBtn = document.querySelector<HTMLButtonElement>('#p-play')!
const timeCurEl = document.querySelector<HTMLElement>('#p-time-cur')!
const timeDurEl = document.querySelector<HTMLElement>('#p-time-dur')!
const scrubEl = document.querySelector<HTMLInputElement>('#p-scrub')!
const rateSelect = document.querySelector<HTMLSelectElement>('#p-rate')!
const chapterSelect = document.querySelector<HTMLSelectElement>('#p-chapters')!
const syncMinusBtn = document.querySelector<HTMLButtonElement>('#p-sync-minus')!
const syncPlusBtn = document.querySelector<HTMLButtonElement>('#p-sync-plus')!
const pairTextBtn = document.querySelector<HTMLButtonElement>('#p-pair-text')!
const sleepSelect = document.querySelector<HTMLSelectElement>('#p-sleep')!

// Library dialog
const bookDialog = document.querySelector<HTMLDialogElement>('#diggity-book-dialog')!
const libCloseX = document.querySelector<HTMLButtonElement>('#lib-close-x')!
const restartDialog = document.querySelector<HTMLDialogElement>('#diggity-restart-dialog')!
const abQuery = document.querySelector<HTMLInputElement>('#ab-query')!
const abSearchBtn = document.querySelector<HTMLButtonElement>('#ab-search')!
const abStatus = document.querySelector<HTMLElement>('#ab-status')!
const abList = document.querySelector<HTMLElement>('#ab-list')!
const abChapterBox = document.querySelector<HTMLElement>('#ab-chapter-box')!
const abSelectedTitle = document.querySelector<HTMLElement>('#ab-selected-title')!
const abBackListBtn = document.querySelector<HTMLButtonElement>('#ab-back-list')!
const abChapterList = document.querySelector<HTMLElement>('#ab-chapter-list')!

const wsQuery = document.querySelector<HTMLInputElement>('#ws-query')!
const wsSearchBtn = document.querySelector<HTMLButtonElement>('#ws-search')!
const wsStatus = document.querySelector<HTMLElement>('#ws-status')!
const wsResults = document.querySelector<HTMLElement>('#ws-results')!
const customText = document.querySelector<HTMLTextAreaElement>('#diggity-custom-text')!
const wsPairCustomBtn = document.querySelector<HTMLButtonElement>('#ws-pair-custom')!
const applyCustomBtn = document.querySelector<HTMLButtonElement>('#diggity-book-apply')!

const fileDrop = document.querySelector<HTMLElement>('#file-drop')!
const fileInput = document.querySelector<HTMLInputElement>('#file-input')!
const optTheme = document.querySelector<HTMLSelectElement>('#opt-theme')!
const optCaptions = document.querySelector<HTMLInputElement>('#opt-captions')!
const optSfx = document.querySelector<HTMLInputElement>('#opt-sfx')!
const optTts = document.querySelector<HTMLInputElement>('#opt-tts')!
const optVoice = document.querySelector<HTMLSelectElement>('#opt-voice')!
const textRateSelect = document.querySelector<HTMLSelectElement>('#diggity-rate')!

// HiDPI canvas setup
function configureCanvas(): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = WORLD_W * dpr
  canvas.height = WORLD_H * dpr
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
}
configureCanvas()
window.addEventListener('resize', configureCanvas)

// Preferences & URL params
const prefs = loadPrefs()
const params = new URLSearchParams(location.search)
const initialHero: HeroSkin = params.get('hero') === 'dog' ? 'dog' : 'kitty'
const initialMode: PlayMode = params.get('mode') === 'read' ? 'read' : 'run'
const storyParam = params.get('story')
const initialStory: StoryId =
  storyParam === 'shakespeare' || storyParam === 'odyssey' || storyParam === 'raven' || storyParam === 'meditations'
    ? storyParam
    : 'alice'
const themeParam = params.get('theme') as SkyThemeId | null
let themeId: SkyThemeId =
  themeParam && SKY_THEME_ORDER.includes(themeParam) ? themeParam : prefs.theme
let sfxEnabled = prefs.sfxEnabled
let ttsEnabled = prefs.ttsEnabled
let ttsVoice = prefs.ttsVoice
let showCaptions = prefs.showCaptions
let playbackRate = prefs.playbackRate
let textReadRate = 1.0

// Active book / audiobook state
let activeStory: StoryId = initialStory
let textChapters: TextChapter[] = []
let activeTextChapterIdx = 0
let customLoadedTitle = ''
let customLoadedText = ''
const bestByMode = new Map<PlayMode, number>()

let activeAudiobook: AudiobookEntry | null = null
let activeAudioChapters: AudiobookChapter[] = []
let activeAudioChapterIdx = 0
let pairedTextRaw = ''
let pairedBaseCues: PhraseCue[] = []
let syncOffsetSec = 0
let isScrubbing = false
let lastBookmarkSaveAt = 0

const sfx = new SfxEngine()
sfx.setEnabled(sfxEnabled)

const narrator = new SmartNarrator()
narrator.configure({ enabled: ttsEnabled, voiceName: ttsVoice, rate: textReadRate })

const audioPlayer = new AudiobookPlayer({
  onStateChange: () => {
    syncPlayerDock()
    syncControls()
  },
  onChapterEnd: () => {
    if (activeAudiobook && activeAudioChapterIdx + 1 < activeAudioChapters.length) {
      loadAudiobookChapter(activeAudioChapterIdx + 1, 0, true)
    }
  },
})

let state: DiggityState = createInitialState({
  hero: initialHero,
  mode: initialMode,
  storyId: initialStory,
  bestScore: 0,
  usePhrases: true,
  autoJump: prefs.autoJump,
})
const trailHistory: Array<{ x: number; y: number }> = []

function applyTheme(next: SkyThemeId): void {
  themeId = next
  document.body.dataset.theme = next
  optTheme.value = next
  savePrefs({ theme: next })
  syncUrl()
}

function populateVoices(): void {
  const voices = listPreferredVoices()
  optVoice.innerHTML = ''
  if (voices.length === 0) {
    const opt = document.createElement('option')
    opt.value = ''
    opt.textContent = 'Default English voice'
    optVoice.append(opt)
    return
  }
  for (const v of voices.slice(0, 24)) {
    const opt = document.createElement('option')
    opt.value = v.name
    opt.textContent = `${v.name} (${v.lang})`
    if (v.name === ttsVoice) opt.selected = true
    optVoice.append(opt)
  }
  if (!ttsVoice && voices[0]) {
    ttsVoice = voices[0].name
    narrator.configure({ voiceName: ttsVoice })
  }
}
populateVoices()
if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  window.speechSynthesis.addEventListener('voiceschanged', populateVoices)
}

function syncUrl(): void {
  const url = new URL(location.href)
  url.searchParams.set('hero', state.hero)
  url.searchParams.set('mode', state.mode)
  url.searchParams.set('theme', themeId)
  if (activeStory !== 'library' && activeStory !== 'custom' && activeStory !== 'audiobook') {
    url.searchParams.set('story', activeStory)
  }
  history.replaceState(null, '', url)
}

function syncControls(): void {
  kittyBtn.setAttribute('aria-pressed', String(state.hero === 'kitty'))
  dogBtn.setAttribute('aria-pressed', String(state.hero === 'dog'))
  modeToggle.setAttribute('aria-pressed', String(state.mode === 'read'))
  modeToggle.textContent = state.mode === 'read' ? 'Read: ON' : 'Read Mode'
  autoJumpBtn.setAttribute('aria-pressed', String(state.autoJump))
  sfxBtn.setAttribute('aria-pressed', String(sfxEnabled))
  sfxBtn.setAttribute('aria-label', sfxEnabled ? 'Sound effects on' : 'Sound effects off')
  optSfx.checked = sfxEnabled
  optTts.checked = ttsEnabled
  optCaptions.checked = showCaptions
  rateSelect.value = String(playbackRate)
  textRateSelect.value = String(textReadRate)
  wsPairCustomBtn.hidden = activeAudiobook === null
}

function syncPlayerDock(): void {
  const isAudio = activeAudiobook !== null && activeAudioChapters.length > 0
  const hasTextChapters = !isAudio && textChapters.length > 1

  if (isAudio) {
    const ch = activeAudioChapters[activeAudioChapterIdx]!
    const snap = audioPlayer.sample()
    const dur = snap.duration || ch.durationSec || 0
    playerBadge.textContent = 'AUDIOBOOK'
    playerTitle.textContent = activeAudiobook!.title
    const sleepNote = snap.sleepEndOfChapter
      ? ' · Sleep: ch. end'
      : snap.sleepRemainingSec
        ? ` · Sleep ${formatClock(snap.sleepRemainingSec)}`
        : ''
    const syncNote = pairedBaseCues.length > 0
      ? ` · Sync ${syncOffsetSec >= 0 ? '+' : ''}${syncOffsetSec.toFixed(0)}s`
      : ' · Voice visualizer'
    playerSub.textContent = `${ch.title}${syncNote}${sleepNote}${snap.status === 'loading' ? ' · Buffering…' : ''}${snap.status === 'error' ? ' · Stream error' : ''}`

    prevChBtn.disabled = activeAudioChapterIdx <= 0
    nextChBtn.disabled = activeAudioChapterIdx >= activeAudioChapters.length - 1
    back15Btn.disabled = false
    fwd30Btn.disabled = false
    playMainBtn.textContent = snap.status === 'playing' ? 'Pause' : snap.status === 'loading' ? '...' : 'Play'

    chapterSelect.hidden = false
    sleepSelect.hidden = false
    pairTextBtn.hidden = false
    syncMinusBtn.hidden = pairedBaseCues.length === 0
    syncPlusBtn.hidden = pairedBaseCues.length === 0

    if (!isScrubbing) {
      scrubEl.max = String(Math.max(1, dur))
      scrubEl.value = String(Math.min(Math.max(1, dur), snap.currentTime))
      timeCurEl.textContent = formatClock(snap.currentTime)
      timeDurEl.textContent = formatClock(dur)
    }
  } else {
    playerBadge.textContent = 'PHRASE TEXT'
    playerTitle.textContent = state.storyTitle
    playerSub.textContent = ttsEnabled ? 'Full-sentence narrator ON' : 'TTS off · peaceful reading'
    prevChBtn.disabled = !hasTextChapters || activeTextChapterIdx <= 0
    nextChBtn.disabled = !hasTextChapters || activeTextChapterIdx >= textChapters.length - 1
    back15Btn.disabled = true
    fwd30Btn.disabled = true
    playMainBtn.textContent = state.phase === 'playing' ? 'Pause' : 'Play'
    chapterSelect.hidden = !hasTextChapters
    sleepSelect.hidden = true
    pairTextBtn.hidden = true
    syncMinusBtn.hidden = true
    syncPlusBtn.hidden = true

    const total = Math.max(1, state.words.length)
    const cur = Math.min(total, Math.max(0, state.spokenWordIndex + 1))
    if (!isScrubbing) {
      scrubEl.max = String(total)
      scrubEl.value = String(cur)
      timeCurEl.textContent = `${cur}`
      timeDurEl.textContent = `${total}`
    }
  }
}

function syncHud(): void {
  scoreEl.textContent = String(state.score)
  comboEl.textContent = `${state.combo}x`
  const isAudio = activeAudiobook !== null && activeAudioChapters.length > 0

  if (isAudio) {
    const dur = audioPlayer.duration || activeAudioChapters[activeAudioChapterIdx]?.durationSec || 1
    const pct = Math.min(100, Math.round((audioPlayer.currentTime / Math.max(1, dur)) * 100))
    wordsEl.textContent = `${pct}%`
    progressEl.style.width = `${pct}%`
    livesEl.textContent = '∞'
  } else {
    const done = Math.min(state.words.length, Math.max(0, state.spokenWordIndex + 1))
    wordsEl.textContent = `${done}/${state.words.length}`
    const pct = state.words.length > 0 ? Math.round((done / state.words.length) * 100) : 0
    progressEl.style.width = `${pct}%`
    livesEl.textContent = state.mode === 'read' ? '∞' : String(state.lives)
  }

  const recent = getMostRecentBookmark()
  resumeBtn.hidden = !(state.phase === 'title' && !isAudio && recent)
  if (!resumeBtn.hidden && recent) {
    resumeBtn.textContent = `Resume ${recent.title.slice(0, 18)}`
  }

  if (state.phase === 'title') {
    overlay.hidden = false
    overlayTitle.textContent = 'Diggity Run'
    overlaySub.textContent = isAudio
      ? `${activeAudiobook!.title} · Chapter ${activeAudioChapterIdx + 1}. Tap Play to start listening & gliding.`
      : `${state.storyTitle} · natural phrases, zero robot voice by default. Open Library for real audiobooks.`
    startBtn.textContent = 'Play'
    bookBtn.hidden = false
  } else if (state.phase === 'paused') {
    overlay.hidden = false
    overlayTitle.textContent = 'Paused'
    overlaySub.textContent = 'Press P or tap Resume to keep going.'
    startBtn.textContent = 'Resume'
    bookBtn.hidden = false
  } else if (state.phase === 'over') {
    overlay.hidden = false
    overlayTitle.textContent = 'Out of Lives'
    overlaySub.textContent = `Score ${state.score} · Best streak ${state.maxCombo}x · Try Read Mode or an Audiobook for endless chill play.`
    startBtn.textContent = 'Try again'
    bookBtn.hidden = false
  } else if (state.phase === 'finished') {
    overlay.hidden = false
    const hasNext = textChapters.length > 1 && activeTextChapterIdx + 1 < textChapters.length
    overlayTitle.textContent = hasNext ? 'Chapter Complete!' : 'Book Complete!'
    overlaySub.textContent = `Score ${state.score} · ${state.stars} stars · Best streak ${state.maxCombo}x`
    startBtn.textContent = hasNext ? 'Next chapter' : 'Read again'
    bookBtn.hidden = false
  } else {
    overlay.hidden = true
  }
}

function populateChapterSelectForAudio(): void {
  chapterSelect.innerHTML = ''
  activeAudioChapters.forEach((ch, idx) => {
    const opt = document.createElement('option')
    opt.value = String(idx)
    const dur = ch.durationSec > 0 ? ` (${formatClock(ch.durationSec)})` : ''
    opt.textContent = `${idx + 1}. ${ch.title.slice(0, 26)}${dur}`
    if (idx === activeAudioChapterIdx) opt.selected = true
    chapterSelect.append(opt)
  })
}

function populateChapterSelectForText(): void {
  chapterSelect.innerHTML = ''
  textChapters.forEach((ch, idx) => {
    const opt = document.createElement('option')
    opt.value = String(idx)
    opt.textContent = `${idx + 1}. ${ch.title.slice(0, 26)}`
    if (idx === activeTextChapterIdx) opt.selected = true
    chapterSelect.append(opt)
  })
}

function rebuildAudioCues(durationSec: number): void {
  if (pairedTextRaw.trim()) {
    const phrases = splitIntoPhrases(pairedTextRaw, { minWords: 2, maxWords: 4, maxChars: 26 })
    pairedBaseCues = estimatePhraseTimings(phrases, { durationSec, introSec: 0, offsetSec: 0 })
    state.cues = shiftCues(pairedBaseCues, syncOffsetSec)
  } else {
    pairedBaseCues = []
    state.cues = buildBeatCues(durationSec, 2.05)
  }
  state.words = state.cues.map((c) => c.text)
  state.timeSynced = true
  syncPlatformsToClock(state, audioPlayer.currentTime, true)
}

function loadAudiobookChapter(chapterIdx: number, startSec = 0, autoPlay = true): void {
  if (!activeAudiobook || !activeAudioChapters[chapterIdx]) return
  narrator.cancel()
  activeAudioChapterIdx = chapterIdx
  activeStory = 'audiobook'
  const ch = activeAudioChapters[chapterIdx]!
  const dur = ch.durationSec > 0 ? ch.durationSec : 1800

  pairedTextRaw = ''
  pairedBaseCues = []
  syncOffsetSec = 0

  const cues = buildBeatCues(dur, 2.05)
  state = createInitialState({
    hero: state.hero,
    mode: 'read',
    storyId: 'audiobook',
    customTitle: `${activeAudiobook.title} · ${ch.title}`,
    bestScore: Math.max(state.bestScore, prefs.bestScore),
    cues,
    timeSynced: true,
    autoJump: state.autoJump,
  })
  if (autoPlay) state.phase = 'playing'
  trailHistory.length = 0

  populateChapterSelectForAudio()
  audioPlayer.load(ch.url, { startSec, playbackRate, autoPlay })
  syncUrl()
  syncControls()
  syncPlayerDock()
  syncHud()
  statusEl.textContent = `Loaded ${activeAudiobook.title}, ${ch.title}.`
}

async function openAudiobook(book: AudiobookEntry, autoStart = false): Promise<void> {
  activeAudiobook = book
  if (book.suggestedTheme && !params.get('theme')) applyTheme(book.suggestedTheme)
  abChapterBox.hidden = false
  abList.hidden = true
  abSelectedTitle.textContent = `${book.title} — loading chapters...`
  abChapterList.innerHTML = ''
  try {
    const chapters = await fetchAudiobookChapters(book.id)
    if (chapters.length === 0) {
      abSelectedTitle.textContent = `${book.title} — no MP3 chapters found`
      return
    }
    activeAudioChapters = chapters
    abSelectedTitle.textContent = `${book.title} (${chapters.length} chapters)`
    const mark = loadBookmark(book.id)

    if (autoStart) {
      const startCh = mark && mark.chapterIndex < chapters.length ? mark.chapterIndex : 0
      const startTime = mark && mark.chapterIndex === startCh ? mark.timeSec : 0
      loadAudiobookChapter(startCh, startTime, true)
      bookDialog.close()
      return
    }

    if (mark && mark.chapterIndex < chapters.length) {
      const resumeRow = document.createElement('button')
      resumeRow.type = 'button'
      resumeRow.className = 'chapter-btn'
      const resumeTitle = document.createElement('strong')
      resumeTitle.textContent = `Resume: ${mark.chapterTitle}`
      const resumeTime = document.createElement('small')
      resumeTime.textContent = formatClock(mark.timeSec)
      resumeRow.append(resumeTitle, resumeTime)
      resumeRow.addEventListener('click', () => {
        loadAudiobookChapter(mark.chapterIndex, mark.timeSec, true)
        bookDialog.close()
      })
      abChapterList.append(resumeRow)
    }

    for (const ch of chapters) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'chapter-btn'
      const label = document.createElement('span')
      label.textContent = `${ch.index + 1}. ${ch.title}`
      const meta = document.createElement('small')
      meta.textContent = ch.durationSec > 0 ? formatClock(ch.durationSec) : 'MP3'
      btn.append(label, meta)
      btn.addEventListener('click', () => {
        loadAudiobookChapter(ch.index, 0, true)
        bookDialog.close()
      })
      abChapterList.append(btn)
    }
  } catch {
    abSelectedTitle.textContent = `Could not reach Archive.org for "${book.title}".`
  }
}

function renderAudiobookCards(books: readonly AudiobookEntry[]): void {
  abList.innerHTML = ''
  if (books.length === 0) {
    abStatus.textContent = 'No matching audiobooks found. Try another title or author.'
    return
  }
  for (const book of books) {
    const card = document.createElement('button')
    card.type = 'button'
    card.className = 'ab-card'
    const mark = loadBookmark(book.id)

    const title = document.createElement('strong')
    title.textContent = book.title
    const author = document.createElement('span')
    author.textContent = book.author
    const foot = document.createElement('div')
    foot.className = 'ab-foot'
    const rt = document.createElement('span')
    rt.textContent = book.runtimeLabel
    foot.append(rt)
    if (mark) {
      const badge = document.createElement('span')
      badge.className = 'ab-resume-pill'
      badge.textContent = `Ch.${mark.chapterIndex + 1} · ${formatClock(mark.timeSec)}`
      foot.append(badge)
    }
    card.append(title, author, foot)
    card.addEventListener('click', () => {
      void openAudiobook(book, false)
    })
    abList.append(card)
  }
}

function restartTextMode(
  newStory?: StoryId,
  title?: string,
  text?: string,
  chapterIdx = 0,
  nextMode?: PlayMode,
): void {
  audioPlayer.stop()
  narrator.cancel()
  activeAudiobook = null
  activeAudioChapters = []
  pairedTextRaw = ''
  pairedBaseCues = []
  syncOffsetSec = 0

  if (state.bestScore > (bestByMode.get(state.mode) ?? 0)) {
    bestByMode.set(state.mode, state.bestScore)
  }
  const targetMode = nextMode ?? state.mode

  if (newStory) activeStory = newStory
  if (title !== undefined) customLoadedTitle = title
  if (text !== undefined) {
    customLoadedText = text
    textChapters = splitIntoChapters(text, 750)
    activeTextChapterIdx = Math.max(0, Math.min(textChapters.length - 1, chapterIdx))
  } else if (newStory && newStory !== 'library' && newStory !== 'custom') {
    textChapters = []
    activeTextChapterIdx = 0
  }

  const chapterText = textChapters.length > 0
    ? (textChapters[activeTextChapterIdx]?.text ?? customLoadedText)
    : (activeStory === 'library' || activeStory === 'custom' ? customLoadedText : undefined)
  const displayTitle = textChapters.length > 1
    ? `${customLoadedTitle} · ${textChapters[activeTextChapterIdx]!.title}`
    : customLoadedTitle

  state = createInitialState({
    hero: state.hero,
    mode: targetMode,
    storyId: activeStory,
    customTitle: displayTitle,
    customText: chapterText,
    bestScore: bestByMode.get(targetMode) ?? 0,
    usePhrases: true,
    autoJump: state.autoJump,
  })
  trailHistory.length = 0

  narrator.setScript(splitIntoSentences(chapterText ?? ''), 0)
  if (textChapters.length > 1) populateChapterSelectForText()

  syncUrl()
  syncControls()
  syncPlayerDock()
  syncHud()
  statusEl.textContent = `${state.storyTitle} ready.`
}

function pairTextWithCurrentAudiobook(rawText: string, label: string): void {
  if (!activeAudiobook) return
  pairedTextRaw = rawText
  const dur = audioPlayer.duration || activeAudioChapters[activeAudioChapterIdx]?.durationSec || 600
  syncOffsetSec = 0
  rebuildAudioCues(dur)
  syncPlayerDock()
  syncHud()
  statusEl.textContent = `Paired "${label}" with ${activeAudiobook.title}. Use Sync −2s/+2s to fine-tune.`
}

// Library tabs
function switchLibTab(tab: 'audio' | 'text' | 'settings'): void {
  bookDialog.querySelectorAll<HTMLButtonElement>('.lib-tab').forEach((btn) => {
    btn.setAttribute('aria-selected', String(btn.dataset.tab === tab))
  })
  document.querySelector<HTMLElement>('#tab-audio')!.hidden = tab !== 'audio'
  document.querySelector<HTMLElement>('#tab-text')!.hidden = tab !== 'text'
  document.querySelector<HTMLElement>('#tab-settings')!.hidden = tab !== 'settings'
}

bookDialog.querySelectorAll<HTMLButtonElement>('.lib-tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    switchLibTab(btn.dataset.tab as 'audio' | 'text' | 'settings')
  })
})

function openLibrary(tab: 'audio' | 'text' | 'settings' = 'audio'): void {
  abChapterBox.hidden = true
  abList.hidden = false
  renderAudiobookCards(CURATED_AUDIOBOOKS)
  switchLibTab(tab)
  syncControls()
  ask(bookDialog)
}

// Archive.org Audiobook Search
async function runAudioSearch(): Promise<void> {
  const q = abQuery.value.trim()
  abChapterBox.hidden = true
  abList.hidden = false
  if (!q) {
    abStatus.textContent = '12 curated classics ready to stream — zero downloads, no API key.'
    renderAudiobookCards(CURATED_AUDIOBOOKS)
    return
  }
  abStatus.textContent = `Searching Archive.org audiobooks for "${q}"...`
  abList.innerHTML = ''
  try {
    const hits = await searchAudiobooks(q)
    abStatus.textContent = hits.length > 0
      ? `Found ${hits.length} human-read audiobooks. Click any title to browse chapters:`
      : `No audiobooks matched "${q}".`
    renderAudiobookCards(hits)
  } catch {
    abStatus.textContent = 'Archive.org search unavailable right now. Pick a curated classic or try Full Text.'
    renderAudiobookCards(CURATED_AUDIOBOOKS)
  }
}

abSearchBtn.addEventListener('click', () => { void runAudioSearch() })
abQuery.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); void runAudioSearch() }
})
abBackListBtn.addEventListener('click', () => {
  abChapterBox.hidden = true
  abList.hidden = false
})

// Wikisource Full-Text Search
async function runWikisourceSearch(): Promise<void> {
  const q = wsQuery.value.trim()
  if (!q) return
  wsStatus.textContent = `Searching Wikisource for "${q}"...`
  wsResults.innerHTML = ''
  try {
    const hits = await searchWikisource(q)
    if (hits.length === 0) {
      wsStatus.textContent = `No matches for "${q}". Try adding a chapter number.`
      return
    }
    wsStatus.textContent = activeAudiobook
      ? `Tap any page to pair read-along phrases with "${activeAudiobook.title}":`
      : `Found ${hits.length} public-domain pages. Tap any one to play:`
    for (const hit of hits) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'library-result-btn'
      const span = document.createElement('span')
      const strong = document.createElement('strong')
      strong.textContent = hit.title
      const small = document.createElement('small')
      small.textContent = hit.snippet.slice(0, 72)
      span.append(strong, document.createElement('br'), small)
      const sz = document.createElement('small')
      sz.textContent = `${Math.max(1, Math.round(hit.size / 1000))} KB`
      btn.append(span, sz)
      btn.addEventListener('click', () => {
        wsStatus.textContent = `Loading "${hit.title}"...`
        void (async () => {
          try {
            const text = await fetchWikisourcePage(hit.title)
            if (activeAudiobook) {
              pairTextWithCurrentAudiobook(text, hit.title)
            } else {
              restartTextMode('library', hit.title, text, 0)
            }
            bookDialog.close()
          } catch {
            wsStatus.textContent = `Could not load "${hit.title}".`
          }
        })()
      })
      wsResults.append(btn)
    }
  } catch {
    wsStatus.textContent = 'Wikisource unavailable right now. Use built-in classics or paste text below.'
  }
}

wsSearchBtn.addEventListener('click', () => { void runWikisourceSearch() })
wsQuery.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); void runWikisourceSearch() }
})

// Local file drop / upload (.txt / .md / cue .json)
async function handleUploadedFile(file: File): Promise<void> {
  const content = await file.text()
  const baseName = file.name.replace(/\.(txt|md|json)$/i, '')
  if (file.name.toLowerCase().endsWith('.json')) {
    try {
      const cues = parseCueTrack(JSON.parse(content))
      if (!cues) {
        statusEl.textContent = 'Invalid cue JSON. Expected [[startSec, endSec, "phrase"], ...].'
        return
      }
      if (activeAudiobook) {
        pairedBaseCues = cues
        pairedTextRaw = ''
        syncOffsetSec = 0
        state.cues = cues
        state.words = cues.map((c) => c.text)
        state.timeSynced = true
        syncPlatformsToClock(state, audioPlayer.currentTime, true)
        statusEl.textContent = `Loaded exact cue track (${cues.length} phrases)!`
        bookDialog.close()
        return
      }
    } catch {
      statusEl.textContent = 'Could not parse JSON cue file.'
      return
    }
  }
  if (activeAudiobook) {
    pairTextWithCurrentAudiobook(content, baseName)
  } else {
    restartTextMode('custom', baseName, content, 0)
  }
  bookDialog.close()
}

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0]
  if (file) void handleUploadedFile(file)
  fileInput.value = ''
})
fileDrop.addEventListener('dragover', (e) => {
  e.preventDefault()
  fileDrop.classList.add('drag-over')
})
fileDrop.addEventListener('dragleave', () => fileDrop.classList.remove('drag-over'))
fileDrop.addEventListener('drop', (e) => {
  e.preventDefault()
  fileDrop.classList.remove('drag-over')
  const file = e.dataTransfer?.files?.[0]
  if (file) void handleUploadedFile(file)
})

// Built-in stories & pasted text
bookDialog.querySelectorAll<HTMLButtonElement>('[data-story]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const id = btn.dataset.story as StoryId
    restartTextMode(id)
    bookDialog.close()
  })
})
applyCustomBtn.addEventListener('click', () => {
  if (!customText.value.trim()) return
  restartTextMode('custom', 'Custom Book', customText.value, 0)
  bookDialog.close()
})
wsPairCustomBtn.addEventListener('click', () => {
  if (!customText.value.trim()) return
  pairTextWithCurrentAudiobook(customText.value, 'Pasted Read-Along')
  bookDialog.close()
})

// Controls & Player dock wiring
function togglePlayPause(): void {
  const isAudio = activeAudiobook !== null && activeAudioChapters.length > 0
  if (state.phase === 'title') {
    state = requestJump(state)
    if (isAudio) void audioPlayer.play()
    else if (ttsEnabled) narrator.start()
  } else if (state.phase === 'playing') {
    togglePause(state)
    if (isAudio) audioPlayer.pause()
    else narrator.pause()
  } else if (state.phase === 'paused') {
    togglePause(state)
    if (isAudio) void audioPlayer.play()
    else if (ttsEnabled) narrator.start()
  } else if (state.phase === 'finished' && !isAudio && activeTextChapterIdx + 1 < textChapters.length) {
    restartTextMode('custom', customLoadedTitle, customLoadedText, activeTextChapterIdx + 1)
    state = requestJump(state)
  } else {
    restartCurrent()
  }
  syncPlayerDock()
  syncHud()
}

function restartCurrent(): void {
  if (activeAudiobook && activeAudioChapters.length > 0) {
    loadAudiobookChapter(activeAudioChapterIdx, 0, true)
  } else {
    restartTextMode(activeStory, customLoadedTitle || undefined, customLoadedText || undefined, activeTextChapterIdx)
  }
}

function triggerJump(): void {
  if (dialogOpen()) return
  if (state.phase === 'over' || state.phase === 'finished') {
    togglePlayPause()
    return
  }
  if (state.phase === 'paused') {
    togglePlayPause()
    return
  }
  const wasTitle = state.phase === 'title'
  state = requestJump(state)
  if (wasTitle) {
    if (activeAudiobook) void audioPlayer.play()
    else if (ttsEnabled) narrator.start()
  }
  sfx.jump()
  syncPlayerDock()
  syncHud()
}

startBtn.addEventListener('click', togglePlayPause)
playMainBtn.addEventListener('click', togglePlayPause)
bookBtn.addEventListener('click', () => openLibrary('audio'))
bookOpenBtn.addEventListener('click', () => openLibrary('audio'))
libCloseX.addEventListener('click', () => bookDialog.close())
resumeBtn.addEventListener('click', () => {
  const recent = getMostRecentBookmark()
  if (!recent) return
  const curated = CURATED_AUDIOBOOKS.find((b) => b.id === recent.bookId)
  void openAudiobook(
    curated ?? { id: recent.bookId, title: recent.title, author: recent.author, runtimeLabel: '' },
    true,
  )
})

prevChBtn.addEventListener('click', () => {
  if (activeAudiobook && activeAudioChapterIdx > 0) {
    loadAudiobookChapter(activeAudioChapterIdx - 1, 0, true)
  } else if (textChapters.length > 1 && activeTextChapterIdx > 0) {
    restartTextMode('custom', customLoadedTitle, customLoadedText, activeTextChapterIdx - 1)
  }
})
nextChBtn.addEventListener('click', () => {
  if (activeAudiobook && activeAudioChapterIdx + 1 < activeAudioChapters.length) {
    loadAudiobookChapter(activeAudioChapterIdx + 1, 0, true)
  } else if (textChapters.length > 1 && activeTextChapterIdx + 1 < textChapters.length) {
    restartTextMode('custom', customLoadedTitle, customLoadedText, activeTextChapterIdx + 1)
  }
})
back15Btn.addEventListener('click', () => { audioPlayer.skip(-15); syncPlayerDock() })
fwd30Btn.addEventListener('click', () => { audioPlayer.skip(30); syncPlayerDock() })

scrubEl.addEventListener('input', () => {
  isScrubbing = true
  const val = Number(scrubEl.value)
  if (activeAudiobook) timeCurEl.textContent = formatClock(val)
  else timeCurEl.textContent = String(Math.round(val))
})
scrubEl.addEventListener('change', () => {
  const val = Number(scrubEl.value)
  if (activeAudiobook) {
    audioPlayer.seek(val)
    syncPlatformsToClock(state, val)
  }
  isScrubbing = false
  syncPlayerDock()
})

rateSelect.addEventListener('change', () => {
  playbackRate = Number(rateSelect.value) || 1
  audioPlayer.setPlaybackRate(playbackRate)
  savePrefs({ playbackRate })
})
textRateSelect.addEventListener('change', () => {
  textReadRate = Number(textRateSelect.value) || 1
  narrator.configure({ rate: textReadRate })
})
chapterSelect.addEventListener('change', () => {
  const idx = Number(chapterSelect.value)
  if (!Number.isInteger(idx)) return
  if (activeAudiobook) loadAudiobookChapter(idx, 0, true)
  else if (textChapters.length > 1) restartTextMode('custom', customLoadedTitle, customLoadedText, idx)
})
syncMinusBtn.addEventListener('click', () => {
  syncOffsetSec -= 2
  state.cues = shiftCues(pairedBaseCues, syncOffsetSec)
  syncPlatformsToClock(state, audioPlayer.currentTime)
  syncPlayerDock()
})
syncPlusBtn.addEventListener('click', () => {
  syncOffsetSec += 2
  state.cues = shiftCues(pairedBaseCues, syncOffsetSec)
  syncPlatformsToClock(state, audioPlayer.currentTime)
  syncPlayerDock()
})
pairTextBtn.addEventListener('click', () => {
  if (activeAudiobook?.wikisourceHint) wsQuery.value = activeAudiobook.wikisourceHint
  else if (activeAudiobook) wsQuery.value = `${activeAudiobook.title} Chapter 1`
  openLibrary('text')
})
sleepSelect.addEventListener('change', () => {
  const v = sleepSelect.value
  audioPlayer.setSleepMinutes(v === 'chapter' ? 'chapter' : Number(v) || 0)
})

// Settings tab
optTheme.addEventListener('change', () => applyTheme(optTheme.value as SkyThemeId))
optCaptions.addEventListener('change', () => {
  showCaptions = optCaptions.checked
  savePrefs({ showCaptions })
})
optSfx.addEventListener('change', () => {
  sfxEnabled = optSfx.checked
  sfx.setEnabled(sfxEnabled)
  savePrefs({ sfxEnabled })
  syncControls()
})
optTts.addEventListener('change', () => {
  ttsEnabled = optTts.checked
  narrator.configure({ enabled: ttsEnabled })
  if (ttsEnabled && !activeAudiobook && state.phase === 'playing') narrator.start()
  savePrefs({ ttsEnabled })
  syncPlayerDock()
})
optVoice.addEventListener('change', () => {
  ttsVoice = optVoice.value
  narrator.configure({ voiceName: ttsVoice })
  savePrefs({ ttsVoice })
})

// Topbar & HUD controls
kittyBtn.addEventListener('click', () => { state.hero = 'kitty'; syncUrl(); syncControls() })
dogBtn.addEventListener('click', () => { state.hero = 'dog'; syncUrl(); syncControls() })
modeToggle.addEventListener('click', () => {
  const nextMode: PlayMode = state.mode === 'read' ? 'run' : 'read'
  if (state.timeSynced) {
    state.mode = nextMode
    syncUrl()
    syncControls()
    syncHud()
    return
  }
  const keepPlaying = state.phase === 'playing'
  restartTextMode(undefined, undefined, undefined, activeTextChapterIdx, nextMode)
  if (keepPlaying) {
    state.phase = 'playing'
    syncHud()
  }
})
autoJumpBtn.addEventListener('click', () => {
  state.autoJump = !state.autoJump
  savePrefs({ autoJump: state.autoJump })
  syncControls()
})
sfxBtn.addEventListener('click', () => {
  sfxEnabled = !sfxEnabled
  sfx.setEnabled(sfxEnabled)
  savePrefs({ sfxEnabled })
  syncControls()
})
themeBtn.addEventListener('click', () => {
  const next = SKY_THEME_ORDER[(SKY_THEME_ORDER.indexOf(themeId) + 1) % SKY_THEME_ORDER.length]!
  applyTheme(next)
})
pauseBtn.addEventListener('click', togglePlayPause)
restartBtn.addEventListener('click', () => {
  if (state.phase === 'title') return
  ask(restartDialog)
})
restartDialog.addEventListener('close', () => {
  if (restartDialog.returnValue === 'restart') restartCurrent()
})

// Keyboard & Pointer controls
window.addEventListener('keydown', (e) => {
  if (dialogOpen()) return
  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
    e.preventDefault()
    triggerJump()
  } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
    setFastDrop(state, true)
  } else if (e.code === 'KeyP') {
    togglePlayPause()
  } else if (e.code === 'KeyB') {
    openLibrary('audio')
  } else if (e.code === 'KeyA') {
    state.autoJump = !state.autoJump
    savePrefs({ autoJump: state.autoJump })
    syncControls()
  } else if (e.code === 'KeyM') {
    sfxEnabled = !sfxEnabled
    sfx.setEnabled(sfxEnabled)
    savePrefs({ sfxEnabled })
    syncControls()
  } else if (e.key === '[' && activeAudiobook) {
    audioPlayer.skip(-15)
    syncPlayerDock()
  } else if (e.key === ']' && activeAudiobook) {
    audioPlayer.skip(30)
    syncPlayerDock()
  }
})
window.addEventListener('keyup', (e) => {
  if (e.code === 'ArrowDown' || e.code === 'KeyS') setFastDrop(state, false)
})

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault()
  canvas.focus()
  triggerJump()
})

// Main loop (audio.currentTime is master clock in Audiobook mode!)
let lastTime = performance.now()
let lastUiSync = 0
function loop(now: number): void {
  const dt = (now - lastTime) / 1000
  lastTime = now

  const snap = audioPlayer.sample()
  const isAudio = activeAudiobook !== null && activeAudioChapters.length > 0

  if (isAudio && snap.duration > 0 && state.cues.length > 0) {
    const lastCue = state.cues[state.cues.length - 1]!
    if (Math.abs(lastCue.endSec - snap.duration) > 15 && pairedBaseCues.length === 0) {
      rebuildAudioCues(snap.duration)
    }
  }

  if (!dialogOpen()) {
    const externalClock = isAudio ? snap.currentTime : undefined
    const pauseForBuffer = isAudio && state.phase === 'playing' && snap.status === 'loading'
    if (!pauseForBuffer) {
      const events = stepGame(state, dt, externalClock)
      if (state.phase === 'playing') {
        trailHistory.push({ x: state.playerX + 4, y: state.playerY + 4 })
        for (const pt of trailHistory) pt.x -= state.speed * Math.min(0.05, dt)
        if (trailHistory.length > 28) trailHistory.shift()
      }
      if (events.doubleJumped) sfx.doubleJump()
      if (events.landed) sfx.land()
      if (events.starCollected) sfx.star(state.combo)
      if (events.fell) sfx.bounce()
      if (events.finished) sfx.finish()
      if (state.bestScore > (bestByMode.get(state.mode) ?? 0)) {
        bestByMode.set(state.mode, state.bestScore)
      }
      if (state.bestScore > prefs.bestScore) {
        prefs.bestScore = state.bestScore
        savePrefs({ bestScore: state.bestScore })
      }
      if (events.spokenWords.length || events.landed || events.starCollected || events.fell || events.finished) {
        syncHud()
      }
    }
  }

  if (isAudio && now - lastBookmarkSaveAt > 5000 && snap.currentTime > 3) {
    lastBookmarkSaveAt = now
    saveBookmark({
      bookId: activeAudiobook!.id,
      title: activeAudiobook!.title,
      author: activeAudiobook!.author,
      chapterIndex: activeAudioChapterIdx,
      chapterTitle: activeAudioChapters[activeAudioChapterIdx]?.title ?? `Chapter ${activeAudioChapterIdx + 1}`,
      timeSec: snap.currentTime,
      durationSec: snap.duration || activeAudioChapters[activeAudioChapterIdx]?.durationSec || 0,
      syncOffsetSec,
      updatedAt: Date.now(),
    })
  }

  if (now - lastUiSync > 250) {
    lastUiSync = now
    syncPlayerDock()
    if (isAudio) syncHud()
  }

  renderFrame(ctx, state, {
    themeId,
    energy: snap.energy,
    bands: snap.bands,
    showCaptions,
    isAudiobook: isAudio,
    chapterTitle: isAudio
      ? (activeAudioChapters[activeAudioChapterIdx]?.title ?? activeAudiobook!.title)
      : state.storyTitle,
    audioStatus: snap.status === 'playing' ? 'LIVE AUDIO' : snap.status === 'loading' ? 'BUFFERING' : 'PAUSED',
    syncLabel: isAudio
      ? (pairedBaseCues.length > 0 ? `SYNC ${syncOffsetSec >= 0 ? '+' : ''}${syncOffsetSec}s` : 'AUDIO CLOCK')
      : '',
    trailHistory,
  })

  requestAnimationFrame(loop)
}

// Initial boot
applyTheme(themeId)
syncControls()
syncPlayerDock()
syncHud()
requestAnimationFrame(loop)
