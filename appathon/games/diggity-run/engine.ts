export type HeroSkin = 'kitty' | 'dog'
export type PlayMode = 'run' | 'read'
export type StoryId = 'shakespeare' | 'alice' | 'odyssey' | 'raven' | 'meditations' | 'custom' | 'library'
export type RunPhase = 'title' | 'playing' | 'paused' | 'over' | 'finished'

export interface StoryPreset {
  id: Exclude<StoryId, 'custom' | 'library'>
  title: string
  author: string
  text: string
}

export const STORIES: StoryPreset[] = [
  {
    id: 'shakespeare',
    title: 'Hamlet & Sonnet',
    author: 'Shakespeare',
    text: 'To be, or not to be, that is the question: whether tis nobler in the mind to suffer the slings and arrows of outrageous fortune, or to take arms against a sea of troubles. Shall I compare thee to a summers day? Thou art more lovely and more temperate: rough winds do shake the darling buds of May, and summers lease hath all too short a date.',
  },
  {
    id: 'alice',
    title: 'Rabbit Hole',
    author: 'Lewis Carroll',
    text: 'Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do. Suddenly a White Rabbit with pink eyes ran close by her, took a watch out of its waistcoat pocket, and looked at it, and then hurried on. In another moment down went Alice after it, never once considering how in the world she was to get out again.',
  },
  {
    id: 'odyssey',
    title: 'The Voyage',
    author: 'Homer',
    text: 'Tell me, Muse, of the man of many turns, who wandered far and wide after he had sacked the sacred city of Troy. Many were the towns he saw and the minds he learned, and many were the woes he suffered in his heart upon the sea, striving to win his own life and bring his companions safely home.',
  },
  {
    id: 'raven',
    title: 'The Raven',
    author: 'Edgar Allan Poe',
    text: 'Once upon a midnight dreary, while I pondered, weak and weary, over many a quaint and curious volume of forgotten lore, while I nodded, nearly napping, suddenly there came a tapping, as of some one gently rapping, rapping at my chamber door. Tis some visitor, I muttered, tapping at my chamber door, only this and nothing more.',
  },
  {
    id: 'meditations',
    title: 'Meditations',
    author: 'Marcus Aurelius',
    text: 'Begin the morning by saying to thyself, I shall meet with the busybody, the ungrateful, arrogant, deceitful, envious, unsocial. All these things happen to them by reason of their ignorance of what is good and evil. Waste no more time arguing about what a good man should be. Be one.',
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

export interface DiggityState {
  phase: RunPhase
  hero: HeroSkin
  mode: PlayMode
  storyId: StoryId
  storyTitle: string
  words: string[]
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
  speechQueue: string[]
  particles: Particle[]
  worldWidth: number
  worldHeight: number
}

export const WORLD_W = 960
export const WORLD_H = 540
export const PLAYER_W = 68
export const PLAYER_H = 44
export const PLAYER_ANCHOR_X = 200
export const GRAVITY = 1950
export const JUMP_VEL = -710
export const DOUBLE_JUMP_VEL = -630
export const COYOTE_TIME = 0.11
export const JUMP_BUFFER = 0.13
export const PLAT_H = 44
export const RAINBOW = ['#ff3b6b', '#ff8c2e', '#ffde3b', '#4ade80', '#38bdf8', '#a855f7']

export function cleanLibraryText(raw: string): string {
  return raw
    .replace(/==+[^=]+==+/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\{\{[^}]*\}\}/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function tokenizeBook(raw: string): string[] {
  const cleaned = cleanLibraryText(raw)
  if (!cleaned) return ['One', 'diggity', 'kitty', 'reads', 'a', 'book', 'among', 'the', 'stars.']
  return cleaned.split(' ').slice(0, 600)
}

function deterministicStep(index: number): number {
  const s = Math.sin(index * 12.9898 + 78.233) * 43758.5453
  return s - Math.floor(s)
}

export function buildPlatform(index: number, word: string, prevEndX: number, prevTier: number, worldH = WORLD_H): WordPlatform {
  const r = deterministicStep(index + word.length * 3)
  let tier = prevTier
  if (index > 2) {
    if (r < 0.28) tier = Math.max(0, prevTier - 1)
    else if (r > 0.72) tier = Math.min(2, prevTier + 1)
  }
  const tierY = [worldH - 134, worldH - 196, worldH - 256]
  const minW = 112
  const wordW = Math.min(240, Math.max(minW, word.length * 14 + 54))
  const gap = index < 2 ? 12 : Math.round(38 + r * 44)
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
}): DiggityState {
  const hero = opts?.hero ?? 'kitty'
  const mode = opts?.mode ?? 'run'
  const storyId = opts?.storyId ?? 'shakespeare'
  const preset = STORIES.find((s) => s.id === storyId) ?? STORIES[0]!
  const usesCustom = (storyId === 'custom' || storyId === 'library') && opts?.customText?.trim()
  const sourceText = usesCustom ? opts!.customText! : preset.text
  const storyTitle = usesCustom
    ? (opts?.customTitle?.trim() || (storyId === 'library' ? 'Library Book' : 'Custom Story'))
    : preset.title
  const words = tokenizeBook(sourceText)
  const platforms: WordPlatform[] = []
  let cursorX = PLAYER_ANCHOR_X - 40
  let prevTier = 0

  const initialCount = Math.min(words.length, 10)
  for (let i = 0; i < initialCount; i++) {
    const plat = buildPlatform(i, words[i]!, cursorX, prevTier)
    if (i === 0) {
      plat.x = PLAYER_ANCHOR_X - 40
      plat.width = Math.max(200, plat.width)
      plat.y = WORLD_H - 134
      plat.tier = 0
      plat.visited = true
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
    platforms,
    nextWordIndex: initialCount,
    currentWordIndex: 0,
    spokenWordIndex: -1,
    playerX: PLAYER_ANCHOR_X,
    playerY: WORLD_H - 134 - PLAYER_H,
    vy: 0,
    grounded: true,
    jumpsLeft: 2,
    coyoteTimer: COYOTE_TIME,
    jumpBufferTimer: 0,
    fastDropping: false,
    speed: 195,
    baseSpeed: mode === 'read' ? 165 : 205,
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
    speechQueue: [],
    particles: [],
    worldWidth: WORLD_W,
    worldHeight: WORLD_H,
  }
}

export function requestJump(state: DiggityState): DiggityState {
  if (state.phase === 'title') {
    return {
      ...state,
      phase: 'playing',
      speechQueue: state.words[0] ? [state.words[0]] : [],
      spokenWordIndex: 0,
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
  if (state.particles.length > 140) {
    state.particles.splice(0, state.particles.length - 140)
  }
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

export function stepGame(state: DiggityState, rawDt: number): StepEvents {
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

  if (state.shakeTimer > 0) state.shakeTimer = Math.max(0, state.shakeTimer - dt)
  if (state.invulnTimer > 0) state.invulnTimer = Math.max(0, state.invulnTimer - dt)

  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i]!
    p.x += p.vx * dt
    p.y += p.vy * dt
    p.vy += 420 * dt
    p.life -= dt
    if (p.life <= 0) state.particles.splice(i, 1)
  }

  if (state.phase === 'title') {
    state.scrollX += 42 * dt
    return events
  }
  if (state.phase !== 'playing') return events

  if (state.speechQueue.length > 0) {
    events.spokenWords.push(...state.speechQueue)
    state.speechQueue = []
  }

  const progress = state.words.length > 0 ? state.currentWordIndex / state.words.length : 0
  state.speed = state.mode === 'read'
    ? state.baseSpeed
    : state.baseSpeed + Math.min(130, progress * 110 + state.combo * 2.5)
  state.scrollX += state.speed * dt

  for (const plat of state.platforms) {
    plat.x -= state.speed * dt
  }

  while (state.platforms.length > 0 && state.nextWordIndex < state.words.length) {
    const last = state.platforms[state.platforms.length - 1]!
    if (last.x + last.width > WORLD_W + 260) break
    const next = buildPlatform(state.nextWordIndex, state.words[state.nextWordIndex]!, last.x + last.width, last.tier)
    state.platforms.push(next)
    state.nextWordIndex++
  }

  while (state.platforms.length > 0 && state.platforms[0]!.x + state.platforms[0]!.width < -140) {
    state.platforms.shift()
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
      events.jumped = true
      emitParticles(state, state.playerX + 12, state.playerY + PLAYER_H, 8, ['#fef08a', '#93c5fd', '#f9a8d4'], 120)
    } else if (state.jumpsLeft > 0) {
      state.vy = DOUBLE_JUMP_VEL
      state.jumpsLeft = 0
      state.jumpBufferTimer = 0
      events.doubleJumped = true
      emitParticles(state, state.playerX + 12, state.playerY + PLAYER_H - 4, 12, RAINBOW, 160)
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
      if (pRight > plat.x + 4 && pLeft < plat.x + plat.width - 4) {
        if (prevBottom <= plat.y + 18 && newBottom >= plat.y) {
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
      emitParticles(state, state.playerX + PLAYER_W / 2, landedOn.y, 6, ['#e9d5ff', '#f5d0fe', '#fde68a'], 90)
    }
    if (!landedOn.visited) {
      landedOn.visited = true
      state.combo++
      if (state.combo > state.maxCombo) state.maxCombo = state.combo
      state.score += 10 + Math.min(40, state.combo * 2)
      state.currentWordIndex = Math.max(state.currentWordIndex, landedOn.index)
      if (state.score > state.bestScore) state.bestScore = state.score
    }
  } else {
    state.grounded = false
  }

  const centerX = state.playerX + PLAYER_W * 0.5
  for (const plat of state.platforms) {
    if (plat.hasStar && !plat.starTaken) {
      const sx = plat.x + plat.width * 0.5
      const sy = plat.y - 42
      if (Math.abs(centerX - sx) < 42 && Math.abs(state.playerY + PLAYER_H * 0.5 - sy) < 48) {
        plat.starTaken = true
        state.stars++
        state.score += 25
        if (state.score > state.bestScore) state.bestScore = state.score
        events.starCollected = true
        emitParticles(state, sx, sy, 12, ['#fde047', '#facc15', '#ffffff'], 190)
      }
    }
    if (plat.index > state.spokenWordIndex && plat.x <= centerX + 18) {
      state.spokenWordIndex = plat.index
      state.currentWordIndex = Math.max(state.currentWordIndex, plat.index)
      events.spokenWords.push(plat.word)
    }
  }

  if (state.playerY > WORLD_H + 70) {
    events.fell = true
    state.shakeTimer = 0.25
    state.combo = 0
    if (state.mode === 'read') {
      const safe = state.platforms.find((p) => p.x + p.width > state.playerX) ?? state.platforms[0]
      if (safe) {
        state.playerY = safe.y - PLAYER_H - 90
        state.vy = -220
      } else {
        state.playerY = WORLD_H * 0.35
        state.vy = -300
      }
      state.jumpsLeft = 2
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
