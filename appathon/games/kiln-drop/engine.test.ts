import { describe, expect, it } from 'vitest'
import {
  ALL_TILES,
  CORE_TILES,
  KILN_HEIGHT,
  KILN_WIDTH,
  activeSpanColumns,
  clearFullRows,
  collides,
  countRowGlazeMatches,
  createBoard,
  createInitialState,
  createTileStream,
  dropDistance,
  dropIntervalMs,
  holdCurrentTile,
  lockTile,
  moveTile,
  rotateTile,
  settleTile,
  spawnTile,
  tileBounds,
  tileCells,
} from './engine'

describe('Kiln Drop rules', () => {
  it('uses a 9x16 kiln tray and eight original mixed-size tile molds', () => {
    expect(KILN_WIDTH).toBe(9)
    expect(KILN_HEIGHT).toBe(16)
    expect(ALL_TILES).toHaveLength(8)
    const sizes = ALL_TILES.map((kind) => tileCells(kind, 0).length)
    expect(sizes).toEqual([1, 2, 3, 3, 4, 4, 5, 5])
    for (const kind of ALL_TILES) {
      const expected = tileCells(kind, 0).length
      for (let rot = 0; rot < 4; rot += 1) {
        const cells = tileCells(kind, rot)
        expect(cells).toHaveLength(expected)
        expect(Math.min(...cells.map((c) => c.x))).toBe(0)
        expect(Math.min(...cells.map((c) => c.y))).toBe(0)
      }
    }
  })

  it('deals core tiles in the first bag and includes the amber chip every second bag', () => {
    const stream = createTileStream(42)
    const bag1 = Array.from({ length: CORE_TILES.length }, () => stream())
    expect(bag1.includes('chip')).toBe(false)
    expect(new Set(bag1).size).toBe(CORE_TILES.length)

    const bag2 = Array.from({ length: ALL_TILES.length }, () => stream())
    expect(bag2.includes('chip')).toBe(true)
    expect(new Set(bag2).size).toBe(ALL_TILES.length)
  })

  it('centers spawns and moves cleanly inside bounds', () => {
    const board = createBoard()
    const arch = spawnTile('arch')
    expect(arch.x).toBe(3)
    expect(tileBounds('arch').width).toBe(3)
    expect(moveTile(board, arch, -1, 0)?.x).toBe(2)
    expect(moveTile(board, { ...arch, x: 0 }, -1, 0)).toBeNull()
    expect(collides(board, { ...arch, y: KILN_HEIGHT - 1 })).toBe(true)
  })

  it('rotates wide ceramic molds near walls using gentle kicks', () => {
    const board = createBoard()
    const uprightBar = rotateTile(board, spawnTile('bar'), 1)!
    const againstWall = { ...uprightBar, x: KILN_WIDTH - 1 }
    const turned = rotateTile(board, againstWall, 1)
    expect(turned).not.toBeNull()
    expect(collides(board, turned!)).toBe(false)
    expect(activeSpanColumns(turned!).maxCol).toBeLessThan(KILN_WIDTH)
  })

  it('locks immutably, clears full rows, and rewards glaze runs of 3+', () => {
    expect(countRowGlazeMatches(['bar', 'bar', 'bar', 'duo', 'corner', 'slab', 'step', 'arch', 'angle'])).toBe(1)
    expect(countRowGlazeMatches(['bar', 'bar', 'duo', 'bar', 'corner', 'slab', 'step', 'arch', 'angle'])).toBe(0)

    const board = createBoard()
    board[KILN_HEIGHT - 1] = ['bar', 'bar', 'bar', 'bar', 'duo', 'corner', 'slab', 'step', 'arch']
    board[KILN_HEIGHT - 2]![1] = 'angle'
    const locked = lockTile(board, { kind: 'chip', rotation: 0, x: 0, y: 0 })!
    expect(board[0]![0]).toBeNull()
    const cleared = clearFullRows(locked)
    expect(cleared.rows).toHaveLength(1)
    expect(cleared.glazeMatches).toBe(1)
    expect(cleared.board[KILN_HEIGHT - 1]![1]).toBe('angle')
  })

  it('builds heat streak multiplier across back-to-back clears and ends when spawn is blocked', () => {
    const state = createInitialState(['duo', 'corner'], 'studio')
    state.board[KILN_HEIGHT - 1] = ['bar', 'bar', 'bar', null, null, 'slab', 'step', 'arch', 'angle']
    state.active = { kind: 'duo', rotation: 0, x: 3, y: KILN_HEIGHT - 1 }
    const first = settleTile(state, 'slab')
    expect(first.cleared.lines).toBe(1)
    expect(first.cleared.glazeMatches).toBe(1)
    expect(first.state.streak).toBe(1)
    expect(first.state.score).toBe(200)

    const secondState = first.state
    secondState.board[KILN_HEIGHT - 1] = ['duo', 'duo', 'duo', 'corner', 'corner', 'slab', 'step', null, null]
    secondState.active = { kind: 'duo', rotation: 0, x: 7, y: KILN_HEIGHT - 1 }
    const second = settleTile(secondState, 'bar')
    expect(second.state.streak).toBe(2)
    expect(second.cleared.points).toBe(120 * 2 + 80)

    const blocked = createInitialState(['chip', 'slab'])
    blocked.board[0]![4] = 'bar'
    expect(settleTile(blocked, 'bar').state.status).toBe('over')
  })

  it('allows holding once per drop and resets hold after locking', () => {
    let draws = 0
    const draw = (): 'arch' => {
      draws += 1
      return 'arch'
    }
    const state = createInitialState(['bar', 'corner'])
    const held = holdCurrentTile(state, draw)!
    expect(held.hold).toBe('bar')
    expect(held.active.kind).toBe('corner')
    expect(held.next).toBe('arch')
    expect(draws).toBe(1)
    expect(holdCurrentTile(held, draw)).toBeNull()

    const landed = { ...held, active: { ...held.active, y: dropDistance(held.board, held.active) } }
    const settled = settleTile(landed, 'duo').state
    expect(settled.status).toBe('playing')
    expect(settled.canHold).toBe(true)
    const swapped = holdCurrentTile(settled, draw)!
    expect(swapped.active.kind).toBe('bar')
    expect(swapped.hold).toBe('arch')
  })

  it('computes drop distance and keeps calm mode at a gentle constant pace', () => {
    const board = createBoard()
    const tile = spawnTile('slab')
    expect(dropDistance(board, tile)).toBe(KILN_HEIGHT - 2)
    expect(dropIntervalMs('calm', 1)).toBe(dropIntervalMs('calm', 8))
    expect(dropIntervalMs('studio', 5)).toBeLessThan(dropIntervalMs('studio', 1))
  })
})
