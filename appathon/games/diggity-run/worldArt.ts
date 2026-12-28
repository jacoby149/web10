/** Living 24-minute Minecraft-style day/night world art engine for Diggity Run.
 *
 * Pure Canvas 2D painter with zero DOM/network dependencies:
 * - Full 1440-second (24 real minutes) smooth atmospheric cycle across 8 keyframes
 *   (Sunrise → Morning → Noon → Golden Hour → Sunset → Twilight → Midnight → Pre-Dawn).
 * - Modulated subtly by the player's chosen sky mood (`neon`, `library`, `sunset`, `aurora`).
 * - Parallax Milky Way, voice-reactive aurora curtains, sun/moon arcs with god-rays,
 *   lit storybook clouds, distant hot air balloon, flapping bird flocks, paper planes,
 *   snow-capped mountains, swaying pines, Gothic clock-tower skyline with dusk-lit windows,
 *   water-mist reflections, floating paper lanterns, fireflies, and sunlit pollen.
 */

import type { SkyThemeId } from './catalog'

export const DAY_CYCLE_SECONDS = 24 * 60 // Exact Minecraft day/night duration: 24 real minutes.

export interface RGB {
  r: number
  g: number
  b: number
}

export interface SkyPalette {
  phase: number
  /** 0 = full day, 1 = full night (smoothly blended across dawn/dusk). */
  nightness: number
  /** 0 = no sunset glow, 1 = peak golden/coral horizon glow. */
  duskness: number
  skyTop: RGB
  skyMid: RGB
  skyBot: RGB
  horizonGlow: RGB
  cloudLit: RGB
  cloudShade: RGB
  mountainFar: RGB
  mountainMid: RGB
  mountainSnow: RGB
  hill: RGB
  cityFar: RGB
  cityNear: RGB
  windowLit: RGB
  waterTop: RGB
  waterBot: RGB
  sunColor: RGB
  moonColor: RGB
  auroraA: RGB
  auroraB: RGB
  accent: RGB
  platTop: RGB
  platBot: RGB
  platActiveTop: RGB
  platActiveBot: RGB
  platBorder: RGB
}

interface Keyframe {
  phase: number
  nightness: number
  duskness: number
  skyTop: RGB
  skyMid: RGB
  skyBot: RGB
  horizonGlow: RGB
  cloudLit: RGB
  cloudShade: RGB
  mountainFar: RGB
  mountainMid: RGB
  mountainSnow: RGB
  hill: RGB
  cityFar: RGB
  cityNear: RGB
  windowLit: RGB
  waterTop: RGB
  waterBot: RGB
  sunColor: RGB
  moonColor: RGB
}

const rgb = (hex: string): RGB => {
  const n = Number.parseInt(hex.slice(1), 16)
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
const lerpRgb = (a: RGB, b: RGB, t: number): RGB => ({
  r: lerp(a.r, b.r, t),
  g: lerp(a.g, b.g, t),
  b: lerp(a.b, b.b, t),
})
export const cssRgb = (c: RGB, alpha = 1): string =>
  alpha >= 1
    ? `rgb(${Math.round(c.r)} ${Math.round(c.g)} ${Math.round(c.b)})`
    : `rgb(${Math.round(c.r)} ${Math.round(c.g)} ${Math.round(c.b)} / ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`

/** Smooth 24-hour atmospheric keyframes (phase 0.00 = 06:00 Sunrise, 0.25 = 12:00 Noon, 0.50 = 18:00 Sunset, 0.75 = 00:00 Midnight). */
const KEYFRAMES: readonly Keyframe[] = [
  {
    // 06:00 Sunrise
    phase: 0.0,
    nightness: 0.22,
    duskness: 0.92,
    skyTop: rgb('#2b336b'),
    skyMid: rgb('#9b6289'),
    skyBot: rgb('#f7b186'),
    horizonGlow: rgb('#ffd29d'),
    cloudLit: rgb('#ffe3c6'),
    cloudShade: rgb('#825c7c'),
    mountainFar: rgb('#5e4e78'),
    mountainMid: rgb('#3d3258'),
    mountainSnow: rgb('#f7d8cc'),
    hill: rgb('#2b2442'),
    cityFar: rgb('#31284a'),
    cityNear: rgb('#1b1630'),
    windowLit: rgb('#ffd166'),
    waterTop: rgb('#e8997f'),
    waterBot: rgb('#282047'),
    sunColor: rgb('#ffe08a'),
    moonColor: rgb('#f3f4ff'),
  },
  {
    // 09:00 Crisp Morning
    phase: 0.125,
    nightness: 0.0,
    duskness: 0.18,
    skyTop: rgb('#1d6fd6'),
    skyMid: rgb('#55a8f0'),
    skyBot: rgb('#bfe9ff'),
    horizonGlow: rgb('#fff3cf'),
    cloudLit: rgb('#ffffff'),
    cloudShade: rgb('#b6d4f2'),
    mountainFar: rgb('#6f96c4'),
    mountainMid: rgb('#466c9c'),
    mountainSnow: rgb('#f6fbff'),
    hill: rgb('#2f5e6e'),
    cityFar: rgb('#3a5f85'),
    cityNear: rgb('#203a56'),
    windowLit: rgb('#e5f4ff'),
    waterTop: rgb('#66b5e8'),
    waterBot: rgb('#1d446e'),
    sunColor: rgb('#fff4bd'),
    moonColor: rgb('#eef2ff'),
  },
  {
    // 12:00 Bright Noon
    phase: 0.25,
    nightness: 0.0,
    duskness: 0.0,
    skyTop: rgb('#0f5cc4'),
    skyMid: rgb('#3d9be9'),
    skyBot: rgb('#9edbff'),
    horizonGlow: rgb('#e8f7ff'),
    cloudLit: rgb('#ffffff'),
    cloudShade: rgb('#a9cbee'),
    mountainFar: rgb('#5e8ec2'),
    mountainMid: rgb('#3b6496'),
    mountainSnow: rgb('#ffffff'),
    hill: rgb('#275b5c'),
    cityFar: rgb('#30597c'),
    cityNear: rgb('#1a334a'),
    windowLit: rgb('#d8f0ff'),
    waterTop: rgb('#45a6e0'),
    waterBot: rgb('#163c66'),
    sunColor: rgb('#fff8cc'),
    moonColor: rgb('#e6ecff'),
  },
  {
    // 16:00 Golden Hour
    phase: 0.41,
    nightness: 0.08,
    duskness: 0.72,
    skyTop: rgb('#274f91'),
    skyMid: rgb('#a57986'),
    skyBot: rgb('#f8bd75'),
    horizonGlow: rgb('#ffe08f'),
    cloudLit: rgb('#ffebd1'),
    cloudShade: rgb('#8f6d7d'),
    mountainFar: rgb('#64567d'),
    mountainMid: rgb('#41385c'),
    mountainSnow: rgb('#ffe4c4'),
    hill: rgb('#2f2c40'),
    cityFar: rgb('#3a334d'),
    cityNear: rgb('#1e192c'),
    windowLit: rgb('#ffcf6b'),
    waterTop: rgb('#e69f6a'),
    waterBot: rgb('#26223e'),
    sunColor: rgb('#ffdf78'),
    moonColor: rgb('#f5f0ff'),
  },
  {
    // 18:15 Fiery Sunset
    phase: 0.51,
    nightness: 0.35,
    duskness: 1.0,
    skyTop: rgb('#1b1245'),
    skyMid: rgb('#73225f'),
    skyBot: rgb('#f26a5b'),
    horizonGlow: rgb('#ffb463'),
    cloudLit: rgb('#ffc694'),
    cloudShade: rgb('#5e2354'),
    mountainFar: rgb('#482454'),
    mountainMid: rgb('#2d163c'),
    mountainSnow: rgb('#ffa888'),
    hill: rgb('#1d102a'),
    cityFar: rgb('#28163a'),
    cityNear: rgb('#120a21'),
    windowLit: rgb('#ffd46b'),
    waterTop: rgb('#c74d5a'),
    waterBot: rgb('#190d2b'),
    sunColor: rgb('#ff9f54'),
    moonColor: rgb('#f5efff'),
  },
  {
    // 20:30 Blue Hour / Twilight
    phase: 0.61,
    nightness: 0.78,
    duskness: 0.45,
    skyTop: rgb('#0c1138'),
    skyMid: rgb('#2c1c66'),
    skyBot: rgb('#52327a'),
    horizonGlow: rgb('#b65a8a'),
    cloudLit: rgb('#8a68a6'),
    cloudShade: rgb('#2a1d4d'),
    mountainFar: rgb('#271e4e'),
    mountainMid: rgb('#191438'),
    mountainSnow: rgb('#8f8cb8'),
    hill: rgb('#110d29'),
    cityFar: rgb('#1a163d'),
    cityNear: rgb('#0c0a22'),
    windowLit: rgb('#fde067'),
    waterTop: rgb('#3d255e'),
    waterBot: rgb('#0a0820'),
    sunColor: rgb('#ff7e5f'),
    moonColor: rgb('#fef0b3'),
  },
  {
    // 00:00 Starry Midnight
    phase: 0.75,
    nightness: 1.0,
    duskness: 0.0,
    skyTop: rgb('#050922'),
    skyMid: rgb('#101742'),
    skyBot: rgb('#17224d'),
    horizonGlow: rgb('#2d4b7a'),
    cloudLit: rgb('#3b4e7d'),
    cloudShade: rgb('#121a38'),
    mountainFar: rgb('#151d42'),
    mountainMid: rgb('#0d1430'),
    mountainSnow: rgb('#6f85b0'),
    hill: rgb('#080d22'),
    cityFar: rgb('#111838'),
    cityNear: rgb('#070a1d'),
    windowLit: rgb('#fde047'),
    waterTop: rgb('#15234a'),
    waterBot: rgb('#040716'),
    sunColor: rgb('#fff0b3'),
    moonColor: rgb('#fef3c7'),
  },
  {
    // 04:00 Pre-Dawn
    phase: 0.91,
    nightness: 0.72,
    duskness: 0.38,
    skyTop: rgb('#0d1338'),
    skyMid: rgb('#2c2a60'),
    skyBot: rgb('#6f5077'),
    horizonGlow: rgb('#e89999'),
    cloudLit: rgb('#a37e9c'),
    cloudShade: rgb('#2b244b'),
    mountainFar: rgb('#2a244f'),
    mountainMid: rgb('#1c1838'),
    mountainSnow: rgb('#9b93b8'),
    hill: rgb('#130f28'),
    cityFar: rgb('#1e193d'),
    cityNear: rgb('#0f0c24'),
    windowLit: rgb('#ffd97a'),
    waterTop: rgb('#463259'),
    waterBot: rgb('#0b0920'),
    sunColor: rgb('#ffc68a'),
    moonColor: rgb('#eef2ff'),
  },
]

const THEME_MOODS: Record<SkyThemeId, {
  tint: RGB
  tintStrength: number
  auroraA: RGB
  auroraB: RGB
  accent: RGB
  platTop: RGB
  platBot: RGB
  platActiveTop: RGB
  platActiveBot: RGB
  platBorder: RGB
}> = {
  neon: {
    tint: rgb('#3b1d70'),
    tintStrength: 0.14,
    auroraA: rgb('#38bdf8'),
    auroraB: rgb('#f472b6'),
    accent: rgb('#facc15'),
    platTop: rgb('#6d28d9'),
    platBot: rgb('#3b0764'),
    platActiveTop: rgb('#a855f7'),
    platActiveBot: rgb('#6b21a8'),
    platBorder: rgb('#c4b5fd'),
  },
  library: {
    tint: rgb('#5c3018'),
    tintStrength: 0.16,
    auroraA: rgb('#fbbf24'),
    auroraB: rgb('#f97316'),
    accent: rgb('#fde047'),
    platTop: rgb('#8c4516'),
    platBot: rgb('#472008'),
    platActiveTop: rgb('#c26819'),
    platActiveBot: rgb('#7c3a0f'),
    platBorder: rgb('#fde68a'),
  },
  sunset: {
    tint: rgb('#8f2d5e'),
    tintStrength: 0.18,
    auroraA: rgb('#fb923c'),
    auroraB: rgb('#f472b6'),
    accent: rgb('#fed7aa'),
    platTop: rgb('#be185d'),
    platBot: rgb('#6b145a'),
    platActiveTop: rgb('#ec4899'),
    platActiveBot: rgb('#9d174d'),
    platBorder: rgb('#fbcfe8'),
  },
  aurora: {
    tint: rgb('#0c4a5e'),
    tintStrength: 0.16,
    auroraA: rgb('#34d399'),
    auroraB: rgb('#38bdf8'),
    accent: rgb('#6ee7b7'),
    platTop: rgb('#0f766e'),
    platBot: rgb('#114342'),
    platActiveTop: rgb('#14b8a6'),
    platActiveBot: rgb('#0f766e'),
    platBorder: rgb('#99f6e4'),
  },
}

/** Smoothly sample the 24-minute cycle at `phase` in `[0, 1)`. */
export function sampleSkyPalette(rawPhase: number, themeId: SkyThemeId): SkyPalette {
  const phase = ((rawPhase % 1) + 1) % 1
  let a = KEYFRAMES[KEYFRAMES.length - 1]!
  let b = KEYFRAMES[0]!
  for (let i = 0; i < KEYFRAMES.length; i++) {
    const cur = KEYFRAMES[i]!
    const next = KEYFRAMES[(i + 1) % KEYFRAMES.length]!
    const nextPhase = next.phase <= cur.phase ? next.phase + 1 : next.phase
    const p = phase < cur.phase ? phase + 1 : phase
    if (p >= cur.phase && p <= nextPhase) {
      a = cur
      b = next
      break
    }
  }
  const span = b.phase > a.phase ? b.phase - a.phase : b.phase + 1 - a.phase
  const rawT = span > 0 ? ((phase >= a.phase ? phase - a.phase : phase + 1 - a.phase) / span) : 0
  // Smoothstep easing for ultra-silky dawn/dusk transitions.
  const t = rawT * rawT * (3 - 2 * rawT)
  const mood = THEME_MOODS[themeId] ?? THEME_MOODS.neon
  const tint = (c: RGB, strength = mood.tintStrength): RGB => lerpRgb(c, mood.tint, strength)

  return {
    phase,
    nightness: lerp(a.nightness, b.nightness, t),
    duskness: lerp(a.duskness, b.duskness, t),
    skyTop: tint(lerpRgb(a.skyTop, b.skyTop, t)),
    skyMid: tint(lerpRgb(a.skyMid, b.skyMid, t), mood.tintStrength * 0.7),
    skyBot: lerpRgb(a.skyBot, b.skyBot, t),
    horizonGlow: lerpRgb(a.horizonGlow, b.horizonGlow, t),
    cloudLit: lerpRgb(a.cloudLit, b.cloudLit, t),
    cloudShade: lerpRgb(a.cloudShade, b.cloudShade, t),
    mountainFar: tint(lerpRgb(a.mountainFar, b.mountainFar, t), mood.tintStrength * 0.5),
    mountainMid: tint(lerpRgb(a.mountainMid, b.mountainMid, t), mood.tintStrength * 0.5),
    mountainSnow: lerpRgb(a.mountainSnow, b.mountainSnow, t),
    hill: lerpRgb(a.hill, b.hill, t),
    cityFar: lerpRgb(a.cityFar, b.cityFar, t),
    cityNear: lerpRgb(a.cityNear, b.cityNear, t),
    windowLit: lerpRgb(a.windowLit, b.windowLit, t),
    waterTop: lerpRgb(a.waterTop, b.waterTop, t),
    waterBot: lerpRgb(a.waterBot, b.waterBot, t),
    sunColor: lerpRgb(a.sunColor, b.sunColor, t),
    moonColor: lerpRgb(a.moonColor, b.moonColor, t),
    auroraA: mood.auroraA,
    auroraB: mood.auroraB,
    accent: mood.accent,
    platTop: mood.platTop,
    platBot: mood.platBot,
    platActiveTop: mood.platActiveTop,
    platActiveBot: mood.platActiveBot,
    platBorder: mood.platBorder,
  }
}

/** Convert cycle phase `[0, 1)` to a Minecraft-style 24-hour clock string (0.00 = 06:00). */
export function formatWorldClock(rawPhase: number): { label: string; isNight: boolean; period: string } {
  const phase = ((rawPhase % 1) + 1) % 1
  const totalMinutes = Math.floor(((phase * 24 + 6) % 24) * 60)
  const hh = Math.floor(totalMinutes / 60) % 24
  const mm = totalMinutes % 60
  const label = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
  const isNight = hh >= 20 || hh < 5
  const period = hh >= 5 && hh < 8
    ? 'DAWN'
    : hh >= 8 && hh < 15
      ? 'DAY'
      : hh >= 15 && hh < 17
        ? 'GOLDEN'
        : hh >= 17 && hh < 20
          ? 'SUNSET'
          : hh >= 20 && hh < 22
            ? 'DUSK'
            : 'NIGHT'
  return { label, isNight, period }
}

// Deterministic scenery tables (zero GC per frame).
const STARS = Array.from({ length: 112 }, (_, i) => ({
  x: (i * 197.3 + (i % 7) * 19) % 960,
  y: ((i * 83.7) % 310) + 10,
  size: i % 11 === 0 ? 7 : i % 4 === 0 ? 4 : 2.1,
  cross: i % 11 === 0,
  phase: i * 1.13,
  tint: i % 9 === 0 ? '#bae6fd' : i % 7 === 0 ? '#fef08a' : '#ffffff',
}))

const CLOUDS = Array.from({ length: 9 }, (_, i) => ({
  baseX: i * 145 + (i % 3) * 28,
  y: 48 + (i % 4) * 44,
  scale: 0.72 + (i % 3) * 0.24,
  speed: 0.08 + (i % 4) * 0.025,
}))

const BIRDS = Array.from({ length: 6 }, (_, i) => ({
  x: (i * 180) % 960,
  y: 78 + (i % 3) * 34,
  phase: i * 1.7,
  speed: 32 + (i % 3) * 11,
  scale: 0.75 + (i % 3) * 0.18,
}))

const LANTERNS = Array.from({ length: 14 }, (_, i) => ({
  x: (i * 79 + 30) % 960,
  ySeed: (i * 53) % 380,
  speed: 14 + (i % 4) * 5,
  sway: 10 + (i % 3) * 6,
  phase: i * 0.9,
  size: 4 + (i % 3) * 1.6,
}))

const FIREFLIES = Array.from({ length: 24 }, (_, i) => ({
  x: (i * 113 + 20) % 960,
  y: 300 + (i * 47) % 185,
  phase: i * 1.37,
  radius: 1.8 + (i % 3) * 0.75,
}))

const POLLEN = Array.from({ length: 26 }, (_, i) => ({
  x: (i * 149) % 960,
  y: 70 + (i * 97) % 410,
  r: 1.2 + (i % 3) * 0.65,
  phase: i * 1.4,
}))

const FAR_TOWERS = Array.from({ length: 26 }, (_, i) => ({
  x: i * 48,
  w: 34 + (i * 17) % 26,
  h: 68 + (i * 39) % 128,
  roof: i % 5 === 0 ? 'dome' : i % 4 === 0 ? 'spire' : i % 3 === 0 ? 'gable' : 'flat',
}))

const NEAR_TOWERS = Array.from({ length: 19 }, (_, i) => ({
  x: i * 72,
  w: 48 + (i * 23) % 34,
  h: 92 + (i * 47) % 142,
  windows: i % 5 !== 0,
  clock: i % 9 === 3,
  beacon: i % 6 === 2,
  waterTower: i % 7 === 4,
}))

/** Draw the full living 24-minute parallax world behind platforms & hero. */
export function drawLivingWorld(
  ctx: CanvasRenderingContext2D,
  pal: SkyPalette,
  opts: {
    worldW: number
    worldH: number
    scrollX: number
    animTime: number
    energy: number
    bands: readonly number[]
    themeId: SkyThemeId
  },
): void {
  const { worldW: W, worldH: H, scrollX, animTime, energy, bands, themeId } = opts
  const dayness = 1 - pal.nightness

  // 1. Sky dome gradient
  const sky = ctx.createLinearGradient(0, 0, 0, H * 0.86)
  sky.addColorStop(0, cssRgb(pal.skyTop))
  sky.addColorStop(0.56, cssRgb(pal.skyMid))
  sky.addColorStop(1, cssRgb(pal.skyBot))
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, W, H)

  // Warm horizon glow wash during dawn / golden hour / sunset
  if (pal.duskness > 0.04) {
    const hg = ctx.createRadialGradient(W * 0.5, H * 0.78, 30, W * 0.5, H * 0.78, W * 0.68)
    hg.addColorStop(0, cssRgb(pal.horizonGlow, 0.52 * pal.duskness))
    hg.addColorStop(0.55, cssRgb(pal.skyBot, 0.25 * pal.duskness))
    hg.addColorStop(1, cssRgb(pal.skyBot, 0))
    ctx.fillStyle = hg
    ctx.fillRect(0, 0, W, H)
  }

  // 2. Milky Way band & stars at twilight / night
  if (pal.nightness > 0.14) {
    const mwAlpha = (pal.nightness - 0.14) * 0.22
    ctx.save()
    ctx.translate(W * 0.5, H * 0.26)
    ctx.rotate(-0.26)
    const mw = ctx.createLinearGradient(0, -56, 0, 56)
    mw.addColorStop(0, cssRgb(pal.auroraA, 0))
    mw.addColorStop(0.5, cssRgb(pal.auroraA, mwAlpha))
    mw.addColorStop(1, cssRgb(pal.auroraB, 0))
    ctx.fillStyle = mw
    ctx.fillRect(-W * 0.75, -56, W * 1.5, 112)
    ctx.restore()

    // Aurora curtains (strongest in Aurora mood or deep night!)
    const auroraBoost = themeId === 'aurora' ? 1.45 : themeId === 'neon' ? 0.9 : 0.65
    const auroraAlpha = Math.max(0, (pal.nightness - 0.35) * 0.42 * auroraBoost)
    if (auroraAlpha > 0.02) {
      drawAurora(ctx, W, H, animTime, energy, pal, auroraAlpha)
    }

    // Stars
    for (const s of STARS) {
      const sx = ((s.x - scrollX * 0.03) % W + W) % W
      const twinkle = 0.45 + 0.55 * Math.sin(animTime * 2.8 + s.phase)
      const alpha = Math.min(1, pal.nightness * twinkle * (s.cross ? 1 : 0.85))
      ctx.globalAlpha = alpha
      ctx.fillStyle = s.tint
      if (s.cross) {
        ctx.fillRect(sx - s.size, s.y - 0.9, s.size * 2, 1.8)
        ctx.fillRect(sx - 0.9, s.y - s.size, 1.8, s.size * 2)
      } else {
        ctx.beginPath()
        ctx.arc(sx, s.y, s.size * 0.45, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    ctx.globalAlpha = 1
  }

  // 3. Sun & Moon orbital arcs (true Minecraft-style opposite bodies!)
  drawCelestialBodies(ctx, W, H, animTime, energy, bands, pal)

  // 4. Multi-puff storybook clouds (warm rim-light at sunrise/sunset!)
  for (const c of CLOUDS) {
    const cx = ((c.baseX - scrollX * c.speed) % (W + 260) + (W + 260)) % (W + 260) - 130
    drawCloud(ctx, cx, c.y, c.scale, pal)
  }

  // 5. Distant drifting hot air balloon (day / golden hour charm!)
  if (dayness > 0.15) {
    const bx = ((W * 0.82 - (animTime * 6 + scrollX * 0.025)) % (W + 180) + (W + 180)) % (W + 180) - 90
    const by = 135 + Math.sin(animTime * 0.8) * 14
    drawHotAirBalloon(ctx, bx, by, dayness, pal, animTime)
  }

  // 6. Flapping bird flocks during daytime & golden hour
  if (dayness > 0.25) {
    ctx.save()
    ctx.strokeStyle = pal.nightness > 0.25 ? cssRgb(pal.cityFar, 0.72) : 'rgb(30 41 69 / 0.52)'
    ctx.lineWidth = 1.6
    ctx.lineCap = 'round'
    for (const b of BIRDS) {
      const bx = ((b.x + animTime * b.speed - scrollX * 0.08) % (W + 100) + (W + 100)) % (W + 100) - 50
      const by = b.y + Math.sin(animTime * 1.4 + b.phase) * 8
      const flap = Math.sin(animTime * 7.2 + b.phase) * 5 * b.scale
      const span = 7 * b.scale
      ctx.beginPath()
      ctx.moveTo(bx - span, by - flap)
      ctx.quadraticCurveTo(bx - span * 0.4, by - 4 * b.scale, bx, by)
      ctx.quadraticCurveTo(bx + span * 0.4, by - 4 * b.scale, bx + span, by - flap)
      ctx.stroke()
    }
    ctx.restore()
  }

  // 7. Distant snow-capped mountains (2 parallax bands)
  drawMountainRange(ctx, W, H, scrollX * 0.09, H * 0.74, 128, 175, pal.mountainFar, pal.mountainSnow, pal.duskness * 0.65, 1.3)
  drawMountainRange(ctx, W, H, scrollX * 0.16, H * 0.79, 92, 130, pal.mountainMid, pal.mountainSnow, pal.duskness * 0.35, 3.1)

  // 8. Rolling hills & swaying pine trees
  drawPineHills(ctx, W, H, scrollX * 0.24, animTime, pal.hill)

  // 9. Far storybook skyline (domes, spires, gables)
  ctx.fillStyle = cssRgb(pal.cityFar)
  for (const t of FAR_TOWERS) {
    const tx = ((t.x - scrollX * 0.32) % (W + 120) + (W + 120)) % (W + 120) - 60
    const ty = H - t.h - 46
    ctx.fillRect(tx, ty, t.w, t.h + 46)
    if (t.roof === 'dome') {
      ctx.beginPath()
      ctx.arc(tx + t.w * 0.5, ty, t.w * 0.42, Math.PI, 0)
      ctx.fill()
    } else if (t.roof === 'spire') {
      ctx.beginPath()
      ctx.moveTo(tx + t.w * 0.18, ty)
      ctx.lineTo(tx + t.w * 0.5, ty - 28)
      ctx.lineTo(tx + t.w * 0.82, ty)
      ctx.closePath()
      ctx.fill()
    } else if (t.roof === 'gable') {
      ctx.beginPath()
      ctx.moveTo(tx, ty)
      ctx.lineTo(tx + t.w * 0.5, ty - 14)
      ctx.lineTo(tx + t.w, ty)
      ctx.closePath()
      ctx.fill()
    }
  }

  // 10. Near detailed skyline with dusk-lit windows, clock towers, beacons & water towers
  const windowAlpha = Math.max(0.08, Math.min(0.95, pal.nightness * 1.1 + pal.duskness * 0.42))
  for (let i = 0; i < NEAR_TOWERS.length; i++) {
    const t = NEAR_TOWERS[i]!
    const tx = ((t.x - scrollX * 0.46) % (W + 160) + (W + 160)) % (W + 160) - 80
    const ty = H - t.h - 38
    ctx.fillStyle = cssRgb(pal.cityNear)
    ctx.fillRect(tx, ty, t.w, t.h + 38)

    // Subtle roof rim light during dusk / sunrise
    if (pal.duskness > 0.15) {
      ctx.fillStyle = cssRgb(pal.horizonGlow, 0.22 * pal.duskness)
      ctx.fillRect(tx, ty, t.w, 2)
    }

    // Water tower charm
    if (t.waterTower) {
      const wx = tx + t.w * 0.5
      ctx.fillStyle = cssRgb(pal.cityNear)
      ctx.fillRect(wx - 7, ty - 18, 14, 10)
      ctx.fillRect(wx - 5, ty - 8, 2, 8)
      ctx.fillRect(wx + 3, ty - 8, 2, 8)
      ctx.beginPath()
      ctx.moveTo(wx - 9, ty - 18)
      ctx.lineTo(wx, ty - 25)
      ctx.lineTo(wx + 9, ty - 18)
      ctx.closePath()
      ctx.fill()
    }

    // Blinking aviation spire beacon
    if (t.beacon && pal.nightness > 0.25) {
      ctx.fillStyle = cssRgb(pal.cityNear)
      ctx.fillRect(tx + t.w * 0.5 - 1, ty - 24, 2, 24)
      const blink = 0.25 + 0.75 * Math.pow(Math.max(0, Math.sin(animTime * 2.4 + i)), 4)
      ctx.fillStyle = `rgb(255 82 102 / ${(blink * pal.nightness).toFixed(2)})`
      ctx.beginPath()
      ctx.arc(tx + t.w * 0.5, ty - 24, 2.5, 0, Math.PI * 2)
      ctx.fill()
    }

    // Glowing clock tower face
    if (t.clock) {
      const cx = tx + t.w * 0.5
      const cy = ty + 20
      ctx.fillStyle = cssRgb(pal.windowLit, Math.max(0.4, windowAlpha))
      ctx.beginPath()
      ctx.arc(cx, cy, 8, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = cssRgb(pal.cityNear)
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.moveTo(cx, cy)
      ctx.lineTo(cx, cy - 5)
      ctx.moveTo(cx, cy)
      ctx.lineTo(cx + 4, cy + 1)
      ctx.stroke()
    }

    // Warm windows (flicker softly at night & fade gently in daytime)
    if (t.windows) {
      const cols = Math.floor((t.w - 14) / 14)
      const rows = Math.floor((t.h - 22) / 18)
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const seed = (i * 31 + r * 17 + c * 13) % 10
          if (seed < 2) continue
          const shimmer = seed === 5 ? (0.7 + 0.3 * Math.sin(animTime * 3.1 + i + r)) : 1
          ctx.fillStyle = cssRgb(pal.windowLit, windowAlpha * shimmer * (0.4 + (seed % 4) * 0.16))
          ctx.fillRect(tx + 9 + c * 14, ty + 14 + r * 18 + (t.clock ? 22 : 0), 6, 9)
        }
      }
    }
  }

  // 11. Shimmering horizon reflection / harbor water strip at the base
  const waterY = H - 38
  const water = ctx.createLinearGradient(0, waterY, 0, H)
  water.addColorStop(0, cssRgb(pal.waterTop, 0.92))
  water.addColorStop(1, cssRgb(pal.waterBot, 0.98))
  ctx.fillStyle = water
  ctx.fillRect(0, waterY, W, H - waterY)
  for (let i = 0; i < 16; i++) {
    const rx = ((i * 88 - scrollX * 0.52 + Math.sin(animTime * 1.8 + i) * 14) % W + W) % W
    const ry = waterY + 6 + (i % 4) * 7
    const rw = 26 + (i % 3) * 20
    ctx.fillStyle = pal.nightness > 0.45
      ? cssRgb(pal.windowLit, 0.18 + energy * 0.18)
      : cssRgb(pal.sunColor, 0.22)
    ctx.fillRect(rx, ry, rw, 2)
  }

  // 12. Time-specific ambient magic (golden pollen, rising paper lanterns, bobbing fireflies!)
  if (dayness > 0.25) {
    ctx.fillStyle = cssRgb(pal.sunColor, 0.32 * dayness)
    for (const p of POLLEN) {
      const px = ((p.x - scrollX * 0.22 + Math.sin(animTime * 1.2 + p.phase) * 18) % W + W) % W
      const py = ((p.y + Math.cos(animTime * 0.9 + p.phase) * 12) % (H - 42))
      ctx.beginPath()
      ctx.arc(px, py, p.r, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  if (pal.duskness > 0.35) {
    for (const l of LANTERNS) {
      const ly = ((H - 36) - ((animTime * l.speed + l.ySeed) % (H - 10)))
      const lx = ((l.x - scrollX * 0.14 + Math.sin(animTime * 0.9 + l.phase) * l.sway) % W + W) % W
      const a = pal.duskness * Math.min(1, ly / 90) * 0.85
      ctx.save()
      ctx.fillStyle = `rgb(255 190 92 / ${(a * 0.28).toFixed(3)})`
      ctx.beginPath()
      ctx.arc(lx, ly, l.size * 2.4, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = `rgb(255 214 128 / ${a.toFixed(3)})`
      ctx.beginPath()
      ctx.roundRect(lx - l.size * 0.55, ly - l.size * 0.7, l.size * 1.1, l.size * 1.4, 2)
      ctx.fill()
      ctx.restore()
    }
  }

  if (pal.nightness > 0.45) {
    for (const f of FIREFLIES) {
      const pulse = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(animTime * 2.6 + f.phase), 2)
      const fx = ((f.x - scrollX * 0.28 + Math.sin(animTime * 1.1 + f.phase) * 20) % W + W) % W
      const fy = f.y + Math.cos(animTime * 1.5 + f.phase) * 14
      const alpha = (pal.nightness - 0.35) * pulse * (0.8 + energy * 0.35)
      ctx.fillStyle = cssRgb(pal.auroraA, alpha * 0.28)
      ctx.beginPath()
      ctx.arc(fx, fy, f.radius * 3.8, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = `rgb(254 249 195 / ${Math.min(1, alpha).toFixed(3)})`
      ctx.beginPath()
      ctx.arc(fx, fy, f.radius, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

function drawAurora(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  animTime: number,
  energy: number,
  pal: SkyPalette,
  alpha: number,
): void {
  ctx.save()
  for (let band = 0; band < 2; band++) {
    ctx.beginPath()
    const baseY = 78 + band * 46
    ctx.moveTo(0, baseY + 60)
    for (let x = 0; x <= W; x += 28) {
      const wave =
        Math.sin(x * 0.0085 + animTime * (0.45 + band * 0.22) + band * 1.9) * (20 + energy * 18) +
        Math.cos(x * 0.017 - animTime * 0.3) * 9
      ctx.lineTo(x, baseY + wave)
    }
    ctx.lineTo(W, baseY - 78)
    ctx.lineTo(0, baseY - 78)
    ctx.closePath()
    const grad = ctx.createLinearGradient(0, baseY - 68, 0, baseY + 58)
    grad.addColorStop(0, cssRgb(band === 0 ? pal.auroraA : pal.auroraB, 0))
    grad.addColorStop(0.55, cssRgb(band === 0 ? pal.auroraA : pal.auroraB, alpha * (0.85 - band * 0.25)))
    grad.addColorStop(1, cssRgb(band === 0 ? pal.auroraB : pal.auroraA, 0))
    ctx.fillStyle = grad
    ctx.fill()
  }
  ctx.restore()
}

function drawCelestialBodies(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  animTime: number,
  energy: number,
  bands: readonly number[],
  pal: SkyPalette,
): void {
  // Sun arcs from right→left across phase [0, 0.54]
  const sunAngle = pal.phase * Math.PI * 2
  const sunX = W * 0.5 + Math.cos(sunAngle) * W * 0.42
  const sunY = H * 0.72 - Math.sin(sunAngle) * H * 0.54
  if (sunY < H * 0.85) {
    const sunAlpha = Math.max(0, Math.min(1, (H * 0.85 - sunY) / 90))
    ctx.save()
    ctx.globalAlpha = sunAlpha
    // Rotating warm god-rays!
    ctx.translate(sunX, sunY)
    ctx.rotate(animTime * 0.08)
    const rayCount = 12
    for (let i = 0; i < rayCount; i++) {
      ctx.rotate((Math.PI * 2) / rayCount)
      const rayGrad = ctx.createLinearGradient(0, 26, 0, 125 + energy * 45)
      rayGrad.addColorStop(0, cssRgb(pal.sunColor, 0.24))
      rayGrad.addColorStop(1, cssRgb(pal.sunColor, 0))
      ctx.fillStyle = rayGrad
      ctx.beginPath()
      ctx.moveTo(-6, 26)
      ctx.lineTo(6, 26)
      ctx.lineTo(18, 125 + energy * 45)
      ctx.lineTo(-18, 125 + energy * 45)
      ctx.closePath()
      ctx.fill()
    }
    ctx.restore()

    const halo = ctx.createRadialGradient(sunX, sunY, 12, sunX, sunY, 96 + energy * 24)
    halo.addColorStop(0, cssRgb(pal.sunColor, 0.75 * sunAlpha))
    halo.addColorStop(0.5, cssRgb(pal.horizonGlow, 0.28 * sunAlpha))
    halo.addColorStop(1, cssRgb(pal.sunColor, 0))
    ctx.fillStyle = halo
    ctx.beginPath()
    ctx.arc(sunX, sunY, 96 + energy * 24, 0, Math.PI * 2)
    ctx.fill()

    ctx.fillStyle = cssRgb(pal.sunColor, sunAlpha)
    ctx.beginPath()
    ctx.arc(sunX, sunY, 27 + energy * 3, 0, Math.PI * 2)
    ctx.fill()
  }

  // Moon arcs opposite the sun across phase [0.5, 1.0]
  const moonAngle = (pal.phase + 0.5) * Math.PI * 2
  const moonX = W * 0.5 + Math.cos(moonAngle) * W * 0.41
  const moonY = H * 0.72 - Math.sin(moonAngle) * H * 0.52
  if (moonY < H * 0.85) {
    const moonAlpha = Math.max(0, Math.min(1, ((H * 0.85 - moonY) / 90) * Math.max(0.15, pal.nightness)))
    const glow = ctx.createRadialGradient(moonX, moonY, 10, moonX, moonY, 76 + energy * 32)
    glow.addColorStop(0, cssRgb(pal.moonColor, 0.48 * moonAlpha))
    glow.addColorStop(1, cssRgb(pal.moonColor, 0))
    ctx.fillStyle = glow
    ctx.beginPath()
    ctx.arc(moonX, moonY, 76 + energy * 32, 0, Math.PI * 2)
    ctx.fill()

    // Live narrator spectrum halo around the moon!
    if (bands.length > 0 && moonAlpha > 0.2) {
      ctx.save()
      ctx.globalAlpha = moonAlpha * 0.85
      for (let i = 0; i < 12; i++) {
        const amp = Math.max(0.08, bands[i] ?? 0.08)
        const ang = (i / 12) * Math.PI * 2 + animTime * 0.22
        const r0 = 33
        const r1 = r0 + 5 + amp * 26
        ctx.strokeStyle = i % 2 === 0 ? cssRgb(pal.auroraA) : cssRgb(pal.auroraB)
        ctx.lineWidth = 3
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(moonX + Math.cos(ang) * r0, moonY + Math.sin(ang) * r0)
        ctx.lineTo(moonX + Math.cos(ang) * r1, moonY + Math.sin(ang) * r1)
        ctx.stroke()
      }
      ctx.restore()
    }

    ctx.save()
    ctx.globalAlpha = moonAlpha
    ctx.fillStyle = cssRgb(pal.moonColor)
    ctx.beginPath()
    ctx.arc(moonX, moonY, 26, 0, Math.PI * 2)
    ctx.fill()
    // Carve crescent smoothly using the sky zenith tone so it blends into the sky glow.
    ctx.fillStyle = cssRgb(lerpRgb(pal.skyTop, pal.skyMid, 0.35))
    ctx.beginPath()
    ctx.arc(moonX + 10, moonY - 5, 21, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }
}

function drawCloud(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, pal: SkyPalette): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(scale, scale)
  // Soft shade puff underneath
  ctx.fillStyle = cssRgb(pal.cloudShade, pal.nightness > 0.65 ? 0.36 : 0.62)
  ctx.beginPath()
  ctx.ellipse(0, 7, 46, 13, 0, 0, Math.PI * 2)
  ctx.fill()
  // Lit upper puffs
  ctx.fillStyle = cssRgb(pal.cloudLit, pal.nightness > 0.65 ? 0.28 : 0.88)
  ctx.beginPath()
  ctx.arc(-24, 1, 16, 0, Math.PI * 2)
  ctx.arc(-3, -6, 22, 0, Math.PI * 2)
  ctx.arc(20, 0, 17, 0, Math.PI * 2)
  ctx.arc(34, 5, 11, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function drawHotAirBalloon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  alpha: number,
  pal: SkyPalette,
  animTime: number,
): void {
  ctx.save()
  ctx.globalAlpha = Math.min(0.88, alpha * 0.9)
  ctx.translate(x, y)
  // Envelope
  ctx.fillStyle = '#f43f5e'
  ctx.beginPath()
  ctx.arc(0, 0, 14, Math.PI * 0.85, Math.PI * 2.15)
  ctx.lineTo(5, 16)
  ctx.lineTo(-5, 16)
  ctx.closePath()
  ctx.fill()
  // Decorative gold stripe
  ctx.fillStyle = cssRgb(pal.accent)
  ctx.beginPath()
  ctx.ellipse(0, 1, 6, 13, 0, 0, Math.PI * 2)
  ctx.fill()
  // Ropes & basket
  ctx.strokeStyle = 'rgb(30 27 75 / 0.7)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(-4, 16)
  ctx.lineTo(-3, 24)
  ctx.moveTo(4, 16)
  ctx.lineTo(3, 24)
  ctx.stroke()
  // Tiny burner flicker at dawn/dusk
  if (pal.duskness > 0.25 && Math.sin(animTime * 4) > 0.45) {
    ctx.fillStyle = '#fde047'
    ctx.beginPath()
    ctx.arc(0, 19, 2.2, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.fillStyle = '#78350f'
  ctx.fillRect(-4, 24, 8, 6)
  ctx.restore()
}

function drawMountainRange(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  offset: number,
  baseY: number,
  amp: number,
  step: number,
  color: RGB,
  snowColor: RGB,
  snowAlpha: number,
  seed: number,
): void {
  const start = Math.floor(offset / step) - 1
  const count = Math.ceil(W / step) + 3
  ctx.fillStyle = cssRgb(color)
  ctx.beginPath()
  ctx.moveTo(0, H)
  const peaks: Array<{ x: number; y: number }> = []
  for (let i = 0; i < count; i++) {
    const idx = start + i
    const x = idx * step - offset
    const h = amp * (0.42 + 0.58 * Math.abs(Math.sin(idx * 1.43 + seed)))
    const y = baseY - h
    peaks.push({ x, y })
    ctx.lineTo(x, y)
  }
  ctx.lineTo(W, H)
  ctx.closePath()
  ctx.fill()

  // Warm snow-cap trim on the tallest peaks
  if (snowAlpha > 0.05) {
    ctx.fillStyle = cssRgb(snowColor, snowAlpha)
    for (let i = 1; i < peaks.length - 1; i++) {
      const p = peaks[i]!
      if (p.y < baseY - amp * 0.72) {
        ctx.beginPath()
        ctx.moveTo(p.x, p.y)
        ctx.lineTo(p.x - 16, p.y + 22)
        ctx.lineTo(p.x - 4, p.y + 16)
        ctx.lineTo(p.x + 6, p.y + 24)
        ctx.lineTo(p.x + 17, p.y + 20)
        ctx.closePath()
        ctx.fill()
      }
    }
  }
}

function drawPineHills(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  offset: number,
  animTime: number,
  color: RGB,
): void {
  ctx.fillStyle = cssRgb(color)
  ctx.beginPath()
  ctx.moveTo(0, H)
  for (let x = 0; x <= W; x += 24) {
    const y = H - 82 + Math.sin((x + offset) * 0.011) * 18 + Math.cos((x + offset) * 0.023) * 8
    ctx.lineTo(x, y)
  }
  ctx.lineTo(W, H)
  ctx.closePath()
  ctx.fill()

  // Gentle swaying pine silhouettes along the hilltops
  const treeStep = 56
  const start = Math.floor(offset / treeStep) - 1
  const count = Math.ceil(W / treeStep) + 3
  for (let i = 0; i < count; i++) {
    const idx = start + i
    if (Math.abs(idx * 17) % 3 === 0) continue
    const tx = idx * treeStep - offset
    const ty = H - 82 + Math.sin((tx + offset) * 0.011) * 18 + Math.cos((tx + offset) * 0.023) * 8
    const h = 18 + (Math.abs(idx * 23) % 14)
    const sway = Math.sin(animTime * 1.4 + idx) * 1.5
    ctx.beginPath()
    ctx.moveTo(tx + sway, ty - h)
    ctx.lineTo(tx - 8, ty + 2)
    ctx.lineTo(tx + 8, ty + 2)
    ctx.closePath()
    ctx.fill()
  }
}
