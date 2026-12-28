import { describe, expect, it } from 'vitest'
import {
  BASE_PADDLE_WIDTH,
  BOARD_HEIGHT,
  LASER_COOLDOWN,
  MAX_BALLS,
  MAX_LIVES,
  NARROW_PADDLE_WIDTH,
  POWERUP_BONUS_SCORE,
  POWERUP_HEIGHT,
  POWERUP_META,
  POWERUP_PITY_BRICKS,
  POWERUP_WIDTH,
  SLOW_SPEED_FACTOR,
  WIDE_PADDLE_WIDTH,
  applyPowerUp,
  baseBallSpeed,
  createGame,
  fireLaser,
  getAllBalls,
  hasCaughtBall,
  launchBall,
  movePaddle,
  stepGame,
  togglePause,
} from './engine'

describe('Brick Breaker engine', () => {
  it('creates a ready game with bricks, lives, and attached ball', () => {
    const game = createGame(1)
    expect(game.status).toBe('ready')
    expect(game.lives).toBe(3)
    expect(game.bricks.length).toBeGreaterThan(20)
    expect(game.ballAttached).toBe(true)
    expect(game.extraBalls).toEqual([])
    expect(game.powerUps).toEqual([])
    expect(game.lasers).toEqual([])
  })

  it('clamps paddle movement and carries the ball while attached', () => {
    const game = createGame(1)
    const left = movePaddle(game, -999)
    expect(left.paddle.x).toBe(0)
    expect(left.ball.x).toBe(left.paddle.w / 2)
    const right = movePaddle(game, 9999)
    expect(right.paddle.x).toBe(game.width - game.paddle.w)
  })

  it('launches, moves, pauses, and resumes', () => {
    let game = launchBall(createGame(1))
    expect(game.status).toBe('playing')
    expect(game.ballAttached).toBe(false)
    const y0 = game.ball.y
    game = stepGame(game, 0.04)
    expect(game.ball.y).toBeLessThan(y0)
    game = togglePause(game)
    expect(game.status).toBe('paused')
    const pausedY = game.ball.y
    game = stepGame(game, 0.04)
    expect(game.ball.y).toBe(pausedY)
    game = togglePause(game)
    expect(game.status).toBe('playing')
  })

  it('breaks bricks on impact and advances score', () => {
    let game = launchBall(createGame(1))
    const target = game.bricks[game.bricks.length - 1]!
    game = {
      ...game,
      ball: { x: target.x + target.w / 2, y: target.y + target.h + 4, vx: 0, vy: -240, r: 8 },
    }
    const next = stepGame(game, 0.02)
    expect(next.score).toBeGreaterThan(0)
    expect(next.bricks.length).toBe(game.bricks.length - 1)
  })

  it('loses a life when ball drops below the board and ends at zero lives', () => {
    let game = launchBall(createGame(1))
    game = { ...game, ball: { ...game.ball, y: BOARD_HEIGHT + 20, vy: 200 }, lives: 1 }
    const lost = stepGame(game, 0.02)
    expect(lost.lives).toBe(0)
    expect(lost.status).toBe('lost')
  })

  it('spawns a power-up drop when rng hits and guarantees one via pity counter', () => {
    let game = launchBall(createGame(1))
    const target = game.bricks[game.bricks.length - 1]!
    game = {
      ...game,
      ball: { x: target.x + target.w / 2, y: target.y + target.h + 4, vx: 0, vy: -240, r: 8 },
    }
    const dropped = stepGame(game, 0.02, () => 0)
    expect(dropped.powerUps.length).toBe(1)
    expect(dropped.powerUps[0]!.type).toBe('expand')
    expect(dropped.bricksSinceDrop).toBe(0)

    const pityGame = { ...game, bricksSinceDrop: POWERUP_PITY_BRICKS - 1 }
    const pityDropped = stepGame(pityGame, 0.02, () => 0.95)
    expect(pityDropped.powerUps.length).toBe(1)
    expect(pityDropped.bricksSinceDrop).toBe(0)
  })

  it('skips extra-life drops when already at max lives', () => {
    let game = launchBall(createGame(1))
    const target = game.bricks[game.bricks.length - 1]!
    game = {
      ...game,
      lives: MAX_LIVES,
      ball: { x: target.x + target.w / 2, y: target.y + target.h + 4, vx: 0, vy: -240, r: 8 },
      bricksSinceDrop: POWERUP_PITY_BRICKS - 1,
    }
    // 0.999 picks the last entry in the pool; with `life` filtered out, that is `shrink`.
    const next = stepGame(game, 0.02, () => 0.999)
    expect(next.powerUps.length).toBe(1)
    expect(next.powerUps[0]!.type).not.toBe('life')
  })

  it('collects falling capsules on paddle overlap and awards bonus score', () => {
    let game = launchBall(createGame(1))
    game = {
      ...game,
      powerUps: [{
        id: 42,
        type: 'expand',
        x: game.paddle.x + game.paddle.w / 2 - POWERUP_WIDTH / 2,
        y: game.paddle.y - POWERUP_HEIGHT + 2,
        w: POWERUP_WIDTH,
        h: POWERUP_HEIGHT,
        vy: 165,
      }],
    }
    const next = stepGame(game, 0.02, () => 0.99)
    expect(next.powerUps).toEqual([])
    expect(next.paddle.w).toBe(WIDE_PADDLE_WIDTH)
    expect(next.score).toBe(POWERUP_BONUS_SCORE)
    expect(next.pickupSeq).toBe(1)
    expect(next.lastPickup?.type).toBe('expand')
  })

  it('expands, shrinks (mutually exclusive), clamps, and restores paddle width on expiry', () => {
    let game = movePaddle(launchBall(createGame(1)), 9999)
    game = applyPowerUp(game, 'expand')
    expect(game.paddle.w).toBe(WIDE_PADDLE_WIDTH)
    expect(game.paddle.x + game.paddle.w).toBeLessThanOrEqual(game.width)
    expect(game.effects.shrink).toBe(0)

    game = applyPowerUp(game, 'shrink')
    expect(game.paddle.w).toBe(NARROW_PADDLE_WIDTH)
    expect(game.effects.expand).toBe(0)

    game = { ...game, effects: { ...game.effects, shrink: 0.02 } }
    const expired = stepGame(game, 0.03)
    expect(expired.effects.shrink).toBe(0)
    expect(expired.paddle.w).toBe(BASE_PADDLE_WIDTH)
  })

  it('splits into multi-ball capped at MAX_BALLS and survives losing one ball', () => {
    let game = launchBall(createGame(1))
    game = applyPowerUp(game, 'multi')
    expect(getAllBalls(game).length).toBe(3)

    // Repeat multi-ball several times to confirm MAX_BALLS cap.
    game = applyPowerUp(applyPowerUp(game, 'multi'), 'multi')
    expect(getAllBalls(game).length).toBe(MAX_BALLS)

    // Drop the primary ball while one extra ball stays on screen.
    game = {
      ...game,
      ball: { x: 200, y: BOARD_HEIGHT + 40, vx: 0, vy: 200, r: 8, caughtOffset: null },
      extraBalls: [{ x: 200, y: 300, vx: 50, vy: -200, r: 8, caughtOffset: null }],
    }
    const survived = stepGame(game, 0.02)
    expect(survived.lives).toBe(3)
    expect(survived.status).toBe('playing')
    expect(survived.extraBalls).toEqual([])
    expect(survived.ball.y).toBeLessThan(300)
  })

  it('catches balls on the paddle, carries them, launches on demand, and auto-releases on expiry', () => {
    let game = applyPowerUp(launchBall(createGame(1)), 'catch')
    const p = game.paddle
    game = {
      ...game,
      ball: { x: p.x + p.w / 2 + 12, y: p.y - 4, vx: 0, vy: 260, r: 8, caughtOffset: null },
    }
    const caught = stepGame(game, 0.02)
    expect(hasCaughtBall(caught)).toBe(true)
    expect(caught.status).toBe('playing')
    expect(caught.ball.vy).toBe(0)

    const moved = movePaddle(caught, 40)
    expect(moved.ball.x).toBeCloseTo(moved.paddle.x + moved.paddle.w / 2 + 12, 3)

    const released = launchBall(moved)
    expect(hasCaughtBall(released)).toBe(false)
    expect(released.ball.vy).toBeLessThan(0)

    // Auto-release when catch timer runs out.
    const expiring = { ...moved, effects: { ...moved.effects, catch: 0.01 } }
    const autoReleased = stepGame(expiring, 0.02)
    expect(autoReleased.effects.catch).toBe(0)
    expect(hasCaughtBall(autoReleased)).toBe(false)
    expect(autoReleased.ball.vy).toBeLessThan(0)
  })

  it('auto-fires lasers, respects cooldown, and destroys bricks with laser bolts', () => {
    let game = applyPowerUp(launchBall(createGame(1)), 'laser')
    expect(game.laserCooldown).toBe(0)
    const fired = fireLaser(game)
    expect(fired.lasers.length).toBe(2)
    expect(fired.laserCooldown).toBe(LASER_COOLDOWN)
    expect(fireLaser(fired).lasers.length).toBe(2)

    const target = game.bricks[game.bricks.length - 1]!
    const hitting = {
      ...fired,
      ball: { x: 200, y: 500, vx: 0, vy: -100, r: 8 },
      lasers: [{ id: 99, x: target.x + target.w / 2 - 2, y: target.y + target.h + 2, w: 4, h: 14, vy: -680 }],
    }
    const afterHit = stepGame(hitting, 0.02, () => 0.99)
    expect(afterHit.bricks.length).toBe(game.bricks.length - 1)
    expect(afterHit.score).toBe(100)
    expect(afterHit.lasers.length).toBe(0)

    // Auto-fires once cooldown hits 0.
    const readyAuto = { ...afterHit, laserCooldown: 0.01 }
    const autoFired = stepGame(readyAuto, 0.02, () => 0.99)
    expect(autoFired.lasers.length).toBe(2)
  })

  it('fireball pierces through and instant-breaks multi-hit bricks without bouncing', () => {
    let game = applyPowerUp(launchBall(createGame(1)), 'fire')
    const silver = game.bricks.find((b) => b.maxHp === 2)!
    const vy = -240
    // Keep a distant brick so clearing the silver brick doesn't trigger level-clear bonus.
    const anchor = { ...silver, id: 999, x: 24, y: 72 }
    const isolated = {
      ...game,
      bricks: [silver, anchor],
      ball: { x: silver.x + silver.w / 2, y: silver.y + silver.h + 4, vx: 30, vy, r: 8, caughtOffset: null },
    }
    const next = stepGame(isolated, 0.02, () => 0.99)
    expect(next.bricks).toEqual([anchor])
    expect(next.ball.vy).toBe(vy)
    expect(next.score).toBe(100)

    // With the full wall, the same radius-8 fireball overlaps and pierces straight through two bricks.
    const stacked = {
      ...game,
      ball: { x: silver.x + silver.w / 2, y: silver.y + silver.h + 4, vx: 30, vy, r: 8, caughtOffset: null },
    }
    const pierced = stepGame(stacked, 0.02, () => 0.99)
    expect(pierced.bricks.find((b) => b.id === silver.id)).toBeUndefined()
    expect(pierced.bricks.length).toBe(game.bricks.length - 2)
    expect(pierced.ball.vy).toBe(vy)
    expect(pierced.score).toBe(200)
  })

  it('slows balls down and restores base speed when slow expires', () => {
    let game = launchBall(createGame(1))
    const base = baseBallSpeed(1)
    game = applyPowerUp(game, 'slow')
    expect(Math.hypot(game.ball.vx, game.ball.vy)).toBeCloseTo(base * SLOW_SPEED_FACTOR, 2)

    game = { ...game, effects: { ...game.effects, slow: 0.01 } }
    const restored = stepGame(game, 0.02)
    expect(restored.effects.slow).toBe(0)
    expect(Math.hypot(restored.ball.vx, restored.ball.vy)).toBeCloseTo(base, 2)
  })

  it('caps extra lives at MAX_LIVES and preserves earned lives across level clear', () => {
    let game = launchBall(createGame(1))
    game = applyPowerUp(applyPowerUp(applyPowerUp(game, 'life'), 'life'), 'life')
    expect(game.lives).toBe(MAX_LIVES)

    const lastBrick = game.bricks[0]!
    game = {
      ...applyPowerUp(applyPowerUp(game, 'expand'), 'laser'),
      bricks: [{ ...lastBrick, hp: 1 }],
      ball: { x: lastBrick.x + lastBrick.w / 2, y: lastBrick.y + lastBrick.h + 4, vx: 0, vy: -240, r: 8 },
    }
    const cleared = stepGame(game, 0.02, () => 0.99)
    expect(cleared.level).toBe(2)
    expect(cleared.lives).toBe(MAX_LIVES)
    expect(cleared.paddle.w).toBe(BASE_PADDLE_WIDTH)
    expect(cleared.effects.expand).toBe(0)
    expect(cleared.effects.laser).toBe(0)
    expect(cleared.lasers).toEqual([])
    expect(cleared.powerUps).toEqual([])
    expect(cleared.extraBalls).toEqual([])
    expect(cleared.status).toBe('ready')
    expect(Object.keys(POWERUP_META).length).toBe(8)
  })
})
