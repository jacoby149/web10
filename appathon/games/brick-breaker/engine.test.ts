import { describe, expect, it } from 'vitest'
import {
  BOARD_HEIGHT,
  createGame,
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
})
