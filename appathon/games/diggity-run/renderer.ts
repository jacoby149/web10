/** Retina HiDPI Canvas renderer for Diggity Run.
 * Visualizes live narrator voice energy (from Web Audio AnalyserNode), 4 curated sky themes,
 * parallax cityscapes, shooting stars, squash-and-stretch hero sprites, phrase platforms,
 * and an optional crisp read-along caption band.
 */

import { SKY_THEMES, type SkyThemeId } from './catalog'
import {
  PLAYER_H,
  PLAYER_W,
  RAINBOW,
  WORLD_H,
  WORLD_W,
  type DiggityState,
} from './engine'

export interface RenderExtras {
  themeId: SkyThemeId
  energy: number
  bands: readonly number[]
  showCaptions: boolean
  isAudiobook: boolean
  chapterTitle: string
  audioStatus: string
  syncLabel: string
  trailHistory: ReadonlyArray<{ x: number; y: number }>
}

const STARS = Array.from({ length: 78 }, (_, i) => ({
  x: (i * 197.3) % WORLD_W,
  y: ((i * 83.7) % 270) + 14,
  size: i % 5 === 0 ? 7 : i % 3 === 0 ? 4 : 2.5,
  cross: i % 5 === 0,
  phase: i * 0.9,
}))

const FAR_TOWERS = Array.from({ length: 24 }, (_, i) => ({
  x: i * 52,
  w: 36 + (i * 17) % 28,
  h: 72 + (i * 39) % 130,
}))

const NEAR_TOWERS = Array.from({ length: 18 }, (_, i) => ({
  x: i * 74,
  w: 48 + (i * 23) % 34,
  h: 98 + (i * 47) % 146,
  windows: i % 3 !== 0,
}))

const DUST = Array.from({ length: 22 }, (_, i) => ({
  x: (i * 149) % WORLD_W,
  y: 70 + (i * 97) % 390,
  r: 1.4 + (i % 3) * 0.8,
  phase: i * 1.4,
}))

export function renderFrame(
  ctx: CanvasRenderingContext2D,
  state: DiggityState,
  extras: RenderExtras,
): void {
  const theme = SKY_THEMES[extras.themeId] ?? SKY_THEMES.neon
  const energy = Math.max(0, Math.min(1, extras.energy))

  ctx.save()
  if (state.shakeTimer > 0) {
    ctx.translate((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 7)
  }

  // Sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, WORLD_H)
  sky.addColorStop(0, theme.skyTop)
  sky.addColorStop(0.52, theme.skyMid)
  sky.addColorStop(1, theme.skyBot)
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, WORLD_W, WORLD_H)

  // Audio-reactive nebula glows
  const glowScale = 1 + energy * 0.25
  const glowA = ctx.createRadialGradient(WORLD_W * 0.26, 128, 10, WORLD_W * 0.26, 128, 250 * glowScale)
  glowA.addColorStop(0, theme.glowA)
  glowA.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = glowA
  ctx.fillRect(0, 0, WORLD_W, WORLD_H)

  const glowB = ctx.createRadialGradient(WORLD_W * 0.78, 102, 10, WORLD_W * 0.78, 102, 230 * glowScale)
  glowB.addColorStop(0, theme.glowB)
  glowB.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = glowB
  ctx.fillRect(0, 0, WORLD_W, WORLD_H)

  // Aurora ribbons when on Aurora theme
  if (extras.themeId === 'aurora') {
    ctx.save()
    ctx.globalAlpha = 0.22 + energy * 0.16
    for (let r = 0; r < 2; r++) {
      const g = ctx.createLinearGradient(0, 60 + r * 55, WORLD_W, 180 + r * 40)
      g.addColorStop(0, '#34d399')
      g.addColorStop(0.5, '#38bdf8')
      g.addColorStop(1, '#a78bfa')
      ctx.strokeStyle = g
      ctx.lineWidth = 34
      ctx.beginPath()
      for (let x = -20; x <= WORLD_W + 20; x += 36) {
        const y = 110 + r * 48 + Math.sin(x * 0.006 + state.animTime * 0.65 + r * 2.1) * 28
        if (x === -20) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.stroke()
    }
    ctx.restore()
  }

  // Moon with circular voice-spectrum aura!
  const moonX = WORLD_W - 116
  const moonY = 104
  if (energy > 0.02 || extras.isAudiobook) {
    const barCount = extras.bands.length
    ctx.save()
    ctx.translate(moonX, moonY)
    for (let b = 0; b < barCount; b++) {
      const v = extras.bands[b] ?? 0
      const angle = (b / barCount) * Math.PI * 2 + state.animTime * 0.25
      const r0 = 36
      const r1 = r0 + 4 + v * 28
      ctx.strokeStyle = RAINBOW[b % RAINBOW.length]!
      ctx.globalAlpha = 0.35 + v * 0.55
      ctx.lineWidth = 3
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(Math.cos(angle) * r0, Math.sin(angle) * r0)
      ctx.lineTo(Math.cos(angle) * r1, Math.sin(angle) * r1)
      ctx.stroke()
    }
    ctx.restore()
  }

  ctx.save()
  ctx.shadowColor = theme.moonGlow
  ctx.shadowBlur = 22 + energy * 24
  ctx.fillStyle = theme.moonFill
  ctx.beginPath()
  ctx.arc(moonX, moonY, 27 + energy * 3, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
  ctx.fillStyle = theme.moonCut
  ctx.beginPath()
  ctx.arc(moonX + 12, moonY - 8, 24, 0, Math.PI * 2)
  ctx.fill()

  // Twinkling Nyan cross-stars
  for (const s of STARS) {
    const sx = ((s.x - state.scrollX * 0.05) % WORLD_W + WORLD_W) % WORLD_W
    const alpha = Math.min(1, 0.38 + 0.5 * Math.sin(state.animTime * 2.8 + s.phase) + energy * 0.2)
    ctx.fillStyle = `rgba(255,255,255,${alpha.toFixed(2)})`
    if (s.cross) {
      const r = s.size * (0.72 + 0.28 * Math.sin(state.animTime * 4 + s.phase))
      ctx.fillRect(sx - r, s.y - 1.2, r * 2, 2.4)
      ctx.fillRect(sx - 1.2, s.y - r, 2.4, r * 2)
    } else {
      ctx.beginPath()
      ctx.arc(sx, s.y, s.size / 2, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // Shooting stars
  for (const s of state.shootingStars) {
    const alpha = Math.max(0, s.life / s.maxLife)
    const nx = s.vx / Math.hypot(s.vx, s.vy)
    const ny = s.vy / Math.hypot(s.vx, s.vy)
    const grad = ctx.createLinearGradient(s.x, s.y, s.x - nx * s.len, s.y - ny * s.len)
    grad.addColorStop(0, `rgba(255,255,255,${(alpha * 0.9).toFixed(2)})`)
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.strokeStyle = grad
    ctx.lineWidth = 2.2
    ctx.beginPath()
    ctx.moveTo(s.x, s.y)
    ctx.lineTo(s.x - nx * s.len, s.y - ny * s.len)
    ctx.stroke()
  }

  // Layered clouds
  ctx.fillStyle = theme.cloudColor
  for (let i = 0; i < 6; i++) {
    const cx = ((i * 215 - state.scrollX * 0.11) % (WORLD_W + 260) + (WORLD_W + 260)) % (WORLD_W + 260) - 130
    const cy = 316 + (i % 2) * 28
    ctx.beginPath()
    ctx.roundRect(cx, cy, 144, 44, 22)
    ctx.fill()
    ctx.beginPath()
    ctx.arc(cx + 44, cy, 24, 0, Math.PI * 2)
    ctx.arc(cx + 86, cy - 8, 30, 0, Math.PI * 2)
    ctx.fill()
  }

  // Far skyline
  ctx.fillStyle = theme.farTower
  for (const t of FAR_TOWERS) {
    const tx = ((t.x - state.scrollX * 0.18) % (WORLD_W + 240) + (WORLD_W + 240)) % (WORLD_W + 240) - 80
    ctx.fillRect(tx, WORLD_H - t.h - 46, t.w, t.h + 46)
  }

  // Near skyline with warm lit windows
  for (const t of NEAR_TOWERS) {
    const tx = ((t.x - state.scrollX * 0.34) % (WORLD_W + 280) + (WORLD_W + 280)) % (WORLD_W + 280) - 100
    ctx.fillStyle = theme.nearTower
    ctx.fillRect(tx, WORLD_H - t.h - 24, t.w, t.h + 24)
    if (t.windows) {
      ctx.fillStyle = theme.windowColor
      for (let wy = WORLD_H - t.h - 8; wy < WORLD_H - 46; wy += 20) {
        for (let wx = 10; wx < t.w - 14; wx += 14) {
          if (Math.round(wx + wy + t.w) % 3 !== 0) {
            ctx.fillRect(tx + wx, wy, 5, 8)
          }
        }
      }
    }
  }

  // Drifting ambient dust motes
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)'
  for (const d of DUST) {
    const dx = ((d.x - state.scrollX * 0.45) % WORLD_W + WORLD_W) % WORLD_W
    const dy = d.y + Math.sin(state.animTime * 1.4 + d.phase) * 8
    ctx.beginPath()
    ctx.arc(dx, dy, d.r, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.fillStyle = theme.ground
  ctx.fillRect(0, WORLD_H - 34, WORLD_W, 34)

  // Voice-reactive rainbow ribbon trail
  if (extras.trailHistory.length >= 2) {
    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    const bandH = 4.6 + energy * 1.2
    const waveAmp = 2.6 + energy * 5.2
    for (let b = 0; b < RAINBOW.length; b++) {
      ctx.strokeStyle = RAINBOW[b]!
      ctx.lineWidth = bandH
      ctx.globalAlpha = 0.85
      ctx.beginPath()
      for (let i = 0; i < extras.trailHistory.length; i++) {
        const pt = extras.trailHistory[i]!
        const wave = Math.sin(state.animTime * 11 + i * 0.55) * waveAmp
        const py = pt.y + 8 + b * bandH + wave
        if (i === 0) ctx.moveTo(pt.x, py)
        else ctx.lineTo(pt.x, py)
      }
      ctx.stroke()
    }
    ctx.restore()
  }

  // Platforms (crisp phrase pills OR ambient neon sky-pads when streaming audio without text)
  for (const plat of state.platforms) {
    const px = plat.x
    const py = plat.y
    const active = plat.index === state.spokenWordIndex && plat.index >= 0

    ctx.save()
    if (active) {
      ctx.shadowColor = theme.platActiveBorder
      ctx.shadowBlur = 18 + energy * 12
    }

    // Drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)'
    ctx.beginPath()
    ctx.roundRect(px + 3, py + 6, plat.width, plat.height, 12)
    ctx.fill()

    // Gradient pill fill
    const grad = ctx.createLinearGradient(0, py, 0, py + plat.height)
    if (active) {
      grad.addColorStop(0, theme.platActiveTop)
      grad.addColorStop(1, theme.platActiveBot)
    } else if (plat.visited) {
      grad.addColorStop(0, theme.platVisitedTop)
      grad.addColorStop(1, theme.platVisitedBot)
    } else {
      grad.addColorStop(0, theme.platTop)
      grad.addColorStop(1, theme.platBot)
    }
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.roundRect(px, py, plat.width, plat.height, 12)
    ctx.fill()

    // Gloss sheen
    ctx.fillStyle = active ? 'rgba(254, 240, 138, 0.34)' : 'rgba(255, 255, 255, 0.16)'
    ctx.beginPath()
    ctx.roundRect(px + 5, py + 3, plat.width - 10, 9, 5)
    ctx.fill()

    // Border (gold accent on sentence endings!)
    ctx.strokeStyle = active
      ? theme.platActiveBorder
      : plat.sentenceEnd
        ? 'rgba(253, 224, 71, 0.6)'
        : theme.platBorder
    ctx.lineWidth = active ? 2.5 : 1.5
    ctx.beginPath()
    ctx.roundRect(px, py, plat.width, plat.height, 12)
    ctx.stroke()

    // Active progress shimmer bar inside time-synced platform!
    if (active && plat.startSec !== undefined && plat.endSec !== undefined && plat.endSec > plat.startSec) {
      const frac = Math.max(0, Math.min(1, (state.clockSec - plat.startSec) / (plat.endSec - plat.startSec)))
      ctx.fillStyle = 'rgba(253, 224, 71, 0.25)'
      ctx.beginPath()
      ctx.roundRect(px + 2, py + plat.height - 8, (plat.width - 4) * frac, 5, 3)
      ctx.fill()
    }
    ctx.restore()

    if (plat.word) {
      ctx.fillStyle = active ? theme.platActiveText : theme.platText
      ctx.font = '700 18px "Fredoka Variable", "Fredoka", system-ui, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(plat.word, px + plat.width / 2, py + plat.height / 2, plat.width - 20)
    } else {
      // Ambient audiobook pad: render a tiny equalizer pulse inside the pill.
      const bars = 7
      const bw = 5
      const gap = 5
      const total = bars * bw + (bars - 1) * gap
      const bx0 = px + (plat.width - total) / 2
      for (let b = 0; b < bars; b++) {
        const bv = active ? Math.max(0.2, extras.bands[b % extras.bands.length] ?? 0.2) : 0.16
        const bh = 6 + bv * 22
        ctx.fillStyle = active ? theme.platActiveBorder : 'rgba(255,255,255,0.28)'
        ctx.beginPath()
        ctx.roundRect(bx0 + b * (bw + gap), py + (plat.height - bh) / 2, bw, bh, 3)
        ctx.fill()
      }
    }

    // Floating collectible star
    if (plat.hasStar && !plat.starTaken) {
      const sx = px + plat.width / 2
      const sy = py - 42 + Math.sin(state.animTime * 5 + plat.index) * 5
      ctx.save()
      ctx.shadowColor = '#fde047'
      ctx.shadowBlur = 12 + energy * 10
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

  // Hero sprite (with squash-and-stretch + fever glow!)
  drawHero(ctx, state, energy)

  // Particles
  for (const p of state.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife)
    ctx.fillStyle = p.color
    ctx.beginPath()
    ctx.arc(p.x, p.y, p.size / 2, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1

  // Floating combo / +25 popups
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (const pop of state.popups) {
    const a = Math.max(0, pop.life / pop.maxLife)
    ctx.globalAlpha = a
    ctx.font = '700 18px "Fredoka Variable", "Fredoka", system-ui, sans-serif'
    ctx.fillStyle = '#090924'
    ctx.fillText(pop.text, pop.x + 1, pop.y + 2)
    ctx.fillStyle = pop.color
    ctx.fillText(pop.text, pop.x, pop.y)
  }
  ctx.globalAlpha = 1

  // Top caption band (phrase context OR live audiobook chapter pill)
  if (extras.showCaptions && state.phase !== 'title') {
    drawCaptionBand(ctx, state, extras, theme.platActiveBorder)
  }

  ctx.restore()
}

function drawHero(ctx: CanvasRenderingContext2D, state: DiggityState, energy: number): void {
  if (state.invulnTimer > 0 && Math.floor(state.animTime * 16) % 2 === 0) return
  const bob = state.grounded ? Math.sin(state.animTime * 15) * 2 : 0
  const cx = state.playerX + PLAYER_W / 2
  const cy = state.playerY + PLAYER_H / 2 + bob

  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate((state.tiltDeg * Math.PI) / 180)
  ctx.scale(state.squashX, state.squashY)

  const px = -PLAYER_W / 2
  const py = -PLAYER_H / 2
  const legSwap = Math.floor(state.animTime * 12) % 2 === 0

  // Fever / voice aura
  const fever = state.combo >= 10
  const auraR = (fever ? 56 : 46) + energy * 10
  const aura = ctx.createRadialGradient(0, 0, 8, 0, 0, auraR)
  aura.addColorStop(
    0,
    fever
      ? 'rgba(250, 204, 21, 0.5)'
      : state.hero === 'kitty'
        ? 'rgba(255, 94, 168, 0.38)'
        : 'rgba(56, 189, 248, 0.36)',
  )
  aura.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = aura
  ctx.beginPath()
  ctx.arc(0, 0, auraR, 0, Math.PI * 2)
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

  // Pop-Tart crust & frosting
  ctx.fillStyle = '#09090b'
  ctx.fillRect(px + 2, py + 2, 46, 36)
  ctx.fillStyle = '#f8cfa2'
  ctx.fillRect(px + 5, py + 5, 40, 30)
  ctx.fillStyle = state.hero === 'kitty' ? '#ff99cc' : '#38bdf8'
  ctx.fillRect(px + 9, py + 9, 32, 22)

  // Sprinkles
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
    const earFlop = state.grounded ? 0 : Math.min(4, Math.max(-3, -state.vy * 0.008))
    ctx.fillStyle = '#09090b'
    ctx.fillRect(hx - 2, hy, 34, 27)
    ctx.fillStyle = '#fcd34d'
    ctx.fillRect(hx + 1, hy + 3, 28, 21)
    ctx.fillStyle = '#92400e'
    ctx.fillRect(hx + 3, hy + 5, 10, 12)
    ctx.fillStyle = '#09090b'
    ctx.fillRect(hx - 8, hy + 4 + earFlop, 9, 20)
    ctx.fillRect(hx + 27, hy + 4 + earFlop, 9, 20)
    ctx.fillStyle = '#b45309'
    ctx.fillRect(hx - 6, hy + 6 + earFlop, 6, 16)
    ctx.fillRect(hx + 28, hy + 6 + earFlop, 6, 16)
  }

  // Eyes, blush & smile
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

  // Tiny cozy headphones while streaming a real audiobook!
  if (state.storyId === 'audiobook') {
    ctx.strokeStyle = '#facc15'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(hx + 14, hy + 6, 18, Math.PI * 1.1, Math.PI * 1.9)
    ctx.stroke()
    ctx.fillStyle = '#facc15'
    ctx.beginPath()
    ctx.roundRect(hx - 6, hy + 7, 5, 11, 2)
    ctx.roundRect(hx + 29, hy + 7, 5, 11, 2)
    ctx.fill()
  }

  ctx.restore()
}

function drawCaptionBand(
  ctx: CanvasRenderingContext2D,
  state: DiggityState,
  extras: RenderExtras,
  accent: string,
): void {
  ctx.save()
  ctx.fillStyle = 'rgba(9, 11, 36, 0.78)'
  ctx.beginPath()
  ctx.roundRect(18, 14, WORLD_W - 36, 52, 14)
  ctx.fill()
  ctx.strokeStyle = 'rgba(196, 181, 253, 0.28)'
  ctx.lineWidth = 1.5
  ctx.stroke()

  const hasText = state.words.some((w) => w.length > 0)
  if (!hasText) {
    // Clean audiobook status bar with live audio-spectrum mini bars
    const bx = 36
    for (let i = 0; i < 8; i++) {
      const bv = Math.max(0.18, extras.bands[i % extras.bands.length] ?? 0.18)
      const bh = 6 + bv * 22
      ctx.fillStyle = accent
      ctx.beginPath()
      ctx.roundRect(bx + i * 7, 40 - bh / 2, 4, bh, 2)
      ctx.fill()
    }
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#f8fafc'
    ctx.font = '600 16px "Inter Variable", "Inter", system-ui, sans-serif'
    ctx.fillText(extras.chapterTitle || state.storyTitle, 108, 40, WORLD_W - 290)

    ctx.textAlign = 'right'
    ctx.fillStyle = accent
    ctx.font = '600 12px "Inter Variable", "Inter", system-ui, sans-serif'
    ctx.fillText(extras.syncLabel || extras.audioStatus, WORLD_W - 36, 40)
    ctx.restore()
    return
  }

  const active = Math.max(0, state.spokenWordIndex)
  const start = Math.max(0, active - 1)
  const end = Math.min(state.words.length, start + 3)

  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  let cx = 36
  const maxRight = extras.syncLabel ? WORLD_W - 140 : WORLD_W - 36

  for (let idx = start; idx < end; idx++) {
    const phrase = state.words[idx] ?? ''
    if (!phrase) continue
    const isActive = idx === active
    ctx.font = isActive
      ? '700 17px "Inter Variable", "Inter", system-ui, sans-serif'
      : '500 15px "Inter Variable", "Inter", system-ui, sans-serif'
    ctx.fillStyle = isActive ? '#fde047' : idx < active ? '#c4b5fd' : '#94a3b8'
    const tw = ctx.measureText(phrase + '  ').width
    if (cx + tw > maxRight && idx > start) break
    ctx.fillText(phrase, cx, 40, Math.max(80, maxRight - cx))
    cx += tw + 6
  }

  if (extras.syncLabel) {
    ctx.textAlign = 'right'
    ctx.fillStyle = 'rgba(250, 204, 21, 0.9)'
    ctx.font = '600 11px "Inter Variable", "Inter", system-ui, sans-serif'
    ctx.fillText(extras.syncLabel, WORLD_W - 34, 40)
  }

  ctx.restore()
}
