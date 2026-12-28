import { describe, expect, it } from 'vitest'
import {
  canBuildInDimension,
  canManageMembers,
  dimensionSlug,
  makeOverworld,
  portalAt,
  portalAtCell,
  readDimensions,
  readPortals,
} from './multiverse'

describe('multiverse dimensions and portals', () => {
  it('generates unique slugs and keeps Overworld first', () => {
    const existing = new Set(['overworld', 'sky-citadel'])
    expect(dimensionSlug('Sky Citadel', existing)).toBe('sky-citadel-2')
    expect(dimensionSlug('  Flat Studio! ', existing)).toBe('flat-studio')
    const dims = readDimensions([
      { id: 'overworld', name: 'Ignored', seed: 99, style: 'flat', access: 'mods' },
      { id: 'studio', name: 'Studio', seed: 42, style: 'flat', access: 'builders' },
      { id: 'bad id!', name: 'Nope', seed: 1, style: 'flat', access: 'builders' },
      { id: 'studio', name: 'Dup', seed: 2, style: 'peaks', access: 'builders' },
    ], 7)
    expect(dims).toEqual([
      { id: 'overworld', name: 'Overworld', seed: 7, style: 'biomes', access: 'mods' },
      { id: 'studio', name: 'Studio', seed: 42, style: 'flat', access: 'builders' },
    ])
  })

  it('validates portals, drops dangling links, and detects player entry', () => {
    const dims = [makeOverworld(7), { id: 'studio', name: 'Studio', seed: 42, style: 'flat' as const, access: 'builders' as const }]
    const portals = readPortals([
      { id: 'p1', fromDim: 'overworld', x: 10, y: 20, z: -5, toDim: 'studio' },
      { id: 'p2', fromDim: 'overworld', x: 0, y: 20, z: 0, toDim: 'missing' },
      { id: 'p1', fromDim: 'overworld', x: 1, y: 20, z: 1, toDim: 'studio' },
    ], dims)
    expect(portals).toHaveLength(1)
    expect(portalAt(portals, 'overworld', 10.4, 20, -4.6)?.toDim).toBe('studio')
    expect(portalAt(portals, 'overworld', 10.4, 21.1, -4.6)?.toDim).toBe('studio')
    expect(portalAt(portals, 'studio', 10.4, 20, -4.6)).toBeNull()
    expect(portalAtCell(portals, 'overworld', 10, 21, -5)?.id).toBe('p1')
  })

  it('enforces LuckPerms-style roles combined with per-dimension policies', () => {
    const card = { owner: 'ada', mods: ['mika'], builders: ['bob'], publicBuild: false }
    expect(canManageMembers(card, 'ada')).toBe(true)
    expect(canManageMembers(card, 'mika')).toBe(true)
    expect(canManageMembers(card, 'bob')).toBe(false)

    expect(canBuildInDimension(card, 'ada', 'locked')).toBe(true)
    expect(canBuildInDimension(card, 'mika', 'locked')).toBe(false)
    expect(canBuildInDimension(card, 'mika', 'mods')).toBe(true)
    expect(canBuildInDimension(card, 'bob', 'mods')).toBe(false)
    expect(canBuildInDimension(card, 'bob', 'builders')).toBe(true)
    expect(canBuildInDimension(card, 'stranger', 'builders')).toBe(false)

    const open = { ...card, publicBuild: true }
    expect(canBuildInDimension(open, 'stranger', 'builders')).toBe(true)
    expect(canBuildInDimension(open, 'stranger', 'mods')).toBe(false)
    expect(canBuildInDimension(open, 'stranger', 'locked')).toBe(false)
    expect(canBuildInDimension(open, undefined, 'builders')).toBe(false)
  })
})
