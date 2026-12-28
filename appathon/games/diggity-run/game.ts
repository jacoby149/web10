import { ask, dialogOpen } from '../../shared/play'
import {
  PLAYER_H,
  PLAYER_W,
  RAINBOW,
  WORLD_H,
  WORLD_W,
  createInitialState,
  requestJump,
  setFastDrop,
  stepGame,
  togglePause,
  type DiggityState,
  type HeroSkin,
  type PlayMode,
  type StoryId,
} from './engine'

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
const statusEl = document.querySelector<HTMLElement>('#diggity-status')!
const voiceBtn = document.querySelector<HTMLButtonElement>('#diggity-voice')!
const bookOpenBtn = document.querySelector<HTMLButtonElement>('#diggity-book-open')!
const pauseBtn = document.querySelector<HTMLButtonElement>('#diggity-pause')!
const restartBtn = document.querySelector<HTMLButtonElement>('#diggity-restart')!
const kittyBtn = document.querySelector<HTMLButtonElement>('#hero-kitty')!
const dogBtn = document.querySelector<HTMLButtonElement>('#hero-dog')!
const modeToggle = document.querySelector<HTMLButtonElement>('#mode-toggle')!
const bookDialog = document.querySelector<HTMLDialogElement>('#diggity-book-dialog')!
const customText = document.querySelector<HTMLTextAreaElement>('#diggity-custom-text')!
const rateSelect = document.querySelector<HTMLSelectElement>('#diggity-rate')!
const restartDialog = document.querySelector<HTMLDialogElement>('#diggity-restart-dialog')!
const libQuery = document.querySelector<HTMLInputElement>('#diggity-lib-query')!
const libSearchBtn = document.querySelector<HTMLButtonElement>('#diggity-lib-search')!
const libStatus = document.querySelector<HTMLElement>('#diggity-lib-status')!
const libResults = document.querySelector<HTMLElement>('#diggity-lib-results')!

// Full Retina HiDPI canvas setup so all text & curves render razor-sharp
function configureCanvas(): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = WORLD_W * dpr
  canvas.height = WORLD_H * dpr
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
}
configureCanvas()
window.addEventListener('resize', configureCanvas)

const params = new URLSearchParams(location.search)
const initialHero: HeroSkin = params.get('hero') === 'dog' ? 'dog' : 'kitty'
const initialMode: PlayMode = params.get('mode') === 'read' ? 'read' : 'run'
const storyParam = params.get('story')
const initialStory: StoryId =
  storyParam === 'alice' || storyParam === 'odyssey' || storyParam === 'raven' || storyParam === 'meditations'
    ? storyParam
    : 'shakespeare'

let voiceEnabled = true
let readRate = 1.0
let activeStory: StoryId = initialStory
let customLoadedTitle = ''
let customLoadedText = ''
let state: DiggityState = createInitialState({ hero: initialHero, mode: initialMode, storyId: initialStory })
const bestByMode = new Map<PlayMode, number>()
let audioCtx: AudioContext | null = null
const trailHistory: Array<{ x: number; y: number }> = []

function playTone(freq: number, dur = 0.08, type: OscillatorType = 'triangle', vol = 0.05): void {
  if (!voiceEnabled) return
  try {
    if (!audioCtx) audioCtx = new AudioContext()
    const osc = audioCtx.createOscillator()
    const gain = audioCtx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime)
    gain.gain.setValueAtTime(vol, audioCtx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur)
    osc.connect(gain)
    gain.connect(audioCtx.destination)
    osc.start()
    osc.stop(audioCtx.currentTime + dur)
  } catch {
    // Optional audio.
  }
}

function speakWord(word: string): void {
  if (!voiceEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return
  try {
    const clean = word.trim()
    if (!clean) return
    const utter = new SpeechSynthesisUtterance(clean)
    utter.rate = readRate
    utter.pitch = state.hero === 'kitty' ? 1.12 : 0.96
    if (window.speechSynthesis.pending) window.speechSynthesis.cancel()
    window.speechSynthesis.speak(utter)
  } catch {
    // Optional speech.
  }
}

function cancelSpeech(): void {
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel()
  } catch {
    // Ignore.
  }
}

function syncUrl(): void {
  const url = new URL(location.href)
  url.searchParams.set('hero', state.hero)
  url.searchParams.set('mode', state.mode)
  if (activeStory !== 'library' && activeStory !== 'custom') url.searchParams.set('story', activeStory)
  history.replaceState(null, '', url)
}

function syncControls(): void {
  kittyBtn.setAttribute('aria-pressed', String(state.hero === 'kitty'))
  dogBtn.setAttribute('aria-pressed', String(state.hero === 'dog'))
  modeToggle.setAttribute('aria-pressed', String(state.mode === 'read'))
  modeToggle.textContent = state.mode === 'read' ? 'Read: ON' : 'Read Mode'
  voiceBtn.setAttribute('aria-pressed', String(voiceEnabled))
  voiceBtn.setAttribute('aria-label', voiceEnabled ? 'Voice on' : 'Voice off')
}

function syncHud(): void {
  scoreEl.textContent = String(state.score)
  comboEl.textContent = `${state.combo}x`
  const done = Math.min(state.words.length, Math.max(0, state.spokenWordIndex + 1))
  wordsEl.textContent = `${done}/${state.words.length}`
  livesEl.textContent = state.mode === 'read' ? '∞' : String(state.lives)
  const pct = state.words.length > 0 ? Math.round((done / state.words.length) * 100) : 0
  progressEl.style.width = `${pct}%`

  if (state.phase === 'title') {
    overlay.hidden = false
    overlayTitle.textContent = 'Diggity Run'
    overlaySub.textContent = `${state.storyTitle} · jump word to word across the neon skyline.`
    startBtn.textContent = 'Play'
    bookBtn.hidden = false
  } else if (state.phase === 'paused') {
    overlay.hidden = false
    overlayTitle.textContent = 'Paused'
    overlaySub.textContent = 'Press P or tap Resume to keep reading.'
    startBtn.textContent = 'Resume'
    bookBtn.hidden = false
  } else if (state.phase === 'over') {
    overlay.hidden = false
    overlayTitle.textContent = 'Out of Lives'
    overlaySub.textContent = `Score ${state.score} · ${done} words read · Best streak ${state.maxCombo}x`
    startBtn.textContent = 'Try again'
    bookBtn.hidden = false
  } else if (state.phase === 'finished') {
    overlay.hidden = false
    overlayTitle.textContent = 'Book Complete!'
    overlaySub.textContent = `Score ${state.score} · ${state.stars} stars · Best streak ${state.maxCombo}x`
    startBtn.textContent = 'Read again'
    bookBtn.hidden = false
  } else {
    overlay.hidden = true
  }
}

function restart(newStory?: StoryId, title?: string, text?: string, nextMode?: PlayMode): void {
  cancelSpeech()
  if (newStory) activeStory = newStory
  if (title !== undefined) customLoadedTitle = title
  if (text !== undefined) customLoadedText = text
  if (state.bestScore > (bestByMode.get(state.mode) ?? 0)) {
    bestByMode.set(state.mode, state.bestScore)
  }
  const targetMode = nextMode ?? state.mode
  state = createInitialState({
    hero: state.hero,
    mode: targetMode,
    storyId: activeStory,
    customTitle: customLoadedTitle,
    customText: activeStory === 'library' ? customLoadedText : customText.value,
    bestScore: bestByMode.get(targetMode) ?? 0,
  })
  trailHistory.length = 0
  syncUrl()
  syncControls()
  syncHud()
  statusEl.textContent = `${state.storyTitle} ready.`
}

// Starfield with Nyan-style twinkle cross-stars
const stars = Array.from({ length: 68 }, (_, i) => ({
  x: (i * 197.3) % WORLD_W,
  y: ((i * 83.7) % 250) + 14,
  size: i % 5 === 0 ? 7 : i % 3 === 0 ? 4 : 2.5,
  cross: i % 5 === 0,
  phase: i * 0.9,
}))

const farTowers = Array.from({ length: 22 }, (_, i) => ({
  x: i * 54,
  w: 36 + (i * 17) % 28,
  h: 72 + (i * 39) % 126,
}))

const nearTowers = Array.from({ length: 16 }, (_, i) => ({
  x: i * 76,
  w: 48 + (i * 23) % 34,
  h: 98 + (i * 47) % 142,
  windows: i % 3 !== 0,
}))

function drawBackground(): void {
  const sky = ctx.createLinearGradient(0, 0, 0, WORLD_H)
  sky.addColorStop(0, '#101447')
  sky.addColorStop(0.5, '#2b1b6d')
  sky.addColorStop(1, '#120d36')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, WORLD_W, WORLD_H)

  // Soft neon nebula glows
  const glowA = ctx.createRadialGradient(WORLD_W * 0.28, 120, 10, WORLD_W * 0.28, 120, 260)
  glowA.addColorStop(0, 'rgba(255, 94, 168, 0.22)')
  glowA.addColorStop(1, 'rgba(255, 94, 168, 0)')
  ctx.fillStyle = glowA
  ctx.fillRect(0, 0, WORLD_W, WORLD_H)

  const glowB = ctx.createRadialGradient(WORLD_W * 0.78, 95, 10, WORLD_W * 0.78, 95, 220)
  glowB.addColorStop(0, 'rgba(56, 189, 248, 0.22)')
  glowB.addColorStop(1, 'rgba(56, 189, 248, 0)')
  ctx.fillStyle = glowB
  ctx.fillRect(0, 0, WORLD_W, WORLD_H)

  // Glowing crescent moon
  ctx.save()
  ctx.shadowColor = '#fde047'
  ctx.shadowBlur = 24
  ctx.fillStyle = '#fef08a'
  ctx.beginPath()
  ctx.arc(WORLD_W - 116, 98, 28, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
  ctx.fillStyle = '#181552'
  ctx.beginPath()
  ctx.arc(WORLD_W - 104, 90, 24, 0, Math.PI * 2)
  ctx.fill()

  // Twinkling Nyan stars
  for (const s of stars) {
    const sx = ((s.x - state.scrollX * 0.06) % WORLD_W + WORLD_W) % WORLD_W
    const alpha = 0.4 + 0.55 * Math.sin(state.animTime * 3 + s.phase)
    ctx.fillStyle = `rgba(255,255,255,${alpha.toFixed(2)})`
    if (s.cross) {
      const r = s.size * (0.7 + 0.3 * Math.sin(state.animTime * 4 + s.phase))
      ctx.fillRect(sx - r, s.y - 1.2, r * 2, 2.4)
      ctx.fillRect(sx - 1.2, s.y - r, 2.4, r * 2)
    } else {
      ctx.beginPath()
      ctx.arc(sx, s.y, s.size / 2, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // Soft layered clouds
  ctx.fillStyle = 'rgba(224, 231, 255, 0.2)'
  for (let i = 0; i < 6; i++) {
    const cx = ((i * 210 - state.scrollX * 0.12) % (WORLD_W + 260) + (WORLD_W + 260)) % (WORLD_W + 260) - 130
    const cy = 315 + (i % 2) * 28
    ctx.beginPath()
    ctx.roundRect(cx, cy, 138, 44, 22)
    ctx.fill()
    ctx.beginPath()
    ctx.arc(cx + 42, cy, 24, 0, Math.PI * 2)
    ctx.arc(cx + 82, cy - 8, 30, 0, Math.PI * 2)
    ctx.fill()
  }

  // Far skyline
  ctx.fillStyle = '#28266d'
  for (const t of farTowers) {
    const tx = ((t.x - state.scrollX * 0.2) % (WORLD_W + 220) + (WORLD_W + 220)) % (WORLD_W + 220) - 80
    ctx.fillRect(tx, WORLD_H - t.h - 46, t.w, t.h + 46)
  }

  // Near skyline
  for (const t of nearTowers) {
    const tx = ((t.x - state.scrollX * 0.36) % (WORLD_W + 260) + (WORLD_W + 260)) % (WORLD_W + 260) - 100
    ctx.fillStyle = '#151544'
    ctx.fillRect(tx, WORLD_H - t.h - 24, t.w, t.h + 24)
    if (t.windows) {
      ctx.fillStyle = 'rgba(253, 224, 71, 0.42)'
      for (let wy = WORLD_H - t.h - 8; wy < WORLD_H - 46; wy += 20) {
        for (let wx = 10; wx < t.w - 14; wx += 14) {
          if (Math.round(wx + wy + t.w) % 3 !== 0) {
            ctx.fillRect(tx + wx, wy, 5, 8)
          }
        }
      }
    }
  }

  ctx.fillStyle = '#090924'
  ctx.fillRect(0, WORLD_H - 34, WORLD_W, 34)
}

function drawRainbowTrail(): void {
  if (trailHistory.length < 2) return
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const bandH = 4.6
  for (let b = 0; b < RAINBOW.length; b++) {
    ctx.strokeStyle = RAINBOW[b]!
    ctx.lineWidth = bandH
    ctx.globalAlpha = 0.9
    ctx.beginPath()
    for (let i = 0; i < trailHistory.length; i++) {
      const pt = trailHistory[i]!
      const wave = Math.sin(state.animTime * 11 + i * 0.55) * 3
      const py = pt.y + 8 + b * bandH + wave
      if (i === 0) ctx.moveTo(pt.x, py)
      else ctx.lineTo(pt.x, py)
    }
    ctx.stroke()
  }
  ctx.restore()
}

function drawHeroSprite(x: number, y: number): void {
  if (state.invulnTimer > 0 && Math.floor(state.animTime * 16) % 2 === 0) return
  const bob = state.grounded ? Math.sin(state.animTime * 16) * 2 : 0
  const px = Math.round(x)
  const py = Math.round(y + bob)
  const legSwap = Math.floor(state.animTime * 12) % 2 === 0

  // Subtle glow behind the hero
  const aura = ctx.createRadialGradient(px + 34, py + 22, 8, px + 34, py + 22, 46)
  aura.addColorStop(0, state.hero === 'kitty' ? 'rgba(255, 94, 168, 0.38)' : 'rgba(56, 189, 248, 0.35)')
  aura.addColorStop(1, 'rgba(255, 94, 168, 0)')
  ctx.fillStyle = aura
  ctx.beginPath()
  ctx.arc(px + 34, py + 22, 46, 0, Math.PI * 2)
  ctx.fill()

  // Tail
  ctx.fillStyle = '#09090b'
  ctx.fillRect(px - 10, py + 16 + (legSwap ? -2 : 2), 14, 10)
  ctx.fillStyle = state.hero === 'kitty' ? '#94a3b8' : '#d99b52'
  ctx.fillRect(px - 8, py + 18 + (legSwap ? -2 : 2), 10, 6)

  // Feet
  ctx.fillStyle = state.hero === 'kitty' ? '#64748b' : '#b45309'
  ctx.fillRect(px + (legSwap ? 8 : 12), py + 38, 9, 6)
  ctx.fillRect(px + (legSwap ? 24 : 20), py + 38, 9, 6)
  ctx.fillRect(px + (legSwap ? 40 : 44), py + 38, 9, 6)

  // Pop-Tart crust & frosting (Nyan strawberry pink for Kitty, classic cyan for Diggity Dog!)
  ctx.fillStyle = '#09090b'
  ctx.fillRect(px + 2, py + 2, 46, 36)
  ctx.fillStyle = '#f8cfa2'
  ctx.fillRect(px + 5, py + 5, 40, 30)
  ctx.fillStyle = state.hero === 'kitty' ? '#ff99cc' : '#38bdf8'
  ctx.fillRect(px + 9, py + 9, 32, 22)

  // Sprinkles!
  const sprinkles = state.hero === 'kitty'
    ? ([[13, 13, '#d946ef'], [21, 18, '#be185d'], [29, 12, '#ec4899'], [35, 22, '#f43f5e'], [17, 25, '#a21caf'], [27, 26, '#fde047']] as const)
    : ([[13, 13, '#ec4899'], [21, 18, '#facc15'], [29, 12, '#c084fc'], [35, 22, '#f43f5e'], [17, 25, '#a855f7'], [27, 26, '#fde047']] as const)
  for (const [sx, sy, col] of sprinkles) {
    ctx.fillStyle = col
    ctx.fillRect(px + sx, py + sy, 4, 4)
  }

  // Head
  const hx = px + 34
  const hy = py + 8
  if (state.hero === 'kitty') {
    ctx.fillStyle = '#09090b'
    ctx.fillRect(hx + 2, hy - 8, 8, 10)
    ctx.fillRect(hx + 20, hy - 8, 8, 10)
    ctx.fillStyle = '#cbd5e1'
    ctx.fillRect(hx + 4, hy - 5, 4, 6)
    ctx.fillRect(hx + 22, hy - 5, 4, 6)
    ctx.fillStyle = '#f472b6'
    ctx.fillRect(hx + 5, hy - 3, 2, 3)
    ctx.fillRect(hx + 23, hy - 3, 2, 3)
    ctx.fillStyle = '#09090b'
    ctx.fillRect(hx - 2, hy, 32, 26)
    ctx.fillStyle = '#cbd5e1'
    ctx.fillRect(hx + 1, hy + 3, 26, 20)
    ctx.fillStyle = '#09090b'
    ctx.fillRect(hx - 5, hy + 13, 5, 2)
    ctx.fillRect(hx - 5, hy + 17, 5, 2)
    ctx.fillRect(hx + 27, hy + 13, 5, 2)
    ctx.fillRect(hx + 27, hy + 17, 5, 2)
  } else {
    ctx.fillStyle = '#09090b'
    ctx.fillRect(hx - 2, hy, 34, 27)
    ctx.fillStyle = '#fcd34d'
    ctx.fillRect(hx + 1, hy + 3, 28, 21)
    ctx.fillStyle = '#92400e'
    ctx.fillRect(hx + 3, hy + 5, 10, 12)
    ctx.fillStyle = '#09090b'
    ctx.fillRect(hx - 8, hy + 4, 9, 20)
    ctx.fillRect(hx + 27, hy + 4, 9, 20)
    ctx.fillStyle = '#b45309'
    ctx.fillRect(hx - 6, hy + 6, 6, 16)
    ctx.fillRect(hx + 28, hy + 6, 6, 16)
  }

  ctx.fillStyle = '#09090b'
  ctx.fillRect(hx + 6, hy + 9, 5, 5)
  ctx.fillRect(hx + 18, hy + 9, 5, 5)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(hx + 7, hy + 10, 2, 2)
  ctx.fillRect(hx + 19, hy + 10, 2, 2)
  ctx.fillStyle = '#fb7185'
  ctx.fillRect(hx + 3, hy + 16, 4, 4)
  ctx.fillRect(hx + 21, hy + 16, 4, 4)
  ctx.fillStyle = '#09090b'
  ctx.fillRect(hx + 13, hy + 14, 3, 3)
  ctx.fillRect(hx + 9, hy + 18, 10, 2)
  ctx.fillRect(hx + 13, hy + 19, 2, 3)
}

function drawPlatforms(): void {
  for (const plat of state.platforms) {
    const px = plat.x
    const py = plat.y
    const active = plat.index === state.spokenWordIndex

    ctx.save()
    // Active neon glow
    if (active) {
      ctx.shadowColor = '#facc15'
      ctx.shadowBlur = 18
    }

    // Soft drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)'
    ctx.beginPath()
    ctx.roundRect(px + 3, py + 6, plat.width, plat.height, 10)
    ctx.fill()

    // Sleek glossy platform pill
    const grad = ctx.createLinearGradient(0, py, 0, py + plat.height)
    if (active) {
      grad.addColorStop(0, '#9333ea')
      grad.addColorStop(1, '#581c87')
    } else if (plat.visited) {
      grad.addColorStop(0, '#4c1d95')
      grad.addColorStop(1, '#2e1065')
    } else {
      grad.addColorStop(0, '#6d28d9')
      grad.addColorStop(1, '#3b0764')
    }
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.roundRect(px, py, plat.width, plat.height, 10)
    ctx.fill()

    // Subtle top sheen
    ctx.fillStyle = active ? 'rgba(254, 240, 138, 0.35)' : 'rgba(255, 255, 255, 0.16)'
    ctx.beginPath()
    ctx.roundRect(px + 4, py + 3, plat.width - 8, 9, 5)
    ctx.fill()

    // Border
    ctx.strokeStyle = active ? '#fde047' : 'rgba(196, 181, 253, 0.45)'
    ctx.lineWidth = active ? 2.5 : 1.5
    ctx.beginPath()
    ctx.roundRect(px, py, plat.width, plat.height, 10)
    ctx.stroke()
    ctx.restore()

    // RAZOR-SHARP word text!
    ctx.fillStyle = active ? '#fef08a' : '#f8fafc'
    ctx.font = '700 20px "Fredoka Variable", "Fredoka", system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(plat.word, px + plat.width / 2, py + plat.height / 2 + 1, plat.width - 18)

    // Floating collectible star
    if (plat.hasStar && !plat.starTaken) {
      const sx = px + plat.width / 2
      const sy = py - 40 + Math.sin(state.animTime * 5 + plat.index) * 5
      ctx.save()
      ctx.shadowColor = '#fde047'
      ctx.shadowBlur = 12
      ctx.fillStyle = '#fde047'
      ctx.beginPath()
      ctx.arc(sx, sy, 7, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(sx - 1.5, sy - 11, 3, 22)
      ctx.fillRect(sx - 11, sy - 1.5, 22, 3)
      ctx.restore()
    }
  }
}

function drawCaptionBand(): void {
  if (state.phase === 'title') return
  const start = Math.max(0, state.spokenWordIndex - 3)
  const end = Math.min(state.words.length, start + 11)
  const tokens = state.words.slice(start, end)
  ctx.save()
  ctx.fillStyle = 'rgba(9, 11, 36, 0.8)'
  ctx.beginPath()
  ctx.roundRect(18, 14, WORLD_W - 36, 48, 12)
  ctx.fill()
  ctx.strokeStyle = 'rgba(196, 181, 253, 0.3)'
  ctx.lineWidth = 1.5
  ctx.stroke()

  ctx.font = '600 18px "Inter Variable", "Inter", system-ui, sans-serif'
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  let cx = 36
  for (let i = 0; i < tokens.length; i++) {
    const idx = start + i
    const w = tokens[i]!
    ctx.fillStyle = idx === state.spokenWordIndex ? '#fde047' : idx < state.spokenWordIndex ? '#c4b5fd' : '#94a3b8'
    ctx.font = idx === state.spokenWordIndex
      ? '700 19px "Inter Variable", "Inter", system-ui, sans-serif'
      : '500 17px "Inter Variable", "Inter", system-ui, sans-serif'
    const tw = ctx.measureText(w + ' ').width
    if (cx + tw > WORLD_W - 36) break
    ctx.fillText(w, cx, 38)
    cx += tw + (idx === state.spokenWordIndex ? 4 : 0)
  }
  ctx.restore()
}

function drawParticles(): void {
  for (const p of state.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife)
    ctx.fillStyle = p.color
    ctx.beginPath()
    ctx.arc(p.x, p.y, p.size / 2, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1
}

function render(): void {
  ctx.save()
  if (state.shakeTimer > 0) {
    ctx.translate((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 8)
  }
  drawBackground()
  drawRainbowTrail()
  drawPlatforms()
  drawHeroSprite(state.playerX, state.playerY)
  drawParticles()
  drawCaptionBand()
  ctx.restore()
}

function triggerJump(): void {
  if (dialogOpen()) return
  if (state.phase === 'over' || state.phase === 'finished') {
    restart()
    return
  }
  if (state.phase === 'paused') {
    togglePause(state)
    syncHud()
    return
  }
  state = requestJump(state)
  playTone(state.jumpsLeft === 1 ? 420 : 580, 0.08, 'triangle', 0.04)
  syncHud()
}

let lastTime = performance.now()
function loop(now: number): void {
  const dt = (now - lastTime) / 1000
  lastTime = now

  if (!dialogOpen()) {
    const events = stepGame(state, dt)
    if (state.phase === 'playing') {
      trailHistory.push({ x: state.playerX + 4, y: state.playerY + 4 })
      for (const pt of trailHistory) pt.x -= state.speed * Math.min(0.05, dt)
      if (trailHistory.length > 26) trailHistory.shift()
    }
    if (events.jumped) playTone(380, 0.07, 'square', 0.03)
    if (events.doubleJumped) playTone(560, 0.09, 'triangle', 0.04)
    if (events.starCollected) playTone(760, 0.12, 'triangle', 0.05)
    if (events.fell) playTone(160, 0.2, 'sawtooth', 0.05)
    if (events.finished) playTone(880, 0.3, 'triangle', 0.06)
    for (const word of events.spokenWords) speakWord(word)
    if (events.spokenWords.length || events.landed || events.starCollected || events.fell || events.finished) {
      syncHud()
    }
  }

  render()
  requestAnimationFrame(loop)
}

// Public-domain Library search via PoetryDB (free, no API key, CORS *)
interface PoetryHit {
  title: string
  author: string
  lines: string[]
}

async function searchLibrary(rawQuery: string, byAuthor = false): Promise<void> {
  const query = rawQuery.trim()
  if (!query) return
  libStatus.textContent = `Searching public-domain library for "${query}"...`
  libResults.innerHTML = ''
  try {
    const endpoint = byAuthor
      ? `https://poetrydb.org/author/${encodeURIComponent(query)}/title,author,lines`
      : `https://poetrydb.org/title/${encodeURIComponent(query)}/title,author,lines`
    const res = await fetch(endpoint)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = await res.json() as PoetryHit[] | { status?: number }
    if (!Array.isArray(data) || data.length === 0) {
      // Fall back to author search
      if (!byAuthor) {
        await searchLibrary(query, true)
        return
      }
      libStatus.textContent = `No matches for "${query}". Try Shakespeare, Poe, Dickinson, or Blake.`
      return
    }
    const items = data.slice(0, 12)
    libStatus.textContent = `Found ${items.length} free public-domain works. Tap any one to play:`
    for (const item of items) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'library-result-btn'
      const text = item.lines.filter((l) => l.trim().length > 0).join(' ')
      const wordCount = text.split(/\s+/).length
      btn.innerHTML = `<span><strong>${item.title}</strong><br><small>${item.author}</small></span><small>${wordCount} words</small>`
      btn.addEventListener('click', () => {
        restart('library', `${item.title} — ${item.author}`, text)
        bookDialog.close()
      })
      libResults.append(btn)
    }
  } catch {
    libStatus.textContent = 'Library unavailable right now. Pick any built-in classic above or paste custom text.'
  }
}

libSearchBtn.addEventListener('click', () => { void searchLibrary(libQuery.value) })
libQuery.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); void searchLibrary(libQuery.value) }
})
bookDialog.querySelectorAll<HTMLButtonElement>('[data-author]').forEach((chip) => {
  chip.addEventListener('click', () => {
    const author = chip.dataset.author!
    libQuery.value = author
    void searchLibrary(author, true)
  })
})

window.addEventListener('keydown', (e) => {
  if (dialogOpen()) return
  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
    e.preventDefault()
    triggerJump()
  } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
    setFastDrop(state, true)
  } else if (e.code === 'KeyP') {
    togglePause(state)
    if (state.phase === 'paused') cancelSpeech()
    syncHud()
  } else if (e.code === 'KeyB') {
    ask(bookDialog)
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

startBtn.addEventListener('click', () => {
  if (state.phase === 'over' || state.phase === 'finished') restart()
  else if (state.phase === 'paused') { togglePause(state); syncHud() }
  else triggerJump()
})

bookBtn.addEventListener('click', () => ask(bookDialog))
bookOpenBtn.addEventListener('click', () => ask(bookDialog))

bookDialog.querySelectorAll<HTMLButtonElement>('[data-story]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const id = btn.dataset.story as StoryId
    restart(id)
    bookDialog.close()
  })
})

bookDialog.addEventListener('close', () => {
  readRate = Number(rateSelect.value) || 1.0
  if (bookDialog.returnValue === 'apply' && customText.value.trim()) {
    restart('custom', 'Custom Text', customText.value)
  }
})

kittyBtn.addEventListener('click', () => { state.hero = 'kitty'; syncUrl(); syncControls() })
dogBtn.addEventListener('click', () => { state.hero = 'dog'; syncUrl(); syncControls() })
modeToggle.addEventListener('click', () => {
  const nextMode: PlayMode = state.mode === 'read' ? 'run' : 'read'
  const keepPlaying = state.phase === 'playing'
  restart(undefined, undefined, undefined, nextMode)
  if (keepPlaying) {
    state.phase = 'playing'
    syncHud()
  }
})

voiceBtn.addEventListener('click', () => {
  voiceEnabled = !voiceEnabled
  if (!voiceEnabled) cancelSpeech()
  syncControls()
})

pauseBtn.addEventListener('click', () => {
  togglePause(state)
  if (state.phase === 'paused') cancelSpeech()
  syncHud()
})

restartBtn.addEventListener('click', () => {
  if (state.phase === 'title') return
  ask(restartDialog)
})

restartDialog.addEventListener('close', () => {
  if (restartDialog.returnValue === 'restart') restart()
})

syncControls()
syncHud()
render()
requestAnimationFrame(loop)
