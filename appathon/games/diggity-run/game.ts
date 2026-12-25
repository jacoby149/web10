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

const params = new URLSearchParams(location.search)
const initialHero: HeroSkin = params.get('hero') === 'dog' ? 'dog' : 'kitty'
const initialMode: PlayMode = params.get('mode') === 'read' ? 'read' : 'run'
const storyParam = params.get('story')
const initialStory: StoryId = storyParam === 'alice' || storyParam === 'odyssey' || storyParam === 'custom' ? storyParam : 'shakespeare'

let voiceEnabled = true
let readRate = 1.0
let activeStory: StoryId = initialStory
let state: DiggityState = createInitialState({ hero: initialHero, mode: initialMode, storyId: initialStory })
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
    // Audio is optional if blocked by browser policy.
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
    // Keep speech responsive without piling up stale words
    if (window.speechSynthesis.pending) window.speechSynthesis.cancel()
    window.speechSynthesis.speak(utter)
  } catch {
    // Speech synthesis is optional.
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
  url.searchParams.set('story', activeStory)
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
    overlayTitle.textContent = 'DIGGITY RUN'
    overlaySub.textContent = `${state.storyTitle} · jump word to word across the midnight city.`
    startBtn.textContent = 'Play'
    bookBtn.hidden = false
  } else if (state.phase === 'paused') {
    overlay.hidden = false
    overlayTitle.textContent = 'PAUSED'
    overlaySub.textContent = 'Press P or tap Resume to keep reading.'
    startBtn.textContent = 'Resume'
    bookBtn.hidden = false
  } else if (state.phase === 'over') {
    overlay.hidden = false
    overlayTitle.textContent = 'OUT OF LIVES'
    overlaySub.textContent = `Score ${state.score} · ${done} words read · Best streak ${state.maxCombo}x`
    startBtn.textContent = 'Try again'
    bookBtn.hidden = false
  } else if (state.phase === 'finished') {
    overlay.hidden = false
    overlayTitle.textContent = 'BOOK COMPLETE!'
    overlaySub.textContent = `Score ${state.score} · ${state.stars} stars · Best streak ${state.maxCombo}x`
    startBtn.textContent = 'Read again'
    bookBtn.hidden = false
  } else {
    overlay.hidden = true
  }
}

function restart(newStory?: StoryId): void {
  cancelSpeech()
  if (newStory) activeStory = newStory
  const prevBest = state.bestScore
  state = createInitialState({
    hero: state.hero,
    mode: state.mode,
    storyId: activeStory,
    customText: customText.value,
    bestScore: prevBest,
  })
  trailHistory.length = 0
  syncUrl()
  syncControls()
  syncHud()
  statusEl.textContent = `${state.storyTitle} ready.`
}

// Precomputed stars + skyline buildings for crisp parallax
const stars = Array.from({ length: 76 }, (_, i) => ({
  x: (i * 197.3) % WORLD_W,
  y: ((i * 83.7) % 240) + 12,
  r: i % 5 === 0 ? 3 : 2,
  phase: i * 0.9,
}))

const farTowers = Array.from({ length: 22 }, (_, i) => ({
  x: i * 54,
  w: 34 + (i * 17) % 30,
  h: 70 + (i * 39) % 130,
}))

const nearTowers = Array.from({ length: 16 }, (_, i) => ({
  x: i * 76,
  w: 48 + (i * 23) % 34,
  h: 100 + (i * 47) % 150,
  windows: i % 3 !== 0,
}))

function drawBackground(): void {
  const sky = ctx.createLinearGradient(0, 0, 0, WORLD_H)
  sky.addColorStop(0, '#181c52')
  sky.addColorStop(0.55, '#2b266f')
  sky.addColorStop(1, '#101233')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, WORLD_W, WORLD_H)

  // Crescent moon
  ctx.fillStyle = '#fef08a'
  ctx.beginPath()
  ctx.arc(WORLD_W - 120, 86, 30, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#1b1e58'
  ctx.beginPath()
  ctx.arc(WORLD_W - 108, 78, 25, 0, Math.PI * 2)
  ctx.fill()

  // Twinkling stars
  for (const s of stars) {
    const sx = ((s.x - state.scrollX * 0.06) % WORLD_W + WORLD_W) % WORLD_W
    const alpha = 0.45 + 0.5 * Math.sin(state.animTime * 2.5 + s.phase)
    ctx.fillStyle = `rgba(255,255,255,${alpha.toFixed(2)})`
    ctx.fillRect(Math.round(sx), Math.round(s.y), s.r, s.r)
  }

  // Pixel clouds inspired by DiggityDog's background.png
  ctx.fillStyle = '#dcdff8'
  for (let i = 0; i < 6; i++) {
    const cx = ((i * 210 - state.scrollX * 0.12) % (WORLD_W + 240) + (WORLD_W + 240)) % (WORLD_W + 240) - 120
    const cy = 310 + (i % 2) * 28
    ctx.fillRect(Math.round(cx), cy, 130, 44)
    ctx.fillRect(Math.round(cx + 18), cy - 22, 88, 30)
    ctx.fillRect(Math.round(cx + 40), cy - 38, 46, 20)
  }

  // Far skyline
  ctx.fillStyle = '#333482'
  for (const t of farTowers) {
    const tx = ((t.x - state.scrollX * 0.2) % (WORLD_W + 220) + (WORLD_W + 220)) % (WORLD_W + 220) - 80
    ctx.fillRect(Math.round(tx), WORLD_H - t.h - 46, t.w, t.h + 46)
  }

  // Near skyline
  for (const t of nearTowers) {
    const tx = ((t.x - state.scrollX * 0.36) % (WORLD_W + 260) + (WORLD_W + 260)) % (WORLD_W + 260) - 100
    ctx.fillStyle = '#1b1d52'
    ctx.fillRect(Math.round(tx), WORLD_H - t.h - 24, t.w, t.h + 24)
    if (t.windows) {
      ctx.fillStyle = 'rgba(250, 204, 21, 0.38)'
      for (let wy = WORLD_H - t.h - 8; wy < WORLD_H - 46; wy += 20) {
        for (let wx = 10; wx < t.w - 14; wx += 14) {
          if ((Math.round(wx + wy + t.w)) % 3 !== 0) {
            ctx.fillRect(Math.round(tx + wx), wy, 6, 8)
          }
        }
      }
    }
  }

  // Foreground rolling ridge
  ctx.fillStyle = '#0c0d26'
  ctx.fillRect(0, WORLD_H - 36, WORLD_W, 36)
}

function drawRainbowTrail(): void {
  if (trailHistory.length < 2) return
  const bandH = 4
  for (let i = 0; i < trailHistory.length - 1; i++) {
    const pt = trailHistory[i]!
    const alpha = (i / trailHistory.length) * 0.85
    const wave = Math.sin(state.animTime * 12 + i * 0.6) * 2
    for (let b = 0; b < RAINBOW.length; b++) {
      ctx.fillStyle = RAINBOW[b]!
      ctx.globalAlpha = alpha
      ctx.fillRect(Math.round(pt.x), Math.round(pt.y + 8 + b * bandH + wave), 12, bandH)
    }
  }
  ctx.globalAlpha = 1
}

function drawHeroPixelArt(x: number, y: number): void {
  if (state.invulnTimer > 0 && Math.floor(state.animTime * 16) % 2 === 0) return
  const bob = state.grounded ? Math.sin(state.animTime * 16) * 2 : 0
  const px = Math.round(x)
  const py = Math.round(y + bob)
  const legSwap = Math.floor(state.animTime * 12) % 2 === 0

  // Tail
  ctx.fillStyle = '#111827'
  ctx.fillRect(px - 10, py + 16 + (legSwap ? -2 : 2), 14, 10)
  ctx.fillStyle = state.hero === 'kitty' ? '#94a3b8' : '#d99b52'
  ctx.fillRect(px - 8, py + 18 + (legSwap ? -2 : 2), 10, 6)

  // Feet
  ctx.fillStyle = state.hero === 'kitty' ? '#64748b' : '#b45309'
  ctx.fillRect(px + (legSwap ? 8 : 12), py + 38, 9, 6)
  ctx.fillRect(px + (legSwap ? 24 : 20), py + 38, 9, 6)
  ctx.fillRect(px + (legSwap ? 40 : 44), py + 38, 9, 6)

  // Pop-tart crust outline & body (inspired by original dig1.png!)
  ctx.fillStyle = '#09090b'
  ctx.fillRect(px + 2, py + 2, 46, 36)
  ctx.fillStyle = '#f8cfa2'
  ctx.fillRect(px + 5, py + 5, 40, 30)
  ctx.fillStyle = state.hero === 'kitty' ? '#67e8f9' : '#38bdf8'
  ctx.fillRect(px + 9, py + 9, 32, 22)

  // Sprinkles!
  const sprinkles = [
    [13, 13, '#ec4899'], [21, 18, '#facc15'], [29, 12, '#c084fc'],
    [35, 22, '#f43f5e'], [17, 25, '#a855f7'], [27, 26, '#fde047'],
  ] as const
  for (const [sx, sy, col] of sprinkles) {
    ctx.fillStyle = col
    ctx.fillRect(px + sx, py + sy, 4, 4)
  }

  // Head
  const hx = px + 34
  const hy = py + 8
  if (state.hero === 'kitty') {
    // Pointy cat ears
    ctx.fillStyle = '#09090b'
    ctx.fillRect(hx + 2, hy - 8, 8, 10)
    ctx.fillRect(hx + 20, hy - 8, 8, 10)
    ctx.fillStyle = '#cbd5e1'
    ctx.fillRect(hx + 4, hy - 5, 4, 6)
    ctx.fillRect(hx + 22, hy - 5, 4, 6)
    ctx.fillStyle = '#f9a8d4'
    ctx.fillRect(hx + 5, hy - 3, 2, 3)
    ctx.fillRect(hx + 23, hy - 3, 2, 3)

    // Cat face
    ctx.fillStyle = '#09090b'
    ctx.fillRect(hx - 2, hy, 32, 26)
    ctx.fillStyle = '#cbd5e1'
    ctx.fillRect(hx + 1, hy + 3, 26, 20)
    // Whiskers
    ctx.fillStyle = '#09090b'
    ctx.fillRect(hx - 5, hy + 13, 5, 2)
    ctx.fillRect(hx - 5, hy + 17, 5, 2)
    ctx.fillRect(hx + 27, hy + 13, 5, 2)
    ctx.fillRect(hx + 27, hy + 17, 5, 2)
  } else {
    // Original Diggity Dog! Golden face + floppy brown ears + eye patch
    ctx.fillStyle = '#09090b'
    ctx.fillRect(hx - 2, hy, 34, 27)
    ctx.fillStyle = '#fcd34d'
    ctx.fillRect(hx + 1, hy + 3, 28, 21)
    // Eye patch
    ctx.fillStyle = '#92400e'
    ctx.fillRect(hx + 3, hy + 5, 10, 12)
    // Floppy ears
    ctx.fillStyle = '#09090b'
    ctx.fillRect(hx - 8, hy + 4, 9, 20)
    ctx.fillRect(hx + 27, hy + 4, 9, 20)
    ctx.fillStyle = '#b45309'
    ctx.fillRect(hx - 6, hy + 6, 6, 16)
    ctx.fillRect(hx + 28, hy + 6, 6, 16)
  }

  // Eyes, blush, smile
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
    const px = Math.round(plat.x)
    const py = Math.round(plat.y)
    const active = plat.index === state.spokenWordIndex

    // Drop shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)'
    ctx.fillRect(px + 4, py + 6, plat.width, plat.height)

    // Platform body inspired by platform.png purple bricks
    ctx.fillStyle = active ? '#7e22ce' : plat.visited ? '#581c87' : '#6b21a8'
    ctx.fillRect(px, py, plat.width, plat.height)

    // Top castle bevel
    ctx.fillStyle = active ? '#facc15' : '#a855f7'
    ctx.fillRect(px, py, plat.width, 6)
    ctx.fillStyle = active ? '#fef08a' : '#c084fc'
    for (let bx = 0; bx < plat.width; bx += 22) {
      ctx.fillRect(px + bx, py + 6, 11, 5)
    }

    // Crisp outline
    ctx.strokeStyle = active ? '#fde047' : '#2e1065'
    ctx.lineWidth = 3
    ctx.strokeRect(px + 1, py + 1, plat.width - 2, plat.height - 2)

    // Word text
    ctx.fillStyle = active ? '#fef08a' : '#f8fafc'
    ctx.font = '15px "Silkscreen", monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(plat.word, px + plat.width / 2, py + plat.height / 2 + 4, plat.width - 14)

    // Collectible sprinkle star
    if (plat.hasStar && !plat.starTaken) {
      const sx = px + plat.width / 2
      const sy = py - 42 + Math.sin(state.animTime * 5 + plat.index) * 5
      ctx.fillStyle = '#fde047'
      ctx.fillRect(sx - 6, sy - 6, 12, 12)
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(sx - 2, sy - 10, 4, 20)
      ctx.fillRect(sx - 10, sy - 2, 20, 4)
    }
  }
}

function drawCaptionBand(): void {
  if (state.phase === 'title') return
  const start = Math.max(0, state.spokenWordIndex - 3)
  const end = Math.min(state.words.length, start + 10)
  const tokens = state.words.slice(start, end)
  ctx.save()
  ctx.fillStyle = 'rgba(9, 11, 32, 0.72)'
  ctx.fillRect(16, 14, WORLD_W - 32, 42)
  ctx.strokeStyle = 'rgba(165, 180, 252, 0.25)'
  ctx.lineWidth = 2
  ctx.strokeRect(16, 14, WORLD_W - 32, 42)

  ctx.font = '14px "Silkscreen", monospace'
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  let cx = 32
  for (let i = 0; i < tokens.length; i++) {
    const idx = start + i
    const w = tokens[i]!
    const tw = ctx.measureText(w + ' ').width
    if (cx + tw > WORLD_W - 32) break
    ctx.fillStyle = idx === state.spokenWordIndex ? '#facc15' : idx < state.spokenWordIndex ? '#a5b4fc' : '#64748b'
    ctx.fillText(w, cx, 36)
    cx += tw
  }
  ctx.restore()
}

function drawParticles(): void {
  for (const p of state.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife)
    ctx.fillStyle = p.color
    ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size)
  }
  ctx.globalAlpha = 1
}

function render(): void {
  ctx.save()
  ctx.imageSmoothingEnabled = false
  if (state.shakeTimer > 0) {
    ctx.translate((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 8)
  }
  drawBackground()
  drawRainbowTrail()
  drawPlatforms()
  drawHeroPixelArt(state.playerX, state.playerY)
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
      trailHistory.push({ x: state.playerX - 2, y: state.playerY + 4 })
      for (const pt of trailHistory) pt.x -= state.speed * Math.min(0.05, dt)
      if (trailHistory.length > 20) trailHistory.shift()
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

// Controls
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
    activeStory = btn.dataset.story as StoryId
    if (activeStory !== 'custom') {
      restart(activeStory)
      bookDialog.close()
    } else {
      customText.focus()
    }
  })
})

bookDialog.addEventListener('close', () => {
  readRate = Number(rateSelect.value) || 1.0
  if (bookDialog.returnValue === 'apply') {
    restart(customText.value.trim() ? 'custom' : activeStory)
  }
})

kittyBtn.addEventListener('click', () => {
  state.hero = 'kitty'
  syncUrl()
  syncControls()
})

dogBtn.addEventListener('click', () => {
  state.hero = 'dog'
  syncUrl()
  syncControls()
})

modeToggle.addEventListener('click', () => {
  state.mode = state.mode === 'read' ? 'run' : 'read'
  state.baseSpeed = state.mode === 'read' ? 165 : 205
  syncUrl()
  syncControls()
  syncHud()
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
