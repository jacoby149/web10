import { ask, dialogOpen } from '../../shared/play'
import { registerShareProvider } from '../../shared/share'
import { AudiobookPlayer, SfxEngine } from './audio'
import {
  CURATED_AUDIOBOOKS,
  SKY_THEME_ORDER,
  fetchAudiobookChapters,
  searchAudiobooks,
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
  updateCuesPreservingProgress,
  type DiggityState,
  type HeroSkin,
  type PlayMode,
} from './engine'
import { renderFrame } from './renderer'
import {
  getMostRecentBookmark,
  loadBookmark,
  loadPrefs,
  saveBookmark,
  savePrefs,
} from './storage'
import { buildBeatCues, formatClock } from './sync'
import { BackgroundSyncEngine, type SyncBadgeState } from './transcribe'
import { DAY_CYCLE_SECONDS } from './worldArt'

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
const quickPicksEl = document.querySelector<HTMLElement>('#diggity-quick-picks')!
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
const syncPillEl = document.querySelector<HTMLElement>('#p-sync-pill')!
const rateSelect = document.querySelector<HTMLSelectElement>('#p-rate')!
const chapterSelect = document.querySelector<HTMLSelectElement>('#p-chapters')!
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
const fileDrop = document.querySelector<HTMLElement>('#file-drop')!
const fileInput = document.querySelector<HTMLInputElement>('#file-input')!
const optTheme = document.querySelector<HTMLSelectElement>('#opt-theme')!
const optCaptions = document.querySelector<HTMLInputElement>('#opt-captions')!
const optSfx = document.querySelector<HTMLInputElement>('#opt-sfx')!

// HiDPI canvas setup
function configureCanvas(): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = WORLD_W * dpr
  canvas.height = WORLD_H * dpr
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
}
configureCanvas()
window.addEventListener('resize', configureCanvas)

// Preferences & URL state
const prefs = loadPrefs()
const params = new URLSearchParams(location.search)
const initialHero: HeroSkin = params.get('hero') === 'dog' ? 'dog' : 'kitty'
const initialMode: PlayMode = params.get('mode') === 'run' ? 'run' : 'read'
const initialBookId = params.get('book')?.trim() || ''
const initialBookCh = Math.max(1, Number.parseInt(params.get('ch') ?? '1', 10) || 1)
const deepLinkBook = initialBookId ? CURATED_AUDIOBOOKS.find((b) => b.id === initialBookId) ?? null : null

registerShareProvider(() => {
  const book = activeAudiobook ?? deepLinkBook
  const chNum = activeAudiobook ? activeAudioChapterIdx + 1 : initialBookCh
  const chTitle = activeAudioChapters[activeAudioChapterIdx]?.title
  const url = new URL(location.pathname, location.origin)
  if (book && !activeIsLocalFile) {
    url.searchParams.set('book', book.id)
    if (chNum > 1) url.searchParams.set('ch', String(chNum))
  }
  const hasBook = Boolean(book)
  const bookLine = hasBook
    ? `${book!.title}${book!.author && book!.author !== 'Local audio' ? ` by ${book!.author}` : ''}${chTitle ? ` (${chTitle})` : chNum > 1 ? ` (Ch. ${chNum})` : ''}`
    : ''
  return {
    title: hasBook ? `${book!.title} · Diggity Run` : 'Diggity Run',
    description: hasBook
      ? `${chTitle ? `${chTitle} · ` : `Chapter ${chNum} · `}Listen & play along on Diggity Run.`
      : 'Stream real human-narrated audiobooks while hopping across a skyline.',
    url: url.href,
    text: hasBook
      ? `Listening to ${bookLine} in Diggity Run!`
      : 'Listening to audiobooks and hopping across the skyline in Diggity Run!',
    liveLabel: 'Current scene',
  }
})
const themeParam = params.get('theme') as SkyThemeId | null
let themeId: SkyThemeId =
  themeParam && SKY_THEME_ORDER.includes(themeParam) ? themeParam : prefs.theme
let sfxEnabled = prefs.sfxEnabled
let showCaptions = prefs.showCaptions
let playbackRate = prefs.playbackRate

// Active audiobook & silent background alignment state
let activeAudiobook: AudiobookEntry | null = null
let activeAudioChapters: AudiobookChapter[] = []
let activeAudioChapterIdx = 0
let activeIsLocalFile = false
let openBookSeq = 0
let syncBadge: SyncBadgeState = 'idle'
let hasRealCues = false
let isScrubbing = false
let lastBookmarkSaveAt = 0
// Start in Golden Hour (~16:20) so listeners experience Sunset → Lantern Twilight → Aurora Midnight quickly!
let worldCycleSec = DAY_CYCLE_SECONDS * 0.43
const bestByMode = new Map<PlayMode, number>()

const sfx = new SfxEngine()
sfx.setEnabled(sfxEnabled)

const syncEngine = new BackgroundSyncEngine()

const audioPlayer = new AudiobookPlayer({
  onStateChange: () => {
    syncPlayerDock()
    syncControls()
  },
  onChapterEnd: () => {
    if (activeAudiobook && activeAudioChapterIdx + 1 < activeAudioChapters.length) {
      loadAudiobookChapter(activeAudioChapterIdx + 1, 0, true, activeIsLocalFile)
    } else {
      state.phase = 'finished'
      sfx.finish()
      syncHud()
    }
  },
})

let state: DiggityState = createInitialState({
  hero: initialHero,
  mode: initialMode,
  storyId: 'audiobook',
  customTitle: 'Diggity Run',
  bestScore: prefs.bestScore,
  cues: buildBeatCues(120, 2.2),
  timeSynced: true,
  autoJump: prefs.autoJump,
})
const trailHistory: Array<{ x: number; y: number }> = []

function hasLoadedAudio(): boolean {
  return activeAudiobook !== null && activeAudioChapters.length > 0
}

function applyTheme(next: SkyThemeId): void {
  themeId = next
  document.body.dataset.theme = next
  optTheme.value = next
  savePrefs({ theme: next })
  syncUrl()
}

function syncUrl(): void {
  const url = new URL(location.href)
  url.searchParams.set('hero', state.hero)
  url.searchParams.set('mode', state.mode)
  url.searchParams.set('theme', themeId)
  if (activeAudiobook && !activeIsLocalFile) {
    url.searchParams.set('book', activeAudiobook.id)
    url.searchParams.set('ch', String(activeAudioChapterIdx + 1))
  } else {
    url.searchParams.delete('book')
    url.searchParams.delete('ch')
  }
  history.replaceState(null, '', url)
}

function syncControls(): void {
  kittyBtn.setAttribute('aria-pressed', String(state.hero === 'kitty'))
  dogBtn.setAttribute('aria-pressed', String(state.hero === 'dog'))
  modeToggle.setAttribute('aria-pressed', String(state.mode === 'read'))
  modeToggle.textContent = state.mode === 'read' ? 'Read Mode' : 'Run Mode'
  autoJumpBtn.setAttribute('aria-pressed', String(state.autoJump))
  sfxBtn.setAttribute('aria-pressed', String(sfxEnabled))
  sfxBtn.setAttribute('aria-label', sfxEnabled ? 'Sound effects on' : 'Sound effects off')
  optSfx.checked = sfxEnabled
  optCaptions.checked = showCaptions
  rateSelect.value = String(playbackRate)
}

function renderSyncPill(): void {
  if (!hasLoadedAudio() || syncBadge === 'idle') {
    syncPillEl.hidden = true
    return
  }
  syncPillEl.hidden = false
  syncPillEl.dataset.state = syncBadge
  if (syncBadge === 'synced') syncPillEl.textContent = 'Synced'
  else if (syncBadge === 'syncing') syncPillEl.textContent = 'Syncing…'
  else if (syncBadge === 'preparing') syncPillEl.textContent = 'Preparing sync…'
  else if (syncBadge === 'estimated') syncPillEl.textContent = 'Text ready'
  else syncPillEl.textContent = 'Live audio'
}

function syncPlayerDock(): void {
  const isAudio = hasLoadedAudio()
  renderSyncPill()

  if (isAudio) {
    const ch = activeAudioChapters[activeAudioChapterIdx]!
    const snap = audioPlayer.sample()
    const dur = snap.duration || ch.durationSec || 0
    playerBadge.textContent = activeIsLocalFile ? 'LOCAL AUDIO' : 'AUDIOBOOK'
    playerTitle.textContent = activeAudiobook!.title
    const sleepNote = snap.sleepEndOfChapter
      ? ' · Sleep: ch. end'
      : snap.sleepRemainingSec
        ? ` · Sleep ${formatClock(snap.sleepRemainingSec)}`
        : ''
    const statusNote = snap.status === 'loading'
      ? ' · Buffering…'
      : snap.status === 'error'
        ? ' · Stream error'
        : ''
    playerSub.textContent = `${ch.title}${sleepNote}${statusNote}`

    prevChBtn.disabled = activeAudioChapterIdx <= 0
    nextChBtn.disabled = activeAudioChapterIdx >= activeAudioChapters.length - 1
    back15Btn.disabled = false
    fwd30Btn.disabled = false
    scrubEl.disabled = false
    playMainBtn.textContent = snap.status === 'playing' ? 'Pause' : snap.status === 'loading' ? '...' : snap.status === 'error' ? 'Retry' : 'Play'

    chapterSelect.hidden = activeAudioChapters.length <= 1
    sleepSelect.hidden = false
    if (!snap.sleepEndOfChapter && snap.sleepRemainingSec === null) sleepSelect.value = '0'

    if (!isScrubbing) {
      scrubEl.max = String(Math.max(1, dur))
      scrubEl.value = String(Math.min(Math.max(1, dur), snap.currentTime))
      timeCurEl.textContent = formatClock(snap.currentTime)
      timeDurEl.textContent = formatClock(dur)
    }
  } else {
    playerBadge.textContent = 'AUDIOBOOK'
    playerTitle.textContent = 'Pick an audiobook'
    playerSub.textContent = 'Human narration · auto-synced in the background'
    prevChBtn.disabled = true
    nextChBtn.disabled = true
    back15Btn.disabled = true
    fwd30Btn.disabled = true
    scrubEl.disabled = true
    playMainBtn.textContent = 'Play'
    chapterSelect.hidden = true
    sleepSelect.hidden = true
    timeCurEl.textContent = '0:00'
    timeDurEl.textContent = '0:00'
    scrubEl.value = '0'
  }
}

function renderQuickPicks(): void {
  quickPicksEl.innerHTML = ''
  if (hasLoadedAudio()) {
    quickPicksEl.hidden = true
    return
  }
  quickPicksEl.hidden = false
  for (const book of CURATED_AUDIOBOOKS.slice(0, 4)) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'quick-pick'
    btn.textContent = book.title
    btn.addEventListener('click', () => {
      void openAudiobook(book, true)
    })
    quickPicksEl.append(btn)
  }
}

function syncHud(): void {
  scoreEl.textContent = String(state.score)
  comboEl.textContent = `${state.combo}x`
  const isAudio = hasLoadedAudio()

  if (isAudio) {
    const dur = audioPlayer.duration || activeAudioChapters[activeAudioChapterIdx]?.durationSec || 1
    const pct = Math.min(100, Math.round((audioPlayer.currentTime / Math.max(1, dur)) * 100))
    wordsEl.textContent = `${pct}%`
    progressEl.style.width = `${pct}%`
    livesEl.textContent = '∞'
  } else {
    wordsEl.textContent = '0%'
    progressEl.style.width = '0%'
    livesEl.textContent = '∞'
  }

  const recent = getMostRecentBookmark()
  resumeBtn.hidden = !(state.phase === 'title' && !isAudio && recent)
  if (!resumeBtn.hidden && recent) {
    resumeBtn.textContent = `Resume ${recent.title.slice(0, 20)}`
  }

  if (state.phase === 'title') {
    overlay.hidden = false
    overlayTitle.textContent = 'Diggity Run'
    if (isAudio) {
      overlaySub.textContent = `${activeAudiobook!.title} · ${activeAudioChapters[activeAudioChapterIdx]!.title}`
      startBtn.textContent = 'Play'
      bookBtn.hidden = false
    } else if (deepLinkBook) {
      overlaySub.textContent = `${deepLinkBook.title} · Chapter ${initialBookCh} ready to stream & auto-sync.`
      startBtn.textContent = `Play ${deepLinkBook.title.split(' ').slice(0, 3).join(' ')}`
      bookBtn.hidden = false
    } else {
      overlaySub.textContent = 'Real human-narrated audiobooks across the skyline. Words sync automatically while you listen.'
      startBtn.textContent = 'Choose Audiobook'
      bookBtn.hidden = true
    }
    quickPicksEl.hidden = isAudio
  } else if (state.phase === 'paused') {
    overlay.hidden = false
    overlayTitle.textContent = 'Paused'
    overlaySub.textContent = 'Press P or tap Resume to keep listening.'
    startBtn.textContent = 'Resume'
    bookBtn.hidden = false
    quickPicksEl.hidden = true
  } else if (state.phase === 'finished') {
    overlay.hidden = false
    const hasNext = isAudio && activeAudioChapterIdx + 1 < activeAudioChapters.length
    overlayTitle.textContent = hasNext ? 'Chapter Complete!' : 'Book Complete!'
    overlaySub.textContent = `Score ${state.score} · Best streak ${state.maxCombo}x`
    startBtn.textContent = hasNext ? 'Next chapter' : 'Pick another book'
    bookBtn.hidden = false
    quickPicksEl.hidden = true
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

function startBackgroundSyncForChapter(ch: AudiobookChapter, startSec: number): void {
  if (!activeAudiobook) return
  syncBadge = 'preparing'
  renderSyncPill()

  void syncEngine.start({
    book: activeAudiobook,
    chapter: ch,
    chapterIndex: activeAudioChapterIdx,
    durationSec: ch.durationSec,
    startSec,
    getTimeSec: () => audioPlayer.currentTime,
    isLocalFile: activeIsLocalFile,
    onUpdate: (update) => {
      syncBadge = update.badge
      if (update.cues.length > 0 && update.source !== 'beat') {
        hasRealCues = true
        updateCuesPreservingProgress(state, update.cues, audioPlayer.currentTime)
      }
      renderSyncPill()
    },
  })
}

function loadAudiobookChapter(
  chapterIdx: number,
  startSec = 0,
  autoPlay = true,
  isLocalFile = false,
  targetBook?: AudiobookEntry,
  targetChapters?: AudiobookChapter[],
): void {
  const nextBook = targetBook ?? activeAudiobook
  const nextChapters = targetChapters ?? activeAudioChapters
  if (!nextBook || !nextChapters[chapterIdx]) return
  if (nextBook.suggestedTheme && !params.get('theme') && nextBook.id !== activeAudiobook?.id) {
    applyTheme(nextBook.suggestedTheme)
  }
  activeAudiobook = nextBook
  activeAudioChapters = nextChapters
  syncEngine.cancel()
  activeAudioChapterIdx = chapterIdx
  activeIsLocalFile = isLocalFile
  hasRealCues = false
  syncBadge = 'preparing'

  const ch = activeAudioChapters[chapterIdx]!
  console.log('[diggity] loading chapter', {
    bookId: activeAudiobook.id,
    chapterIndex: chapterIdx,
    title: ch.title,
    startSec,
    isLocalFile,
  })
  const dur = ch.durationSec > 0 ? ch.durationSec : 1800
  const cues = buildBeatCues(dur, 2.05)

  state = createInitialState({
    hero: state.hero,
    mode: state.mode,
    storyId: 'audiobook',
    customTitle: `${activeAudiobook.title} · ${ch.title}`,
    bestScore: Math.max(bestByMode.get(state.mode) ?? 0, prefs.bestScore),
    cues,
    timeSynced: true,
    autoJump: state.autoJump,
  })
  if (autoPlay) state.phase = 'playing'
  trailHistory.length = 0

  populateChapterSelectForAudio()
  audioPlayer.load(ch.url, { startSec, playbackRate, autoPlay, isObjectUrl: isLocalFile })
  syncUrl()
  syncControls()
  syncPlayerDock()
  syncHud()
  statusEl.textContent = `Loaded ${activeAudiobook.title}, ${ch.title}.`

  startBackgroundSyncForChapter(ch, startSec)
}

async function openAudiobook(book: AudiobookEntry, autoStart = false, forcedChapterIdx?: number): Promise<void> {
  const seq = ++openBookSeq
  abChapterBox.hidden = false
  abList.hidden = true
  abSelectedTitle.textContent = `${book.title} — loading chapters...`
  abChapterList.innerHTML = ''
  try {
    const chapters = await fetchAudiobookChapters(book.id)
    if (seq !== openBookSeq) return
    if (chapters.length === 0) {
      abSelectedTitle.textContent = `${book.title} — no MP3 chapters found`
      return
    }
    abSelectedTitle.textContent = `${book.title} (${chapters.length} chapters)`
    const mark = loadBookmark(book.id)

    if (autoStart) {
      const hasForced = typeof forcedChapterIdx === 'number' && forcedChapterIdx >= 0 && forcedChapterIdx < chapters.length
      const startCh = hasForced ? forcedChapterIdx : (mark && mark.chapterIndex < chapters.length ? mark.chapterIndex : 0)
      const startTime = !hasForced && mark && mark.chapterIndex === startCh ? mark.timeSec : 0
      loadAudiobookChapter(startCh, startTime, true, false, book, chapters)
      if (bookDialog.open) bookDialog.close()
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
        loadAudiobookChapter(mark.chapterIndex, mark.timeSec, true, false, book, chapters)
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
        loadAudiobookChapter(ch.index, 0, true, false, book, chapters)
        bookDialog.close()
      })
      abChapterList.append(btn)
    }
  } catch (err) {
    if (seq !== openBookSeq) return
    console.warn('[diggity] failed to load chapters', { bookId: book.id, err })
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

function openLibrary(): void {
  abChapterBox.hidden = true
  abList.hidden = false
  renderAudiobookCards(CURATED_AUDIOBOOKS)
  syncControls()
  ask(bookDialog)
}

async function runAudioSearch(): Promise<void> {
  const q = abQuery.value.trim()
  abChapterBox.hidden = true
  abList.hidden = false
  if (!q) {
    abStatus.textContent = '12 curated classics ready to play.'
    renderAudiobookCards(CURATED_AUDIOBOOKS)
    return
  }
  abStatus.textContent = `Searching Archive.org for "${q}"...`
  abList.innerHTML = ''
  try {
    const hits = await searchAudiobooks(q)
    abStatus.textContent = hits.length > 0
      ? `Found ${hits.length} human-narrated audiobooks:`
      : `No audiobooks matched "${q}".`
    renderAudiobookCards(hits)
  } catch {
    abStatus.textContent = 'Archive.org search unavailable right now. Pick a curated classic below.'
    renderAudiobookCards(CURATED_AUDIOBOOKS)
  }
}

function handleLocalAudioFile(file: File): void {
  openBookSeq++
  const title = file.name.replace(/\.[^.]+$/, '') || 'Local Audiobook'
  const url = URL.createObjectURL(file)
  const localBook: AudiobookEntry = {
    id: `local-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${file.size}`,
    title,
    author: 'Local audio',
    runtimeLabel: 'Local file',
  }
  const localChapters: AudiobookChapter[] = [{
    index: 0,
    title,
    filename: file.name,
    url,
    durationSec: 0,
    sizeBytes: file.size,
  }]
  loadAudiobookChapter(0, 0, true, true, localBook, localChapters)
  if (bookDialog.open) bookDialog.close()
}

// Library wiring
abSearchBtn.addEventListener('click', () => { void runAudioSearch() })
abQuery.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); void runAudioSearch() }
})
abBackListBtn.addEventListener('click', () => {
  abChapterBox.hidden = true
  abList.hidden = false
})
libCloseX.addEventListener('click', () => bookDialog.close())

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0]
  if (file) handleLocalAudioFile(file)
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
  if (file) handleLocalAudioFile(file)
})

// Settings inside collapsible footer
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

// Playback & gameplay controls
function togglePlayPause(): void {
  if (!hasLoadedAudio()) {
    if (deepLinkBook) {
      void openAudiobook(deepLinkBook, true, initialBookCh - 1)
      return
    }
    openLibrary()
    return
  }
  const audioStatus = audioPlayer.sample().status
  if (audioStatus === 'error') {
    state.phase = 'playing'
    audioPlayer.retry()
  } else if (state.phase === 'playing' && audioStatus === 'ended') {
    // The sleep timer stopped playback at the end of a chapter.
    const hasNext = activeAudioChapterIdx + 1 < activeAudioChapters.length
    loadAudiobookChapter(hasNext ? activeAudioChapterIdx + 1 : activeAudioChapterIdx, 0, true, activeIsLocalFile)
  } else if (state.phase === 'playing' && audioStatus === 'paused') {
    // The sleep timer or the browser stopped the audio, not the player.
    void audioPlayer.play()
  } else if (state.phase === 'title') {
    state = requestJump(state)
    void audioPlayer.play()
  } else if (state.phase === 'playing') {
    togglePause(state)
    audioPlayer.pause()
  } else if (state.phase === 'paused') {
    togglePause(state)
    void audioPlayer.play()
  } else if (state.phase === 'finished' && activeAudioChapterIdx + 1 < activeAudioChapters.length) {
    loadAudiobookChapter(activeAudioChapterIdx + 1, 0, true, activeIsLocalFile)
  } else {
    openLibrary()
  }
  syncPlayerDock()
  syncHud()
}

function restartCurrent(): void {
  if (hasLoadedAudio()) {
    loadAudiobookChapter(activeAudioChapterIdx, 0, true, activeIsLocalFile)
  }
}

function triggerJump(): void {
  if (dialogOpen()) return
  if (!hasLoadedAudio()) {
    openLibrary()
    return
  }
  if (state.phase === 'finished' || state.phase === 'paused') {
    togglePlayPause()
    return
  }
  const wasTitle = state.phase === 'title'
  state = requestJump(state)
  if (wasTitle) void audioPlayer.play()
  sfx.jump()
  syncPlayerDock()
  syncHud()
}

startBtn.addEventListener('click', togglePlayPause)
playMainBtn.addEventListener('click', togglePlayPause)
bookBtn.addEventListener('click', openLibrary)
bookOpenBtn.addEventListener('click', openLibrary)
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
  if (hasLoadedAudio() && activeAudioChapterIdx > 0) {
    loadAudiobookChapter(activeAudioChapterIdx - 1, 0, true, activeIsLocalFile)
  }
})
nextChBtn.addEventListener('click', () => {
  if (hasLoadedAudio() && activeAudioChapterIdx + 1 < activeAudioChapters.length) {
    loadAudiobookChapter(activeAudioChapterIdx + 1, 0, true, activeIsLocalFile)
  }
})
back15Btn.addEventListener('click', () => { audioPlayer.skip(-15); syncPlayerDock() })
fwd30Btn.addEventListener('click', () => { audioPlayer.skip(30); syncPlayerDock() })

scrubEl.addEventListener('input', () => {
  isScrubbing = true
  timeCurEl.textContent = formatClock(Number(scrubEl.value))
})
scrubEl.addEventListener('change', () => {
  const val = Number(scrubEl.value)
  if (hasLoadedAudio()) {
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
chapterSelect.addEventListener('change', () => {
  const idx = Number(chapterSelect.value)
  if (!Number.isInteger(idx) || !hasLoadedAudio()) return
  loadAudiobookChapter(idx, 0, true, activeIsLocalFile)
})
sleepSelect.addEventListener('change', () => {
  const v = sleepSelect.value
  audioPlayer.setSleepMinutes(v === 'chapter' ? 'chapter' : Number(v) || 0)
})

// Topbar & HUD chips
kittyBtn.addEventListener('click', () => { state.hero = 'kitty'; syncUrl(); syncControls() })
dogBtn.addEventListener('click', () => { state.hero = 'dog'; syncUrl(); syncControls() })
modeToggle.addEventListener('click', () => {
  const nextMode: PlayMode = state.mode === 'read' ? 'run' : 'read'
  state.mode = nextMode
  syncUrl()
  syncControls()
  syncHud()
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
  if (!hasLoadedAudio() || state.phase === 'title') return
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
    openLibrary()
  } else if (e.code === 'KeyA') {
    state.autoJump = !state.autoJump
    savePrefs({ autoJump: state.autoJump })
    syncControls()
  } else if (e.code === 'KeyM') {
    sfxEnabled = !sfxEnabled
    sfx.setEnabled(sfxEnabled)
    savePrefs({ sfxEnabled })
    syncControls()
  } else if (e.code === 'KeyT') {
    // Jump ahead through Dawn → Noon → Golden → Sunset → Twilight → Midnight anytime!
    worldCycleSec = (worldCycleSec + DAY_CYCLE_SECONDS / 6) % DAY_CYCLE_SECONDS
  } else if (e.key === '[' && hasLoadedAudio()) {
    audioPlayer.skip(-15)
    syncPlayerDock()
  } else if (e.key === ']' && hasLoadedAudio()) {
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

window.addEventListener('beforeunload', () => {
  syncEngine.dispose()
})

// Main loop (audio.currentTime is always the master clock)
let lastTime = performance.now()
let lastUiSync = 0
function loop(now: number): void {
  const dt = (now - lastTime) / 1000
  lastTime = now
  worldCycleSec = (worldCycleSec + Math.min(0.1, Math.max(0, dt))) % DAY_CYCLE_SECONDS

  const snap = audioPlayer.sample()
  const isAudio = hasLoadedAudio()

  // Keep ambient beat pads matched if HTMLAudioElement reports a more exact duration before cues arrive.
  if (isAudio && !hasRealCues && snap.duration > 0 && state.cues.length > 0) {
    const lastCue = state.cues[state.cues.length - 1]!
    if (Math.abs(lastCue.endSec - snap.duration) > 15) {
      updateCuesPreservingProgress(state, buildBeatCues(snap.duration, 2.05), snap.currentTime)
    }
  }

  if (!dialogOpen()) {
    const pauseForBuffer = isAudio && state.phase === 'playing' && snap.status === 'loading'
    if (!pauseForBuffer) {
      const prevY = state.playerY
      const events = stepGame(state, dt, isAudio ? snap.currentTime : undefined)
      if (events.fell || Math.abs(state.playerY - prevY) > 120) {
        // Never draw a vertical rainbow laser across the screen after a bounce/snap.
        trailHistory.length = 0
      } else if (state.phase === 'playing') {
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

  if (isAudio && !activeIsLocalFile && now - lastBookmarkSaveAt > 5000 && snap.currentTime > 3) {
    lastBookmarkSaveAt = now
    saveBookmark({
      bookId: activeAudiobook!.id,
      title: activeAudiobook!.title,
      author: activeAudiobook!.author,
      chapterIndex: activeAudioChapterIdx,
      chapterTitle: activeAudioChapters[activeAudioChapterIdx]?.title ?? `Chapter ${activeAudioChapterIdx + 1}`,
      timeSec: snap.currentTime,
      durationSec: snap.duration || activeAudioChapters[activeAudioChapterIdx]?.durationSec || 0,
      updatedAt: Date.now(),
    })
  }

  if (now - lastUiSync > 250) {
    lastUiSync = now
    syncPlayerDock()
    if (isAudio) syncHud()
  }

  const syncLabel = !isAudio
    ? ''
    : syncBadge === 'synced'
      ? 'SYNCED'
      : syncBadge === 'syncing'
        ? 'SYNCING'
        : syncBadge === 'estimated'
          ? 'TEXT READY'
          : 'AUDIO CLOCK'

  renderFrame(ctx, state, {
    themeId,
    worldPhase: worldCycleSec / DAY_CYCLE_SECONDS,
    energy: snap.energy,
    bands: snap.bands,
    showCaptions,
    isAudiobook: isAudio,
    chapterTitle: isAudio
      ? (activeAudioChapters[activeAudioChapterIdx]?.title ?? activeAudiobook!.title)
      : 'Diggity Run',
    audioStatus: !isAudio
      ? 'READY'
      : snap.status === 'playing'
        ? 'LIVE AUDIO'
        : snap.status === 'loading'
          ? 'BUFFERING'
          : 'PAUSED',
    syncLabel,
    trailHistory,
  })

  requestAnimationFrame(loop)
}

// Initial boot (zero remote network calls)
applyTheme(themeId)
renderQuickPicks()
syncControls()
syncPlayerDock()
syncHud()
requestAnimationFrame(loop)
