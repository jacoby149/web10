import { describe, expect, it } from 'vitest'
import { AIR, BRICK, GLASS } from './blocks'
import { copyRegion, pasteChanges, rotateClipboard } from './clipboard'
import { World } from './world'

describe('WorldEdit clipboard (copy, rotate, paste)', () => {
  it('copies non-air blocks relative to min corner and pastes anywhere (including negative coords)', () => {
    const world = new World(7)
    world.edit([[2, 40, 2, BRICK], [4, 41, 2, GLASS]])
    const clip = copyRegion(world, [4, 41, 2], [2, 40, 2])
    expect(clip).not.toBeNull()
    expect(clip!.size).toEqual([3, 2, 1])
    expect(clip!.cells).toEqual([[0, 0, 0, BRICK], [2, 1, 0, GLASS]])

    const changes = pasteChanges(clip!, [-10, 50, -5])
    expect(changes).toEqual([[-10, 50, -5, BRICK], [-8, 51, -5, GLASS]])
    world.edit(changes)
    expect(world.get(-10, 50, -5)).toBe(BRICK)
    expect(world.get(-8, 51, -5)).toBe(GLASS)
    world.undo()
    expect(world.get(-10, 50, -5)).toBe(AIR)
  })

  it('rotates clockwise around Y in 90-degree steps and returns home after 4 turns', () => {
    const world = new World(7)
    world.edit([[0, 40, 0, BRICK], [2, 40, 0, GLASS]])
    const clip = copyRegion(world, [0, 40, 0], [2, 40, 1])!
    const r1 = rotateClipboard(clip, 1)
    expect(r1.size).toEqual([2, 1, 3])
    expect(r1.cells).toEqual([[1, 0, 0, BRICK], [1, 0, 2, GLASS]])
    const r4 = rotateClipboard(r1, 3)
    expect(r4).toEqual(clip)
  })
})
