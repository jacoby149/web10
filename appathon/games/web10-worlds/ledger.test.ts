import { describe, expect, it } from 'vitest'
import { BRICK, GLASS, STONE } from './blocks'
import { Ledger, pack, readMarks, readRuns, unpack, type Mark } from './ledger'
import { SIZE } from './terrain'
import { World } from './world'

function person() {
  const blocks = new Uint8Array(200), ledger = new Ledger()
  return {
    blocks, ledger,
    build: (cells: number[], block: number, now: number): Mark[] => { for (const i of cells) blocks[i] = block; return ledger.write(cells, cells.map(() => block), now) },
    hear: (marks: Iterable<Mark>) => { for (const [i, block] of ledger.merge(marks, blocks)) blocks[i] = block },
  }
}

describe('merging one world built by several people', () => {
  it('keeps everything built in different places, and the newest where they overlap', () => {
    const a = person(), b = person()
    const from = [a.build([1, 2, 3], BRICK, 1000), b.build([3, 4], GLASS, 2000)] as const
    a.hear(from[1])
    b.hear(from[0])
    expect([...a.blocks]).toEqual([...b.blocks])
    expect([...a.blocks.slice(0, 6)]).toEqual([0, BRICK, BRICK, GLASS, GLASS, 0])
  })

  it('ends the same whatever order marks arrive in, even at the same instant or twice', () => {
    const marks: Mark[] = [[5, BRICK, 50], [5, GLASS, 50], [5, STONE, 40], [6, STONE, 9], [6, 0, 10]]
    const results = [marks, [...marks].reverse(), [marks[2]!, marks[4]!, marks[0]!, marks[3]!, marks[1]!, marks[0]!]].map((order) => {
      const p = person()
      for (const mark of order) p.hear([mark])
      return [...p.blocks]
    })
    expect(results[1]).toEqual(results[0])
    expect(results[2]).toEqual(results[0])
    expect(results[0]![6]).toBe(0) // digging wins too
  })

  it('lets a slow clock still change what it can see', () => {
    const slow = person()
    slow.hear([[7, BRICK, 90_000]])
    const marks = slow.build([7], GLASS, 1000)
    expect(marks[0]![2]).toBeGreaterThan(90_000)
  })

  it('saves its own blocks, tells others apart, and can take over theirs', () => {
    const a = person()
    a.build([1, 2], BRICK, 10)
    a.hear([[2, GLASS, 20], [3, GLASS, 20]])
    expect(a.ledger.own()).toEqual([[1, 2, BRICK, 10]])
    expect(a.ledger.others(a.blocks)).toEqual([[2, 2, GLASS, 20]])
    a.ledger.adopt([[2, GLASS, 20], [1, STONE, 5]])
    expect(a.ledger.own()).toEqual([[1, 1, BRICK, 10], [2, 1, GLASS, 20]])
  })

  it('round-trips and refuses damaged or far-future runs', () => {
    const marks: Mark[] = [[1, BRICK, 5], [2, BRICK, 5], [3, BRICK, 6]]
    expect([...unpack(pack(marks))]).toEqual(marks)
    expect(readRuns(pack(marks))).toEqual([[1, 2, BRICK, 5], [3, 1, BRICK, 6]])
    for (const bad of [null, [[1, 1, 1]], [[SIZE, 1, 1, 1]], [[1, 1, 99, 1]], [[1, 1, 1, Date.now() * 2]], [[5, 1, 1, 1], [4, 1, 1, 1]]]) expect(readRuns(bad)).toBeNull()
    expect(readMarks([[1, BRICK, 5], [-1, BRICK, 5], [1, 99, 5], 'x'])).toEqual([[1, BRICK, 5]])
  })

  it('undo leaves alone what someone else has since changed', () => {
    const world = new World('meadow', 5), y = 50
    world.edit([[10, y, 10, BRICK], [11, y, 10, BRICK]])
    const theirs = 11 + 128 * (10 + 128 * y)
    world.patch([[theirs, GLASS]])
    world.undo()
    expect([world.get(10, y, 10), world.get(11, y, 10)]).toEqual([0, GLASS])
  })
})
