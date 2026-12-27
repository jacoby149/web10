import { describe, expect, it } from 'vitest'
import {
  clearVoxels,
  createVoxelState,
  GRID_SIZE,
  parseVoxelDocument,
  presetVoxels,
  redoVoxel,
  removeVoxel,
  rotateCoord,
  serializeVoxels,
  setVoxel,
  undoVoxel,
  unrotateCoord,
} from './engine'

describe('Voxel Painter engine', () => {
  it('places, repaints, removes, undoes, and redoes voxels', () => {
    let state = createVoxelState(GRID_SIZE)
    state = setVoxel(state, 1, 0, 2, 3)
    expect(state.voxels.get('1,0,2')).toBe(3)
    state = setVoxel(state, 1, 0, 2, 5)
    expect(state.voxels.get('1,0,2')).toBe(5)
    state = removeVoxel(state, 1, 0, 2)
    expect(state.voxels.size).toBe(0)
    state = undoVoxel(state)
    expect(state.voxels.get('1,0,2')).toBe(5)
    state = undoVoxel(state)
    expect(state.voxels.get('1,0,2')).toBe(3)
    state = redoVoxel(state)
    expect(state.voxels.get('1,0,2')).toBe(5)
    state = clearVoxels(state)
    expect(state.voxels.size).toBe(0)
  })

  it('round-trips rotation coordinates accurately across all quarter turns', () => {
    for (const rot of [0, 1, 2, 3] as const) {
      const [rx, rz] = rotateCoord(2, 6, rot)
      expect(unrotateCoord(rx, rz, rot)).toEqual([2, 6])
    }
  })

  it('serializes and validates voxel JSON documents', () => {
    const state = createVoxelState(GRID_SIZE, presetVoxels('island'))
    const doc = serializeVoxels(state)
    const parsed = parseVoxelDocument(JSON.stringify(doc))
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.document.voxels).toHaveLength(doc.voxels.length)
    }

    expect(parseVoxelDocument('not json').ok).toBe(false)
    expect(parseVoxelDocument(JSON.stringify({ format: 'wrong', size: 8, voxels: [] })).ok).toBe(false)
    expect(parseVoxelDocument(JSON.stringify({ format: doc.format, size: 8, voxels: [{ x: 99, y: 0, z: 0, color: 1 }] })).ok).toBe(false)
    const custom = parseVoxelDocument(JSON.stringify({
      format: doc.format,
      size: 8,
      voxels: [{ x: 0, y: 0, z: 0, color: 9 }],
      textures: { '9': 'data:image/jpeg;base64,/9j/4AAQ', '10': 'https://evil.example/a.png' },
    }))
    expect(custom.ok).toBe(true)
    if (custom.ok) {
      expect(custom.document.textures).toEqual({ '9': 'data:image/jpeg;base64,/9j/4AAQ' })
    }
  })
})
