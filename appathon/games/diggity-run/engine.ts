import {
  buildWpmCues,
  cleanBookText,
  findActiveCueIndex,
  splitIntoPhrases,
  type PhraseCue,
} from './sync'

export type HeroSkin = 'kitty' | 'dog'
export type PlayMode = 'run' | 'read'
export type StoryId = 'shakespeare' | 'alice' | 'odyssey' | 'raven' | 'meditations' | 'custom' | 'library' | 'audiobook'
export type RunPhase = 'title' | 'playing' | 'paused' | 'over' | 'finished'

export interface StoryPreset {
  id: Exclude<StoryId, 'custom' | 'library' | 'audiobook'>
  title: string
  author: string
  text: string
}

export const STORIES: StoryPreset[] = [
  {
    id: 'alice',
    title: 'Down the Rabbit-Hole',
    author: 'Lewis Carroll',
    text: `Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do: once or twice she had peeped into the book her sister was reading, but it had no pictures or conversations in it, and what is the use of a book, thought Alice, without pictures or conversations?

So she was considering in her own mind, as well as she could, for the hot day made her feel very sleepy and stupid, whether the pleasure of making a daisy-chain would be worth the trouble of getting up and picking the daisies, when suddenly a White Rabbit with pink eyes ran close by her.

There was nothing so very remarkable in that; nor did Alice think it so very much out of the way to hear the Rabbit say to itself, Oh dear! Oh dear! I shall be late! But when the Rabbit actually took a watch out of its waistcoat-pocket, and looked at it, and then hurried on, Alice started to her feet, for it flashed across her mind that she had never before seen a rabbit with either a waistcoat-pocket, or a watch to take out of it, and burning with curiosity, she ran across the field after it, and fortunately was just in time to see it pop down a large rabbit-hole under the hedge.

In another moment down went Alice after it, never once considering how in the world she was to get out again.`,
  },
  {
    id: 'shakespeare',
    title: 'Hamlet & Sonnet',
    author: 'William Shakespeare',
    text: `To be, or not to be, that is the question: whether tis nobler in the mind to suffer the slings and arrows of outrageous fortune, or to take arms against a sea of troubles, and by opposing end them. To die, to sleep; no more; and by a sleep to say we end the heart-ache and the thousand natural shocks that flesh is heir to.

Shall I compare thee to a summers day? Thou art more lovely and more temperate: rough winds do shake the darling buds of May, and summers lease hath all too short a date. Sometime too hot the eye of heaven shines, and often is his gold complexion dimmed; and every fair from fair sometime declines, by chance or natures changing course untrimmed.

But thy eternal summer shall not fade, nor lose possession of that fair thou owest; nor shall death brag thou wanderest in his shade, when in eternal lines to time thou growest.`,
  },
  {
    id: 'odyssey',
    title: 'The Voyage',
    author: 'Homer',
    text: `Tell me, Muse, of the man of many turns, who wandered far and wide after he had sacked the sacred city of Troy. Many were the towns he saw and the minds he learned, and many were the woes he suffered in his heart upon the sea, striving to win his own life and bring his companions safely home.

Yet even so he could not save his comrades, hard as he strove; for through their own blind folly they perished, fools who devoured the cattle of Hyperion the Sun. Of these things, goddess, daughter of Zeus, beginning where thou wilt, tell thou even unto us.

Now all the rest, as many as fled from sheer destruction, were at home, and had escaped both war and sea; but him alone, longing for his wife and his return, the queenly nymph Calypso held in her hollow caves, desiring him to be her husband.`,
  },
  {
    id: 'raven',
    title: 'The Raven',
    author: 'Edgar Allan Poe',
    text: `Once upon a midnight dreary, while I pondered, weak and weary, over many a quaint and curious volume of forgotten lore, while I nodded, nearly napping, suddenly there came a tapping, as of some one gently rapping, rapping at my chamber door. Tis some visitor, I muttered, tapping at my chamber door, only this and nothing more.

Ah, distinctly I remember it was in the bleak December; and each separate dying ember wrought its ghost upon the floor. Eagerly I wished the morrow; vainly I had sought to borrow from my books surcease of sorrow, sorrow for the lost Lenore.

Open here I flung the shutter, when, with many a flirt and flutter, in there stepped a stately Raven of the saintly days of yore; perched upon a bust of Pallas just above my chamber door, perched, and sat, and nothing more.`,
  },
  {
    id: 'meditations',
    title: 'Meditations',
    author: 'Marcus Aurelius',
    text: `Begin the morning by saying to thyself, I shall meet with the busybody, the ungrateful, arrogant, deceitful, envious, unsocial. All these things happen to them by reason of their ignorance of what is good and evil.

But I who have seen the nature of the good that it is beautiful, and of the bad that it is ugly, can neither be injured by any of them, for no one can fix on me what is ugly, nor can I be angry with my kinsman, nor hate him.

Waste no more time arguing about what a good man should be. Be one. Very little is needed to make a happy life; it is all within yourself, in your way of thinking. When you arise in the morning, think of what a precious privilege it is to be alive, to breathe, to think, to enjoy, to love.`,
  },
]

export interface WordPlatform {
  index: number
  word: string
  x: number
  y: number
  width: number
  height: number
  tier: number
  visited: boolean
  hasStar: boolean
  starTaken: boolean
  startSec?: number
  endSec?: number
  sentenceEnd?: boolean
}

export interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  color: string
  life: number
  maxLife: number
}

export interface FloatingText {
  x: number
  y: number
  vy: number
  text: string
  color: string
  life: number
  maxLife: number
}

export interface ShootingStar {
  x: number
  y: number
  vx: number
  vy: number
  len: number
  life: number
  maxLife: number
}

export interface DiggityState {
  phase: RunPhase
  hero: HeroSkin
  mode: PlayMode
  storyId: StoryId
  storyTitle: string
  /** Phrase labels (or legacy single words) backing platforms & caption strip. */
  words: string[]
  /** Optional time-synced cues driving zero-drift audiobook playback. */
  cues: PhraseCue[]
  /** True when the master clock is an external `<audio>` element (`audio.currentTime`). */
  timeSynced: boolean
  /** Current timeline clock in seconds (driven by audio.currentTime when synced). */
  clockSec: number
  /** Horizontal scale when mapping cue seconds to pixels. */
  pxPerSec: number
  platforms: WordPlatform[]
  nextWordIndex: number
  currentWordIndex: number
  spokenWordIndex: number
  playerX: number
  playerY: number
  vy: number
  grounded: boolean
  jumpsLeft: number
  coyoteTimer: number
  jumpBufferTimer: number
  fastDropping: boolean
  autoJump: boolean
  speed: number
  baseSpeed: number
  score: number
  bestScore: number
  combo: number
  maxCombo: number
  stars: number
  lives: number
  scrollX: number
  animTime: number
  shakeTimer: number
  invulnTimer: number
  squashX: number
  squashY: number
  tiltDeg: number
  speechQueue: string[]
  particles: Particle[]
  popups: FloatingText[]
  shootingStars: ShootingStar[]
  nextShootingStarIn: number
  worldWidth: number
  worldHeight: number
}

export const WORLD_W = 960
export const WORLD_H = 540
export const PLAYER_W = 68
export const PLAYER_H = 44
export const PLAYER_ANCHOR_X = 200
export const GRAVITY = 1920
export const JUMP_VEL = -715
export const DOUBLE_JUMP_VEL = -635
export const COYOTE_TIME = 0.12
export const JUMP_BUFFER = 0.14
export const PLAT_H = 48
export const RAINBOW = ['#ff3b6b', '#ff8c2e', '#ffde3b', '#4ade80', '#38bdf8', '#a855f7']
export const TIER_Y = [WORLD_H - 132, WORLD_H - 192, WORLD_H - 252]

export function cleanLibraryText(raw: string): string {
  return cleanBookText(raw).replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Tokenize into single words (kept for backwards compatibility with existing callers/tests). */
export function tokenizeBook(raw: string): string[] {
  const cleaned = cleanLibraryText(raw)
  if (!cleaned) return ['One', 'diggity', 'kitty', 'reads', 'a', 'book', 'among', 'the', 'stars.']
  return cleaned.split(' ')
}

function deterministicStep(index: number): number {
  const s = Math.sin(index * 12.9898 + 78.233) * 43758.5453
  return s - Math.floor(s)
}

export function platformTierFor(index: number, seedLen: number, prevTier: number): number {
  if (index <= 1) return 0
  const r = deterministicStep(index + seedLen * 3)
  if (r < 0.28) return Math.max(0, prevTier - 1)
  if (r > 0.72) return Math.min(2, prevTier + 1)
  return prevTier
}

export function buildPlatform(
  index: number,
  word: string,
  prevEndX: number,
  prevTier: number,
  worldH = WORLD_H,
): WordPlatform {
  const r = deterministicStep(index + word.length * 3)
  const tier = platformTierFor(index, word.length, prevTier)
  const tierY = [worldH - 132, worldH - 192, worldH - 252]
  const isAmbient = word.length === 0
  const wordW = isAmbient
    ? Math.round(160 + r * 70)
    : Math.min(310, Math.max(128, word.length * 10.5 + 52))
  const gap = index < 2 ? 12 : Math.round(34 + r * 42)
  const hasStar = index >= 2 && (index % 3 === 0 || tier === 2)
  return {
    index,
    word,
    x: prevEndX + gap,
    y: tierY[tier]!,
    width: wordW,
    height: PLAT_H,
    tier,
    visited: false,
    hasStar,
    starTaken: false,
  }
}

export function createInitialState(opts?: {
  hero?: HeroSkin
  mode?: PlayMode
  storyId?: StoryId
  customTitle?: string
  customText?: string
  bestScore?: number
  usePhrases?: boolean
  cues?: PhraseCue[]
  timeSynced?: boolean
  autoJump?: boolean
}): DiggityState {
  const hero = opts?.hero ?? 'kitty'
  const mode = opts?.mode ?? 'run'
  const storyId = opts?.storyId ?? 'alice'
  const preset = STORIES.find((s) => s.id === storyId) ?? STORIES[0]!
  const usesCustom = (storyId === 'custom' || storyId === 'library') && Boolean(opts?.customText?.trim())
  const sourceText = usesCustom ? opts!.customText! : preset.text
  const storyTitle = usesCustom
    ? (opts?.customTitle?.trim() || (storyId === 'library' ? 'Library Book' : 'Custom Story'))
    : (storyId === 'audiobook' ? (opts?.customTitle?.trim() || 'Audiobook') : preset.title)

  const timeSynced = Boolean(opts?.timeSynced && opts?.cues && opts.cues.length > 0)
  const cues: PhraseCue[] = opts?.cues && opts.cues.length > 0
    ? opts.cues
    : opts?.usePhrases
      ? buildWpmCues(splitIntoPhrases(sourceText))
      : []

  const words = cues.length > 0
    ? cues.map((c) => c.text)
    : opts?.usePhrases
      ? splitIntoPhrases(sourceText).map((p) => p.text)
      : tokenizeBook(sourceText)

  const platforms: WordPlatform[] = []
  let prevTier = 0

  if (timeSynced) {
    // Populate initial window around t=0 cleanly via syncPlatformsToClock.
    const state: DiggityState = {
      phase: 'title',
      hero,
      mode,
      storyId,
      storyTitle,
      words,
      cues,
      timeSynced: true,
      clockSec: 0,
      pxPerSec: 185,
      platforms,
      nextWordIndex: 0,
      currentWordIndex: 0,
      spokenWordIndex: -1,
      playerX: PLAYER_ANCHOR_X,
      playerY: TIER_Y[0]! - PLAYER_H,
      vy: 0,
      grounded: true,
      jumpsLeft: 2,
      coyoteTimer: COYOTE_TIME,
      jumpBufferTimer: 0,
      fastDropping: false,
      autoJump: opts?.autoJump ?? false,
      speed: 185,
      baseSpeed: 185,
      score: 0,
      bestScore: opts?.bestScore ?? 0,
      combo: 0,
      maxCombo: 0,
      stars: 0,
      lives: 3,
      scrollX: 0,
      animTime: 0,
      shakeTimer: 0,
      invulnTimer: 0,
      squashX: 1,
      squashY: 1,
      tiltDeg: 0,
      speechQueue: [],
      particles: [],
      popups: [],
      shootingStars: [],
      nextShootingStarIn: 5,
      worldWidth: WORLD_W,
      worldHeight: WORLD_H,
    }
    syncPlatformsToClock(state, 0, true)
    return state
  }

  let cursorX = PLAYER_ANCHOR_X - 40
  const initialCount = Math.min(words.length, 10)
  for (let i = 0; i < initialCount; i++) {
    const plat = buildPlatform(i, words[i]!, cursorX, prevTier)
    if (i === 0) {
      plat.x = PLAYER_ANCHOR_X - 40
      plat.width = Math.max(200, plat.width)
      plat.y = TIER_Y[0]!
      plat.tier = 0
      plat.visited = true
    }
    if (cues[i]) {
      plat.startSec = cues[i]!.startSec
      plat.endSec = cues[i]!.endSec
      plat.sentenceEnd = cues[i]!.sentenceEnd
    }
    platforms.push(plat)
    cursorX = plat.x + plat.width
    prevTier = plat.tier
  }

  return {
    phase: 'title',
    hero,
    mode,
    storyId,
    storyTitle,
    words,
    cues,
    timeSynced: false,
    clockSec: 0,
    pxPerSec: 185,
    platforms,
    nextWordIndex: initialCount,
    currentWordIndex: 0,
    spokenWordIndex: -1,
    playerX: PLAYER_ANCHOR_X,
    playerY: TIER_Y[0]! - PLAYER_H,
    vy: 0,
    grounded: true,
    jumpsLeft: 2,
    coyoteTimer: COYOTE_TIME,
    jumpBufferTimer: 0,
    fastDropping: false,
    autoJump: opts?.autoJump ?? false,
    speed: mode === 'read' ? 168 : 205,
    baseSpeed: mode === 'read' ? 168 : 205,
    score: 0,
    bestScore: opts?.bestScore ?? 0,
    combo: 0,
    maxCombo: 0,
    stars: 0,
    lives: 3,
    scrollX: 0,
    animTime: 0,
    shakeTimer: 0,
    invulnTimer: 0,
    squashX: 1,
    squashY: 1,
    tiltDeg: 0,
    speechQueue: [],
    particles: [],
    popups: [],
    shootingStars: [],
    nextShootingStarIn: 5,
    worldWidth: WORLD_W,
    worldHeight: WORLD_H,
  }
}

/** Rebuild the visible platform window strictly from `timeSec` (mathematically zero drift!). */
export function syncPlatformsToClock(state: DiggityState, timeSec: number, resetVisits = false): void {
  state.clockSec = timeSec
  if (!state.timeSynced || state.cues.length === 0) return

  const activeIdx = Math.max(0, findActiveCueIndex(state.cues, timeSec))
  const windowBackSec = (PLAYER_ANCHOR_X + 260) / state.pxPerSec
  const windowAheadSec = (WORLD_W - PLAYER_ANCHOR_X + 360) / state.pxPerSec
  const minTime = timeSec - windowBackSec
  const maxTime = timeSec + windowAheadSec

  const existing = new Map<number, WordPlatform>()
  if (!resetVisits) {
    for (const p of state.platforms) existing.set(p.index, p)
  }

  // Find starting cue near left viewport edge.
  let startIdx = Math.max(0, activeIdx - 4)
  while (startIdx > 0 && state.cues[startIdx - 1]!.endSec > minTime) startIdx--

  const nextPlatforms: WordPlatform[] = []
  let prevTier = 0
  if (startIdx > 0) {
    // Deterministic tier chain sampled from a bounded lookback.
    const lookback = Math.max(0, startIdx - 12)
    for (let k = lookback; k < startIdx; k++) {
      prevTier = platformTierFor(k, state.cues[k]!.text.length, prevTier)
    }
  }

  for (let i = startIdx; i < state.cues.length; i++) {
    const cue = state.cues[i]!
    if (cue.startSec > maxTime && nextPlatforms.length >= 6) break
    const tier = i === 0 ? 0 : platformTierFor(i, cue.text.length, prevTier)
    prevTier = tier
    const dur = Math.max(0.32, cue.endSec - cue.startSec)
    const nextCue = state.cues[i + 1]
    // Clamp platform width strictly to the actual slot before the next cue so cues never overlap.
    const slotPx = nextCue ? Math.max(24, (nextCue.startSec - cue.startSec) * state.pxPerSec - 10) : 340
    const rawW = Math.min(dur * state.pxPerSec - 14, slotPx)
    const width = Math.max(Math.min(72, slotPx), Math.min(340, rawW))
    const x = PLAYER_ANCHOR_X + (cue.startSec - timeSec) * state.pxPerSec

    const prev = existing.get(i)
    if (prev) {
      prev.x = x
      prev.width = width
      prev.y = TIER_Y[tier]!
      prev.tier = tier
      prev.word = cue.text
      prev.startSec = cue.startSec
      prev.endSec = cue.endSec
      prev.sentenceEnd = cue.sentenceEnd
      nextPlatforms.push(prev)
    } else {
      nextPlatforms.push({
        index: i,
        word: cue.text,
        x,
        y: TIER_Y[tier]!,
        width,
        height: PLAT_H,
        tier,
        visited: resetVisits ? i === 0 : cue.endSec < timeSec,
        hasStar: cue.hasStar,
        starTaken: false,
        startSec: cue.startSec,
        endSec: cue.endSec,
        sentenceEnd: cue.sentenceEnd,
      })
    }
  }

  // Always guarantee a gentle starter pad under the hero before cue 0 starts.
  if (timeSec < state.cues[0]!.startSec - 0.1) {
    const firstX = PLAYER_ANCHOR_X + (state.cues[0]!.startSec - timeSec) * state.pxPerSec
    const padX = Math.min(-40, PLAYER_ANCHOR_X - 90)
    const padW = Math.max(180, firstX - padX - 24)
    nextPlatforms.unshift({
      index: -1,
      word: state.storyTitle.slice(0, 28),
      x: padX,
      y: TIER_Y[0]!,
      width: padW,
      height: PLAT_H,
      tier: 0,
      visited: true,
      hasStar: false,
      starTaken: false,
    })
  }

  state.platforms = nextPlatforms
  state.nextWordIndex = nextPlatforms.length > 0 ? nextPlatforms[nextPlatforms.length - 1]!.index + 1 : 0
  state.spokenWordIndex = findActiveCueIndex(state.cues, timeSec)
  state.currentWordIndex = Math.max(0, state.spokenWordIndex)
  if (resetVisits) {
    const under = state.platforms.find((p) => p.x <= PLAYER_ANCHOR_X + PLAYER_W && p.x + p.width >= PLAYER_ANCHOR_X)
    state.playerY = (under?.y ?? TIER_Y[0]!) - PLAYER_H
    state.vy = 0
    state.grounded = true
    state.jumpsLeft = 2
  }
}

/** Upgrade audiobook cues seamlessly in place as background text or Whisper alignment arrives.
 * Preserves score, combo, player height, and visited stars for cues already passed. */
export function updateCuesPreservingProgress(
  state: DiggityState,
  nextCues: PhraseCue[],
  currentTimeSec: number,
): void {
  if (nextCues.length === 0) return
  state.cues = nextCues
  state.words = nextCues.map((c) => c.text)
  state.timeSynced = true
  // Clear platform objects so rebuilt cues don't carry stale text/durations from beat pads,
  // then re-mark cues already before currentTime as visited.
  state.platforms = []
  syncPlatformsToClock(state, currentTimeSec, false)
  for (const p of state.platforms) {
    if (p.endSec !== undefined && p.endSec < currentTimeSec) {
      p.visited = true
      p.starTaken = true
    }
  }
}

export function requestJump(state: DiggityState): DiggityState {
  if (state.phase === 'title') {
    return {
      ...state,
      phase: 'playing',
      speechQueue: state.words[0] ? [state.words[0]] : [],
      spokenWordIndex: state.timeSynced ? state.spokenWordIndex : 0,
    }
  }
  if (state.phase !== 'playing') return state
  state.jumpBufferTimer = JUMP_BUFFER
  return state
}

export function setFastDrop(state: DiggityState, active: boolean): void {
  state.fastDropping = active
}

export function togglePause(state: DiggityState): void {
  if (state.phase === 'playing') state.phase = 'paused'
  else if (state.phase === 'paused') state.phase = 'playing'
}

export function emitParticles(
  state: DiggityState,
  x: number,
  y: number,
  count: number,
  colors: string[] = RAINBOW,
  spread = 180,
): void {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2
    const mag = (0.35 + Math.random() * 0.65) * spread
    state.particles.push({
      x,
      y,
      vx: Math.cos(angle) * mag - 40,
      vy: Math.sin(angle) * mag - 60,
      size: 4 + Math.floor(Math.random() * 5),
      color: colors[i % colors.length]!,
      life: 0.4 + Math.random() * 0.35,
      maxLife: 0.75,
    })
  }
  if (state.particles.length > 160) {
    state.particles.splice(0, state.particles.length - 160)
  }
}

function addPopup(state: DiggityState, x: number, y: number, text: string, color = '#fef08a'): void {
  state.popups.push({ x, y, vy: -58, text, color, life: 0.85, maxLife: 0.85 })
  if (state.popups.length > 12) state.popups.shift()
}

export interface StepEvents {
  jumped: boolean
  doubleJumped: boolean
  landed: boolean
  starCollected: boolean
  fell: boolean
  finished: boolean
  spokenWords: string[]
}

export function stepGame(
  state: DiggityState,
  rawDt: number,
  externalTimeSec?: number,
): StepEvents {
  const events: StepEvents = {
    jumped: false,
    doubleJumped: false,
    landed: false,
    starCollected: false,
    fell: false,
    finished: false,
    spokenWords: [],
  }
  const dt = Math.min(0.05, Math.max(0, rawDt))
  state.animTime += dt

  // Relax squash & stretch smoothly back toward 1,1
  state.squashX += (1 - state.squashX) * Math.min(1, dt * 14)
  state.squashY += (1 - state.squashY) * Math.min(1, dt * 14)
  const targetTilt = state.grounded ? 0 : Math.max(-14, Math.min(16, state.vy * 0.02))
  state.tiltDeg += (targetTilt - state.tiltDeg) * Math.min(1, dt * 12)

  if (state.shakeTimer > 0) state.shakeTimer = Math.max(0, state.shakeTimer - dt)
  if (state.invulnTimer > 0) state.invulnTimer = Math.max(0, state.invulnTimer - dt)

  // Particles & floating score popups
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i]!
    p.x += p.vx * dt
    p.y += p.vy * dt
    p.vy += 420 * dt
    p.life -= dt
    if (p.life <= 0) state.particles.splice(i, 1)
  }
  for (let i = state.popups.length - 1; i >= 0; i--) {
    const pop = state.popups[i]!
    pop.y += pop.vy * dt
    pop.vy *= 0.96
    pop.life -= dt
    if (pop.life <= 0) state.popups.splice(i, 1)
  }

  // Occasional shooting stars for cozy atmosphere
  state.nextShootingStarIn -= dt
  if (state.nextShootingStarIn <= 0) {
    state.nextShootingStarIn = 5 + Math.random() * 8
    state.shootingStars.push({
      x: WORLD_W * (0.45 + Math.random() * 0.55),
      y: 26 + Math.random() * 140,
      vx: -460 - Math.random() * 160,
      vy: 140 + Math.random() * 90,
      len: 70 + Math.random() * 50,
      life: 0.75,
      maxLife: 0.75,
    })
  }
  for (let i = state.shootingStars.length - 1; i >= 0; i--) {
    const s = state.shootingStars[i]!
    s.x += s.vx * dt
    s.y += s.vy * dt
    s.life -= dt
    if (s.life <= 0) state.shootingStars.splice(i, 1)
  }

  if (state.phase === 'title') {
    state.scrollX += 38 * dt
    return events
  }
  if (state.phase !== 'playing') return events

  if (state.speechQueue.length > 0) {
    events.spokenWords.push(...state.speechQueue)
    state.speechQueue = []
  }

  if (state.timeSynced && externalTimeSec !== undefined) {
    const prevIdx = state.spokenWordIndex
    syncPlatformsToClock(state, externalTimeSec)
    state.scrollX = externalTimeSec * state.pxPerSec
    state.speed = state.pxPerSec
    if (state.spokenWordIndex > prevIdx && state.spokenWordIndex >= 0) {
      const cue = state.cues[state.spokenWordIndex]
      if (cue?.text) events.spokenWords.push(cue.text)
    }
  } else {
    const progress = state.words.length > 0 ? state.currentWordIndex / state.words.length : 0
    state.speed = state.mode === 'read'
      ? state.baseSpeed
      : state.baseSpeed + Math.min(130, progress * 110 + state.combo * 2.5)
    state.scrollX += state.speed * dt
    state.clockSec += dt

    for (const plat of state.platforms) {
      plat.x -= state.speed * dt
    }

    while (state.platforms.length > 0 && state.nextWordIndex < state.words.length) {
      const last = state.platforms[state.platforms.length - 1]!
      if (last.x + last.width > WORLD_W + 280) break
      const next = buildPlatform(state.nextWordIndex, state.words[state.nextWordIndex]!, last.x + last.width, last.tier)
      state.platforms.push(next)
      state.nextWordIndex++
    }

    while (state.platforms.length > 0 && state.platforms[0]!.x + state.platforms[0]!.width < -180) {
      state.platforms.shift()
    }
  }

  // Optional Zen Auto-Jump pilot for hands-free listening!
  if (state.autoJump) {
    const pCenterX = state.playerX + PLAYER_W * 0.5
    const currentPlat = state.platforms.find((p) => p.x <= pCenterX + 18 && p.x + p.width >= state.playerX + 6)
    const nextPlat = state.platforms.find((p) => p.x > pCenterX)
    if (state.grounded && currentPlat) {
      const distToEdge = currentPlat.x + currentPlat.width - (state.playerX + PLAYER_W)
      if (distToEdge < 28 || (nextPlat && nextPlat.y < currentPlat.y - 24 && nextPlat.x - (state.playerX + PLAYER_W) < 110)) {
        state.jumpBufferTimer = JUMP_BUFFER
      }
    } else if (!state.grounded && state.jumpsLeft > 0 && state.vy > 120) {
      const below = state.platforms.find((p) => p.x <= pCenterX + 60 && p.x + p.width >= state.playerX)
      if (!below && state.playerY > WORLD_H - 180) {
        state.jumpBufferTimer = JUMP_BUFFER
      }
    }
  }

  if (state.grounded) state.coyoteTimer = COYOTE_TIME
  else state.coyoteTimer = Math.max(0, state.coyoteTimer - dt)
  if (state.jumpBufferTimer > 0) state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt)

  if (state.jumpBufferTimer > 0) {
    if (state.coyoteTimer > 0) {
      state.vy = JUMP_VEL
      state.grounded = false
      state.coyoteTimer = 0
      state.jumpBufferTimer = 0
      state.jumpsLeft = 1
      state.squashX = 0.84
      state.squashY = 1.18
      events.jumped = true
      emitParticles(state, state.playerX + 12, state.playerY + PLAYER_H, 8, ['#fef08a', '#93c5fd', '#f9a8d4'], 120)
    } else if (state.jumpsLeft > 0) {
      state.vy = DOUBLE_JUMP_VEL
      state.jumpsLeft = 0
      state.jumpBufferTimer = 0
      state.squashX = 0.8
      state.squashY = 1.24
      events.doubleJumped = true
      emitParticles(state, state.playerX + 12, state.playerY + PLAYER_H - 4, 14, RAINBOW, 180)
    }
  }

  const prevBottom = state.playerY + PLAYER_H
  const gravMul = state.fastDropping && state.vy > -100 ? 2.4 : 1
  state.vy += GRAVITY * gravMul * dt
  state.playerY += state.vy * dt

  const pLeft = state.playerX + 10
  const pRight = state.playerX + PLAYER_W - 10
  const newBottom = state.playerY + PLAYER_H
  let landedOn: WordPlatform | null = null

  if (state.vy >= 0) {
    for (const plat of state.platforms) {
      if (pRight > plat.x + 2 && pLeft < plat.x + plat.width - 2) {
        if (prevBottom <= plat.y + 20 && newBottom >= plat.y) {
          landedOn = plat
          break
        }
      }
    }
  }

  if (landedOn) {
    const wasAirborne = !state.grounded
    state.playerY = landedOn.y - PLAYER_H
    state.vy = 0
    state.grounded = true
    state.jumpsLeft = 2
    if (wasAirborne) {
      events.landed = true
      state.squashX = 1.18
      state.squashY = 0.84
      emitParticles(state, state.playerX + PLAYER_W / 2, landedOn.y, 7, ['#e9d5ff', '#f5d0fe', '#fde68a'], 95)
    }
    if (!landedOn.visited && landedOn.index >= 0) {
      landedOn.visited = true
      state.combo++
      if (state.combo > state.maxCombo) state.maxCombo = state.combo
      const pts = 10 + Math.min(40, state.combo * 2)
      state.score += pts
      state.currentWordIndex = Math.max(state.currentWordIndex, landedOn.index)
      if (state.score > state.bestScore) state.bestScore = state.score
      if (state.combo > 0 && state.combo % 5 === 0) {
        addPopup(state, state.playerX + PLAYER_W / 2, landedOn.y - 26, `${state.combo}x!`, '#f472b6')
      }
    }
  } else {
    state.grounded = false
  }

  const centerX = state.playerX + PLAYER_W * 0.5
  for (const plat of state.platforms) {
    if (plat.hasStar && !plat.starTaken) {
      const sx = plat.x + plat.width * 0.5
      const sy = plat.y - 42
      if (Math.abs(centerX - sx) < 46 && Math.abs(state.playerY + PLAYER_H * 0.5 - sy) < 52) {
        plat.starTaken = true
        state.stars++
        state.score += 25
        if (state.score > state.bestScore) state.bestScore = state.score
        events.starCollected = true
        addPopup(state, sx, sy - 10, '+25', '#fde047')
        emitParticles(state, sx, sy, 14, ['#fde047', '#facc15', '#ffffff'], 200)
      }
    }
    if (!state.timeSynced && plat.index > state.spokenWordIndex && plat.x <= centerX + 18) {
      state.spokenWordIndex = plat.index
      state.currentWordIndex = Math.max(state.currentWordIndex, plat.index)
      if (plat.word) events.spokenWords.push(plat.word)
    }
  }

  if (state.playerY > WORLD_H + 70) {
    events.fell = true
    state.shakeTimer = 0.22
    state.combo = 0
    if (state.mode === 'read' || state.timeSynced) {
      // Chill / Audiobook invariant: never interrupt the book with a game over!
      const safe = state.platforms.find((p) => p.x + p.width > state.playerX) ?? state.platforms[0]
      if (safe) {
        state.playerY = safe.y - PLAYER_H - 96
        state.vy = -260
      } else {
        state.playerY = WORLD_H * 0.35
        state.vy = -300
      }
      state.jumpsLeft = 2
      emitParticles(state, state.playerX + PLAYER_W / 2, WORLD_H - 20, 14, RAINBOW, 220)
    } else {
      state.lives--
      if (state.lives <= 0) {
        state.phase = 'over'
        if (state.score > state.bestScore) state.bestScore = state.score
        return events
      }
      const safe = state.platforms.find((p) => p.x + p.width > state.playerX + 10) ?? state.platforms[0]
      if (safe) {
        state.playerY = safe.y - PLAYER_H - 120
        state.vy = -180
        state.invulnTimer = 1.2
      } else {
        state.playerY = WORLD_H * 0.3
        state.vy = -240
      }
      state.jumpsLeft = 2
    }
  }

  if (
    !state.timeSynced &&
    state.nextWordIndex >= state.words.length &&
    state.spokenWordIndex >= state.words.length - 1 &&
    (state.platforms.length === 0 || state.platforms[state.platforms.length - 1]!.x + state.platforms[state.platforms.length - 1]!.width < PLAYER_ANCHOR_X)
  ) {
    state.phase = 'finished'
    state.score += 150
    if (state.score > state.bestScore) state.bestScore = state.score
    events.finished = true
    emitParticles(state, state.playerX + 32, state.playerY + 12, 36, RAINBOW, 280)
  }

  return events
}
