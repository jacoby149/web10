export const GRID_SIZE = 8
export const MAX_COLOR = 24
export const VOXEL_FORMAT = 'appathon-voxel-painter-v1'

export interface Voxel {
  x: number
  y: number
  z: number
  color: number // built-in palette 1..8, custom photo blocks 9..24
}

export interface VoxelDocument {
  format: typeof VOXEL_FORMAT
  size: number
  voxels: Voxel[]
  textures?: Record<string, string>
}

export interface VoxelPainterState {
  size: number
  voxels: Map<string, number>
  undoStack: Array<Array<[string, number]>>
  redoStack: Array<Array<[string, number]>>
  rotation: 0 | 1 | 2 | 3 // quarter turns around Y
}

export function voxelKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`
}

export function parseVoxelKey(key: string): [number, number, number] {
  const parts = key.split(',').map(Number)
  return [parts[0]!, parts[1]!, parts[2]!]
}

export function inBounds(x: number, y: number, z: number, size = GRID_SIZE): boolean {
  return (
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    Number.isInteger(z) &&
    x >= 0 && x < size &&
    y >= 0 && y < size &&
    z >= 0 && z < size
  )
}

function snapshot(voxels: Map<string, number>): Array<[string, number]> {
  return [...voxels.entries()]
}

function pushUndo(state: VoxelPainterState): Array<Array<[string, number]>> {
  const next = [...state.undoStack, snapshot(state.voxels)]
  return next.length > 60 ? next.slice(next.length - 60) : next
}

export function createVoxelState(size = GRID_SIZE, initial: Voxel[] = []): VoxelPainterState {
  const voxels = new Map<string, number>()
  for (const v of initial) {
    if (inBounds(v.x, v.y, v.z, size) && Number.isInteger(v.color) && v.color >= 1 && v.color <= MAX_COLOR) {
      voxels.set(voxelKey(v.x, v.y, v.z), v.color)
    }
  }
  return { size, voxels, undoStack: [], redoStack: [], rotation: 0 }
}

export function presetVoxels(preset: 'blank' | 'island' | 'tower'): Voxel[] {
  if (preset === 'blank') return []
  const list: Voxel[] = []
  if (preset === 'island') {
    for (let x = 1; x <= 6; x++) {
      for (let z = 1; z <= 6; z++) {
        list.push({ x, y: 0, z, color: 3 })
      }
    }
    for (let x = 2; x <= 5; x++) {
      for (let z = 2; z <= 5; z++) {
        list.push({ x, y: 1, z, color: 4 })
      }
    }
    list.push({ x: 3, y: 2, z: 3, color: 6 }, { x: 3, y: 3, z: 3, color: 6 })
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        list.push({ x: 3 + dx, y: 4, z: 3 + dz, color: 4 })
      }
    }
    list.push({ x: 3, y: 5, z: 3, color: 4 }, { x: 5, y: 2, z: 5, color: 5 })
    return list
  }
  // tower
  for (let x = 2; x <= 5; x++) {
    for (let z = 2; z <= 5; z++) {
      list.push({ x, y: 0, z, color: 8 })
    }
  }
  for (let y = 1; y <= 5; y++) {
    for (let x = 3; x <= 4; x++) {
      for (let z = 3; z <= 4; z++) {
        list.push({ x, y, z, color: y === 5 ? 5 : 2 })
      }
    }
  }
  list.push({ x: 3, y: 6, z: 3, color: 7 }, { x: 4, y: 6, z: 4, color: 7 })
  return list
}

export function setVoxel(state: VoxelPainterState, x: number, y: number, z: number, color: number): VoxelPainterState {
  if (!inBounds(x, y, z, state.size) || color < 1 || color > MAX_COLOR) return state
  const key = voxelKey(x, y, z)
  if (state.voxels.get(key) === color) return state
  const next = new Map(state.voxels)
  next.set(key, color)
  return { ...state, voxels: next, undoStack: pushUndo(state), redoStack: [] }
}

export function removeVoxel(state: VoxelPainterState, x: number, y: number, z: number): VoxelPainterState {
  const key = voxelKey(x, y, z)
  if (!state.voxels.has(key)) return state
  const next = new Map(state.voxels)
  next.delete(key)
  return { ...state, voxels: next, undoStack: pushUndo(state), redoStack: [] }
}

export function clearVoxels(state: VoxelPainterState): VoxelPainterState {
  if (state.voxels.size === 0) return state
  return { ...state, voxels: new Map(), undoStack: pushUndo(state), redoStack: [] }
}

export function applyPreset(state: VoxelPainterState, preset: 'blank' | 'island' | 'tower'): VoxelPainterState {
  const next = new Map<string, number>()
  for (const v of presetVoxels(preset)) {
    next.set(voxelKey(v.x, v.y, v.z), v.color)
  }
  return { ...state, voxels: next, undoStack: pushUndo(state), redoStack: [] }
}

export function undoVoxel(state: VoxelPainterState): VoxelPainterState {
  if (state.undoStack.length === 0) return state
  const prev = state.undoStack[state.undoStack.length - 1]!
  return {
    ...state,
    voxels: new Map(prev),
    undoStack: state.undoStack.slice(0, -1),
    redoStack: [...state.redoStack, snapshot(state.voxels)],
  }
}

export function redoVoxel(state: VoxelPainterState): VoxelPainterState {
  if (state.redoStack.length === 0) return state
  const next = state.redoStack[state.redoStack.length - 1]!
  return {
    ...state,
    voxels: new Map(next),
    undoStack: [...state.undoStack, snapshot(state.voxels)],
    redoStack: state.redoStack.slice(0, -1),
  }
}

export function rotateCoord(x: number, z: number, rotation: 0 | 1 | 2 | 3, size = GRID_SIZE): [number, number] {
  const m = size - 1
  if (rotation === 1) return [m - z, x]
  if (rotation === 2) return [m - x, m - z]
  if (rotation === 3) return [z, m - x]
  return [x, z]
}

export function unrotateCoord(rx: number, rz: number, rotation: 0 | 1 | 2 | 3, size = GRID_SIZE): [number, number] {
  const inv = ((4 - rotation) % 4) as 0 | 1 | 2 | 3
  return rotateCoord(rx, rz, inv, size)
}

export function serializeVoxels(state: VoxelPainterState): VoxelDocument {
  const voxels: Voxel[] = []
  for (const [key, color] of state.voxels.entries()) {
    const [x, y, z] = parseVoxelKey(key)
    voxels.push({ x, y, z, color })
  }
  voxels.sort((a, b) => a.y - b.y || a.x - b.x || a.z - b.z)
  return { format: VOXEL_FORMAT, size: state.size, voxels }
}

export function parseVoxelDocument(raw: string): { ok: true; document: VoxelDocument } | { ok: false; error: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { ok: false, error: 'The file is not valid JSON.' }
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Expected a voxel document object.' }
  }
  const obj = parsed as Partial<VoxelDocument>
  if (obj.format !== VOXEL_FORMAT) {
    return { ok: false, error: `Unsupported format. Expected "${VOXEL_FORMAT}".` }
  }
  if (typeof obj.size !== 'number' || obj.size !== GRID_SIZE) {
    return { ok: false, error: `Unsupported grid size. Expected ${GRID_SIZE}.` }
  }
  if (!Array.isArray(obj.voxels)) {
    return { ok: false, error: 'Missing voxels array.' }
  }
  const voxels: Voxel[] = []
  for (const item of obj.voxels) {
    if (!item || typeof item !== 'object') return { ok: false, error: 'Invalid voxel entry.' }
    const v = item as Partial<Voxel>
    if (!inBounds(v.x as number, v.y as number, v.z as number, obj.size)) {
      return { ok: false, error: 'Voxel coordinates are out of bounds.' }
    }
    if (typeof v.color !== 'number' || !Number.isInteger(v.color) || v.color < 1 || v.color > MAX_COLOR) {
      return { ok: false, error: `Voxel color index must be an integer between 1 and ${MAX_COLOR}.` }
    }
    voxels.push({ x: v.x!, y: v.y!, z: v.z!, color: v.color })
  }
  let textures: Record<string, string> | undefined
  if (obj.textures && typeof obj.textures === 'object' && !Array.isArray(obj.textures)) {
    textures = {}
    for (const [k, val] of Object.entries(obj.textures)) {
      const idx = Number(k)
      if (Number.isInteger(idx) && idx >= 9 && idx <= MAX_COLOR && typeof val === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(val) && val.length <= 120_000) {
        textures[String(idx)] = val
      }
    }
  }
  return { ok: true, document: { format: VOXEL_FORMAT, size: obj.size, voxels, ...(textures && Object.keys(textures).length ? { textures } : {}) } }
}
