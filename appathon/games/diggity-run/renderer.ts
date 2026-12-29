/** Retina HiDPI Canvas renderer for Diggity Run.
 * Pairs the living 24-minute day/night world (`worldArt.ts`) with
 * crisp voice-reactive phrase platforms, bookmark ribbons, hero scarf/headphones/blinks,
 * orbiting streak aura, shooting stars, and a clean read-along caption bar.
 */

import type { SkyThemeId } from './catalog'
import {
  PLAYER_H,
  PLAYER_W,
  WORLD_H,
  WORLD_W,
  type DiggityState,
} from './engine'
import {
  cssRgb,
  drawLivingWorld,
  formatWorldClock,
  sampleSkyPalette,
  type SkyPalette,
} from './worldArt'

const RIBBON = ['#ff5ea8', '#fde047']

export interface RenderExtras {
  themeId: SkyThemeId
  /** Continuous `[0, 1)` position in the 24-minute day/night cycle. */
  worldPhase: number
  energy: number
  bands: readonly number[]
  showCaptions: boolean
  isAudiobook: boolean
  chapterTitle: string
  audioStatus: string
  syncLabel: string
  trailHistory: ReadonlyArray<{ x: number; y: number }>
}

export function renderFrame(
  ctx: CanvasRenderingContext2D,
  state: DiggityState,
  extras: RenderExtras,
): void {
  const pal = sampleSkyPalette(extras.worldPhase, extras.themeId)
  const energy = Math.max(0, Math.min(1, extras.energy))

  ctx.save()
  if (state.shakeTimer > 0) {
    ctx.translate((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 7)
  }

  // Living 24-minute parallax skyworld!
  drawLivingWorld(ctx, pal, {
    worldW: WORLD_W,
    worldH: WORLD_H,
    scrollX: state.scrollX,
    animTime: state.animTime,
    energy,
    bands: extras.bands,
    themeId: extras.themeId,
  })

  // Shooting stars (strongest at dusk & midnight!)
  if (pal.nightness > 0.35) {
    for (const s of state.shootingStars) {
      const a = Math.max(0, s.life / s.maxLife) * pal.nightness
      const sg = ctx.createLinearGradient(s.x, s.y, s.x - s.vx * 0.14, s.y - s.vy * 0.14)
      sg.addColorStop(0, `rgba(255, 255, 255, ${a})`)
      sg.addColorStop(1, 'rgba(255, 255, 255, 0)')
      ctx.strokeStyle = sg
      ctx.lineWidth = 2.6
      ctx.beginPath()
      ctx.moveTo(s.x, s.y)
      ctx.lineTo(s.x - s.vx * 0.14, s.y - s.vy * 0.14)
      ctx.stroke()
    }
  }

  // Two-tone bookmark ribbon trailing behind the hero, waving with the voice
  if (state.phase === 'playing' && extras.trailHistory.length > 1) {
    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    const bandH = 8 + energy * 3
    for (let b = 0; b < RIBBON.length; b++) {
      ctx.strokeStyle = RIBBON[b]!
      ctx.lineWidth = bandH
      ctx.globalAlpha = 0.72 + energy * 0.25
      ctx.beginPath()
      for (let i = 0; i < extras.trailHistory.length; i++) {
        const pt = extras.trailHistory[i]!
        const wave = Math.sin(state.animTime * 11 - i * 0.45) * (3 + energy * 2)
        const py = pt.y + 15 + b * 8 + wave
        if (i === 0) ctx.moveTo(pt.x, py)
        else ctx.lineTo(pt.x, py)
      }
      ctx.stroke()
    }
    ctx.restore()
  }

  // Phrase platforms (crisp storybook pills + golden bookmark ribbon on sentence endings!)
  for (const plat of state.platforms) {
    const px = plat.x
    const py = plat.y
    const active = plat.index === state.spokenWordIndex && plat.index >= 0
    const upcoming = plat.index === state.spokenWordIndex + 1 && state.spokenWordIndex >= 0

    ctx.save()
    if (active) {
      ctx.shadowColor = cssRgb(pal.accent)
      ctx.shadowBlur = 18 + energy * 14
    }

    // Soft drop shadow
    ctx.fillStyle = pal.nightness > 0.35 ? 'rgba(0, 0, 0, 0.38)' : 'rgba(15, 23, 42, 0.26)'
    ctx.beginPath()
    ctx.roundRect(px + 3, py + 6, plat.width, plat.height, 12)
    ctx.fill()

    // Gradient pill fill modulated by sky mood
    const grad = ctx.createLinearGradient(0, py, 0, py + plat.height)
    if (active) {
      grad.addColorStop(0, cssRgb(pal.platActiveTop))
      grad.addColorStop(1, cssRgb(pal.platActiveBot))
    } else if (plat.visited) {
      grad.addColorStop(0, cssRgb(pal.platTop, 0.72))
      grad.addColorStop(1, cssRgb(pal.platBot, 0.8))
    } else {
      grad.addColorStop(0, cssRgb(pal.platTop, 0.96))
      grad.addColorStop(1, cssRgb(pal.platBot, 0.98))
    }
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.roundRect(px, py, plat.width, plat.height, 12)
    ctx.fill()

    // Top glass highlight
    ctx.fillStyle = active ? 'rgba(254, 240, 138, 0.34)' : upcoming ? 'rgba(255, 255, 255, 0.24)' : 'rgba(255, 255, 255, 0.14)'
    ctx.beginPath()
    ctx.roundRect(px + 5, py + 3, Math.max(8, plat.width - 10), 9, 5)
    ctx.fill()

    // Border (gold accent on active & sentence ends, soft highlight on upcoming phrase!)
    ctx.strokeStyle = active
      ? cssRgb(pal.accent)
      : plat.sentenceEnd
        ? cssRgb(pal.accent, 0.65)
        : upcoming
          ? 'rgba(255, 255, 255, 0.72)'
          : cssRgb(pal.platBorder, 0.65)
    ctx.lineWidth = active ? 2.6 : upcoming ? 2 : 1.5
    ctx.beginPath()
    ctx.roundRect(px, py, plat.width, plat.height, 12)
    ctx.stroke()

    // Golden bookmark ribbon tucked under sentence endings!
    if (plat.sentenceEnd && plat.width >= 60) {
      const rx = px + plat.width - 18
      const ry = py + plat.height - 2
      ctx.fillStyle = cssRgb(pal.accent, 0.9)
      ctx.beginPath()
      ctx.moveTo(rx, ry)
      ctx.lineTo(rx + 10, ry)
      ctx.lineTo(rx + 10, ry + 11)
      ctx.lineTo(rx + 5, ry + 7)
      ctx.lineTo(rx, ry + 11)
      ctx.closePath()
      ctx.fill()
    }

    // Active progress shimmer bar inside time-synced platform
    if (active && plat.startSec !== undefined && plat.endSec !== undefined && plat.endSec > plat.startSec) {
      const frac = Math.max(0, Math.min(1, (state.clockSec - plat.startSec) / (plat.endSec - plat.startSec)))
      ctx.fillStyle = 'rgba(253, 224, 71, 0.3)'
      ctx.beginPath()
      ctx.roundRect(px + 3, py + plat.height - 8, Math.max(0, (plat.width - 6) * frac), 5, 3)
      ctx.fill()
    }
    ctx.restore()

    if (plat.word) {
      ctx.fillStyle = active ? '#fef08a' : '#f8fafc'
      ctx.font = '700 18px "Fredoka Variable", "Fredoka", system-ui, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(plat.word, px + plat.width / 2, py + plat.height / 2, Math.max(12, plat.width - 18))
    } else {
      // Ambient equalizer pad while audio plays / Whisper syncs window #0.
      const bars = Math.max(3, Math.min(7, Math.floor((plat.width - 16) / 11)))
      const bw = 5
      const gap = 5
      const total = bars * bw + (bars - 1) * gap
      const bx0 = px + (plat.width - total) / 2
      for (let b = 0; b < bars; b++) {
        const bv = active ? Math.max(0.2, extras.bands[b % extras.bands.length] ?? 0.2) : 0.16
        const bh = 6 + bv * 22
        ctx.fillStyle = active ? cssRgb(pal.accent) : 'rgba(255,255,255,0.34)'
        ctx.beginPath()
        ctx.roundRect(bx0 + b * (bw + gap), py + (plat.height - bh) / 2, bw, bh, 3)
        ctx.fill()
      }
    }

    // Rotating 4-point collectible star
    if (plat.hasStar && !plat.starTaken) {
      const sx = px + plat.width / 2
      const sy = py - 42 + Math.sin(state.animTime * 5 + plat.index) * 5
      ctx.save()
      ctx.translate(sx, sy)
      ctx.rotate(Math.sin(state.animTime * 2 + plat.index) * 0.22)
      ctx.shadowColor = '#fde047'
      ctx.shadowBlur = 12 + energy * 10
      ctx.fillStyle = '#fde047'
      ctx.beginPath()
      ctx.arc(0, 0, 7, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(-1.5, -11, 3, 22)
      ctx.fillRect(-11, -1.5, 22, 3)
      ctx.restore()
    }
  }

  // Hero sprite (scarf, headphones, blinking eyes, squash-and-stretch, streak aura!)
  drawHero(ctx, state, energy, extras.isAudiobook, pal)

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
    ctx.strokeStyle = '#090b20'
    ctx.lineWidth = 4
    ctx.strokeText(pop.text, pop.x, pop.y)
    ctx.fillStyle = pop.color
    ctx.fillText(pop.text, pop.x, pop.y)
  }
  ctx.globalAlpha = 1

  // Crisp top caption bar with live world clock
  if (extras.showCaptions) {
    drawCaptionBar(ctx, state, extras, pal)
  }

  ctx.restore()
}

function drawHero(
  ctx: CanvasRenderingContext2D,
  state: DiggityState,
  energy: number,
  isListening: boolean,
  pal: SkyPalette,
): void {
  const bob = state.grounded ? Math.sin(state.animTime * 12) * 2.1 : 0
  const blink = (state.animTime % 4.3) > 4.18
  ctx.save()
  ctx.translate(state.playerX + PLAYER_W / 2, state.playerY + PLAYER_H + bob)
  ctx.rotate((state.tiltDeg * Math.PI) / 180)
  ctx.scale(state.squashX, state.squashY)
  ctx.translate(-PLAYER_W / 2, -PLAYER_H)

  // Golden streak fever ring + orbiting sparkles when combo >= 5!
  if (state.combo >= 5) {
    ctx.save()
    ctx.shadowColor = '#fde047'
    ctx.shadowBlur = 18 + Math.min(18, state.combo)
    ctx.strokeStyle = cssRgb(pal.accent, 0.35 + Math.sin(state.animTime * 6) * 0.15)
    ctx.lineWidth = 2.5
    ctx.beginPath()
    ctx.ellipse(PLAYER_W * 0.5, PLAYER_H * 0.5, 44, 30, 0, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  // Fluttering wind scarf tucked behind the hero
  ctx.save()
  ctx.strokeStyle = '#ff5ea8'
  ctx.lineWidth = 6
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(16, 28)
  ctx.quadraticCurveTo(
    -4,
    24 + Math.sin(state.animTime * 13) * 5,
    -20,
    30 + Math.cos(state.animTime * 11) * 7,
  )
  ctx.stroke()
  ctx.strokeStyle = '#fde047'
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.restore()

  // Tiny legs
  const legSwing = state.grounded ? Math.sin(state.animTime * 18) * 3 : 4
  ctx.fillStyle = '#94a3b8'
  ctx.strokeStyle = '#09090b'
  ctx.lineWidth = 2
  ctx.fillRect(14 + legSwing, 34, 8, 9)
  ctx.strokeRect(14 + legSwing, 34, 8, 9)
  ctx.fillRect(34 - legSwing, 34, 8, 9)
  ctx.strokeRect(34 - legSwing, 34, 8, 9)

  // Storybook body: page block, cloth cover, spine and a gold star
  const cover = state.hero === 'kitty' ? '#6d3fc4' : '#0f7a6c'
  ctx.fillStyle = '#fff6df'
  ctx.strokeStyle = '#09090b'
  ctx.lineWidth = 2.5
  ctx.beginPath()
  ctx.roundRect(8, 8, 40, 29, 3)
  ctx.fill()
  ctx.stroke()
  ctx.strokeStyle = '#c9b48a'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(12, 32.5)
  ctx.lineTo(46, 32.5)
  ctx.moveTo(12, 34.5)
  ctx.lineTo(46, 34.5)
  ctx.stroke()
  ctx.fillStyle = cover
  ctx.strokeStyle = '#09090b'
  ctx.lineWidth = 2.5
  ctx.beginPath()
  ctx.roundRect(6, 3, 42, 27, 3)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)'
  ctx.fillRect(8, 5, 5, 23)
  ctx.fillStyle = '#fcd34d'
  ctx.beginPath()
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 7 : 3
    const a = -Math.PI / 2 + (i * Math.PI) / 5
    ctx.lineTo(24 + Math.cos(a) * r, 16.5 + Math.sin(a) * r)
  }
  ctx.closePath()
  ctx.fill()

  // Head
  const headX = 36
  const headY = 8
  ctx.fillStyle = state.hero === 'kitty' ? '#f59a4a' : '#b98a5e'
  ctx.strokeStyle = '#09090b'
  ctx.lineWidth = 2.5
  ctx.beginPath()
  ctx.roundRect(headX, headY, 28, 26, 5)
  ctx.fill()
  ctx.stroke()

  // Ears
  if (state.hero === 'kitty') {
    ctx.beginPath()
    ctx.moveTo(headX + 2, headY + 2)
    ctx.lineTo(headX + 6, headY - 8)
    ctx.lineTo(headX + 12, headY + 2)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(headX + 16, headY + 2)
    ctx.lineTo(headX + 22, headY - 8)
    ctx.lineTo(headX + 26, headY + 2)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  } else {
    ctx.fillStyle = '#92400e'
    ctx.beginPath()
    ctx.roundRect(headX - 3, headY + 5, 7, 15, 3)
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.roundRect(headX + 24, headY + 5, 7, 15, 3)
    ctx.fill()
    ctx.stroke()
  }

  // Cute headphones with voice-energy pulse ring when listening!
  if (isListening) {
    ctx.strokeStyle = '#facc15'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(headX + 14, headY + 6, 15, Math.PI, 0)
    ctx.stroke()
    ctx.fillStyle = energy > 0.25 ? '#fde047' : '#38bdf8'
    ctx.beginPath()
    ctx.roundRect(headX - 3, headY + 7, 6, 11, 2)
    ctx.fill()
    ctx.beginPath()
    ctx.roundRect(headX + 25, headY + 7, 6, 11, 2)
    ctx.fill()
    if (energy > 0.2) {
      ctx.strokeStyle = `rgba(253, 224, 71, ${(energy * 0.65).toFixed(2)})`
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.arc(headX + 29, headY + 12, 6 + energy * 8, -0.7, 0.7)
      ctx.stroke()
    }
  }

  // Expressive blinking eyes & cheeks
  ctx.fillStyle = '#09090b'
  if (blink) {
    ctx.fillRect(headX + 6, headY + 11, 6, 2)
    ctx.fillRect(headX + 18, headY + 11, 6, 2)
  } else {
    ctx.fillRect(headX + 7, headY + 9, 4, 5)
    ctx.fillRect(headX + 19, headY + 9, 4, 5)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(headX + 8, headY + 9.5, 1.5, 1.5)
    ctx.fillRect(headX + 20, headY + 9.5, 1.5, 1.5)
  }
  ctx.fillStyle = state.hero === 'kitty' ? '#f472b6' : '#fef3c7'
  ctx.fillRect(headX + 4, headY + 16, 4, 3)
  ctx.fillRect(headX + 22, headY + 16, 4, 3)
  ctx.fillStyle = state.hero === 'kitty' ? '#ec4899' : '#09090b'
  ctx.fillRect(headX + 13, headY + 15, 4, 3)

  ctx.restore()
}

function drawCaptionBar(
  ctx: CanvasRenderingContext2D,
  state: DiggityState,
  extras: RenderExtras,
  pal: SkyPalette,
): void {
  const barX = 18
  const barY = 14
  const barW = WORLD_W - 36
  const barH = 44
  ctx.save()
  ctx.fillStyle = 'rgba(10, 12, 34, 0.76)'
  ctx.strokeStyle = cssRgb(pal.platBorder, 0.42)
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.roundRect(barX, barY, barW, barH, 12)
  ctx.fill()
  ctx.stroke()

  const activeIdx = Math.max(0, state.spokenWordIndex)
  const prev = state.words[activeIdx - 1] ?? ''
  const cur = state.words[activeIdx] ?? ''
  const next = state.words[activeIdx + 1] ?? ''
  const hasWords = Boolean(cur || prev || next)

  ctx.font = '600 15px "Inter Variable", "Inter", system-ui, sans-serif'
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'

  if (hasWords) {
    let cursorX = barX + 18
    const midY = barY + barH / 2
    if (prev) {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.58)'
      ctx.fillText(prev, cursorX, midY, 210)
      cursorX += Math.min(210, ctx.measureText(prev).width) + 14
    }
    if (cur) {
      ctx.fillStyle = cssRgb(pal.accent)
      ctx.font = '700 16px "Inter Variable", "Inter", system-ui, sans-serif'
      ctx.fillText(cur, cursorX, midY, 270)
      cursorX += Math.min(270, ctx.measureText(cur).width) + 14
    }
    if (next) {
      ctx.font = '600 15px "Inter Variable", "Inter", system-ui, sans-serif'
      ctx.fillStyle = 'rgba(226, 232, 240, 0.52)'
      ctx.fillText(next, cursorX, midY, Math.max(0, barW - 220 - (cursorX - barX)))
    }
  } else {
    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)'
    ctx.fillText(extras.chapterTitle || 'Diggity Run', barX + 18, barY + barH / 2, barW - 240)
  }

  // Right-hand status & live 24-minute world clock!
  const clock = formatWorldClock(extras.worldPhase)
  const rightIcon = clock.isNight ? '☾' : '☀'
  const badge = extras.syncLabel
    ? `${extras.syncLabel} · ${rightIcon} ${clock.label}`
    : `${rightIcon} ${clock.label}`
  ctx.textAlign = 'right'
  ctx.font = '700 11px "Inter Variable", "Inter", system-ui, sans-serif'
  ctx.fillStyle = extras.isAudiobook ? cssRgb(pal.accent, 0.92) : 'rgba(226, 232, 240, 0.72)'
  ctx.fillText(badge, barX + barW - 14, barY + barH / 2)
  ctx.restore()
}
