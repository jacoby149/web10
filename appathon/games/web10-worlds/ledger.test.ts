import { describe, expect, it } from 'vitest'
import { BRICK, GLASS, STONE } from './blocks'
import { Ledger, pack, readMarks, readRuns, unpack, type Mark } from './ledger'
import { CHUNK_SIZE, chunkCoord, chunkKey, localAt, localCoord } from './terrain'
import { World } from './world'

function person() {
  const loaded = new Map<string, Uint8Array>()
  loaded.set('0,0', new Uint8Array(200))
  const ledger = new Ledger()
  const getBlock = (chunk: string, index: number): number | null => {
    const arr = loaded.get(chunk)
    return arr ? arr[index]! : null
  }
  return {
    loaded,
    ledger,
    getBlock,
    build: (chunk: string, cells: number[], block: number, now: number): Mark[] => {
      const arr = loaded.get(chunk)
      if (arr) for (const i of cells) arr[i] = block
      return ledger.write(cells.map((i) => [chunk, i]), cells.map(() => block), now)
    },
    hear: (marks: Iterable<Mark>) => {
      for (const [chunk, i, block] of ledger.merge(marks, getBlock)) {
        loaded.get(chunk)![i] = block
      }
    },
  }
}

describe('merging one chunked world built by several people', () => {
  it('keeps everything built in different places, and the newest where they overlap', () => {
    const a = person(), b = person()
    const from = [a.build('0,0', [1, 2, 3], BRICK, 1000), b.build('0,0', [3, 4], GLASS, 2000)] as const
    a.hear(from[1])
    b.hear(from[0])
    expect([...a.loaded.get('0,0')!]).toEqual([...b.loaded.get('0,0')!])
    expect([...a.loaded.get('0,0')!.slice(0, 6)]).toEqual([0, BRICK, BRICK, GLASS, GLASS, 0])
  })

  it('ends the same whatever order marks arrive in, even at the same instant or twice', () => {
    const marks: Mark[] = [['0,0', 5, BRICK, 50], ['0,0', 5, GLASS, 50], ['0,0', 5, STONE, 40], ['0,0', 6, STONE, 9], ['0,0', 6, 0, 10]]
    const results = [marks, [...marks].reverse(), [marks[2]!, marks[4]!, marks[0]!, marks[3]!, marks[1]!, marks[0]!]].map((order) => {
      const p = person()
      for (const mark of order) p.hear([mark])
      return [...p.loaded.get('0,0')!]
    })
    expect(results[1]).toEqual(results[0])
    expect(results[2]).toEqual(results[0])
    expect(results[0]![6]).toBe(0) // digging wins too
  })

  it('retains marks for unloaded chunks and applies them when the chunk generates', () => {
    const farKey = chunkKey(chunkCoord(1040), chunkCoord(-320))
    const idx = localAt(localCoord(1040), 50, localCoord(-320))
    const alice = new World(99), bob = new World(99)
    const aliceLedger = new Ledger(), bobLedger = new Ledger()
    const marks = aliceLedger.write([[farKey, idx]], [BRICK], 1000)
    // Bob has NOT loaded the far chunk yet.
    expect(bob.hasChunk(chunkCoord(1040), chunkCoord(-320))).toBe(false)
    const changes = bobLedger.merge(marks, (chunk, index) => bob.loadedBlock(chunk, index) ?? -1)
    bob.retainEdits(changes)
    // When Bob later generates/walks to that chunk, Alice's edit is right there.
    expect(bob.ensureChunk(chunkCoord(1040), chunkCoord(-320))[idx]).toBe(BRICK)
    expect(bobLedger.marksForChunk(farKey)).toEqual([[idx, BRICK]])
  })

  it('lets a slow clock still change what it can see', () => {
    const slow = person()
    slow.hear([['0,0', 7, BRICK, 90_000]])
    const marks = slow.build('0,0', [7], GLASS, 1000)
    expect(marks[0]![3]).toBeGreaterThan(90_000)
  })

  it('saves its own blocks, tells others apart, and can take over theirs', () => {
    const a = person()
    a.build('0,0', [1, 2], BRICK, 10)
    a.hear([['0,0', 2, GLASS, 20], ['0,0', 3, GLASS, 20]])
    expect(a.ledger.own()).toEqual([['0,0', 1, 2, BRICK, 10]])
    expect(a.ledger.others()).toEqual([['0,0', 2, 2, GLASS, 20]])
    a.ledger.adopt([['0,0', 2, GLASS, 20], ['0,0', 1, STONE, 5]])
    expect(a.ledger.own()).toEqual([['0,0', 1, 1, BRICK, 10], ['0,0', 2, 1, GLASS, 20]])
  })

  it('round-trips and refuses damaged, unsorted, or far-future runs', () => {
    const marks: Mark[] = [['-1,2', 1, BRICK, 5], ['-1,2', 2, BRICK, 5], ['0,0', 3, BRICK, 6]]
    expect([...unpack(pack(marks))]).toEqual(marks)
    expect(readRuns(pack(marks))).toEqual([['-1,2', 1, 2, BRICK, 5], ['0,0', 3, 1, BRICK, 6]])
    for (const bad of [
      null,
      [['0,0', 1, 1]],
      [['0,0', CHUNK_SIZE, 1, 1, 1]],
      [['-0,0', 0, 1, 1, 1]],
      [['0,0', 1, 1, 99, 1]],
      [['0,0', 1, 1, 1, Date.now() * 2]],
      [['0,0', 5, 1, 1, 1], ['0,0', 4, 1, 1, 1]],
      [['1,0', 0, 1, 1, 1], ['0,0', 0, 1, 1, 1]],
    ]) expect(readRuns(bad)).toBeNull()
    expect(readMarks([['0,0', 1, BRICK, 5], ['0,0', -1, BRICK, 5], ['-0,0', 1, BRICK, 5], ['0,0', 1, 99, 5], 'x'])).toEqual([['0,0', 1, BRICK, 5]])
  })

  it('undo leaves alone what someone else has since changed', () => {
    const world = new World(5), y = 50
    world.edit([[10, y, 10, BRICK], [11, y, 10, BRICK]])
    world.patch([[chunkKey(0, 0), localAt(11, y, 10), GLASS]])
    world.undo()
    expect([world.get(10, y, 10), world.get(11, y, 10)]).toEqual([0, GLASS])
  })
})
