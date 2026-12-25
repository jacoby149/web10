import { ask, dialogOpen } from '../../shared/play'
import {
  applyPreset, clearVoxels, createVoxelState, GRID_SIZE, inBounds, parseVoxelDocument, parseVoxelKey, presetVoxels, redoVoxel, removeVoxel,
  rotateCoord, serializeVoxels, setVoxel, undoVoxel, unrotateCoord, voxelKey,
  type VoxelPainterState,
} from './engine'

type Point = [number, number]
interface Face { voxel: boolean; x: number; y: number; z: number; nx: number; ny: number; nz: number; polygon: Point[] }

const $ = <T extends Element>(selector: string): T => document.querySelector<T>(selector)!
const canvas = $<HTMLCanvasElement>('#voxel-canvas')
const palette = $<HTMLElement>('#voxel-palette')
const status = $<HTMLElement>('#voxel-status')
const fileStatus = $<HTMLElement>('#voxel-file-status')
const menu = $<HTMLDialogElement>('#voxel-menu')
const clearDialog = $<HTMLDialogElement>('#voxel-clear-dialog')
const importInput = $<HTMLInputElement>('#voxel-import')
const undoButton = $<HTMLButtonElement>('#voxel-undo')
const redoButton = $<HTMLButtonElement>('#voxel-redo')
const ctx = canvas.getContext('2d')!

const BLOCKS: Array<[string, string]> = [
  ['Snow', '#fff8ea'], ['Sand', '#efc070'], ['Water', '#45a9ea'], ['Grass', '#72c94e'], ['Gold', '#ffd23f'], ['Wood', '#a8622f'], ['Brick', '#e5484d'], ['Stone', '#7c8796'],
]

let state: VoxelPainterState = createVoxelState(GRID_SIZE, presetVoxels('island'))
let tool = 'add'
let color = 4
let faces: Face[] = []
let hover: Face | null = null
let unit = 20
let originX = 0
let originY = 0

function shade(hex: string, factor: number): string {
  const channel = (at: number): number => Math.round(Math.min(255, parseInt(hex.slice(at, at + 2), 16) * factor))
  return `rgb(${channel(1)} ${channel(3)} ${channel(5)})`
}

const project = (x: number, y: number, z: number): Point => [originX + (x - z) * unit, originY + (x + z) * unit / 2 - y * unit * 1.1]

function polygon(points: Point[], fill: string, line: string | null): void {
  ctx.beginPath()
  for (const [x, y] of points) ctx.lineTo(x, y)
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
  ctx.strokeStyle = line ?? fill
  ctx.lineWidth = 1
  ctx.stroke()
}

function draw(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)
  const n = GRID_SIZE
  // Footprint is 2n wide; a full stack is n + 1.1n tall plus the slab.
  unit = Math.min((width - 12) / (2 * n), (height - 12) / (2.1 * n + 0.7))
  originX = width / 2
  originY = (height - (2.1 * n + 0.7) * unit) / 2 + 1.1 * n * unit
  // On tall screens keep the build near the middle, not at the foot.
  originY -= Math.max(0, originY + n * unit / 2 - height * 0.56)
  faces = []

  polygon([project(0, 0, n), project(n, 0, n), project(n, -0.6, n), project(0, -0.6, n)], '#c79a5b', null)
  polygon([project(n, 0, 0), project(n, 0, n), project(n, -0.6, n), project(n, -0.6, 0)], '#a87c43', null)
  for (let rx = 0; rx < n; rx += 1) {
    for (let rz = 0; rz < n; rz += 1) {
      const [x, z] = unrotateCoord(rx, rz, state.rotation, n)
      const tile = [project(rx, 0, rz), project(rx + 1, 0, rz), project(rx + 1, 0, rz + 1), project(rx, 0, rz + 1)]
      // Ground darkens beneath anything overhead, so floating blocks read as floating.
      const covered = Array.from({ length: n }, (_, y) => y).some((y) => state.voxels.has(voxelKey(x, y, z)))
      polygon(tile, shade((x + z) % 2 ? '#f0d9a8' : '#e7cc95', covered ? 0.8 : 1), null)
      faces.push({ voxel: false, x, y: 0, z, nx: 0, ny: 0, nz: 0, polygon: tile })
    }
  }

  const normal = (dx: number, dz: number): Point => {
    const [x, z] = unrotateCoord(dx + 1, dz + 1, state.rotation, 3)
    return [x - 1, z - 1]
  }
  const [rightX, rightZ] = normal(1, 0)
  const [leftX, leftZ] = normal(0, 1)
  const cubes = [...state.voxels].map(([key, block]) => {
    const [x, y, z] = parseVoxelKey(key)
    const [rx, rz] = rotateCoord(x, z, state.rotation, n)
    return { x, y, z, rx, rz, hex: BLOCKS[block - 1]![1] }
  }).sort((a, b) => a.rx + a.rz - b.rx - b.rz || a.y - b.y)
  for (const { x, y, z, rx, rz, hex } of cubes) {
    const edge = shade(hex, 0.55)
    const left = [project(rx, y + 1, rz + 1), project(rx + 1, y + 1, rz + 1), project(rx + 1, y, rz + 1), project(rx, y, rz + 1)]
    const right = [project(rx + 1, y + 1, rz), project(rx + 1, y + 1, rz + 1), project(rx + 1, y, rz + 1), project(rx + 1, y, rz)]
    const top = [project(rx, y + 1, rz), project(rx + 1, y + 1, rz), project(rx + 1, y + 1, rz + 1), project(rx, y + 1, rz + 1)]
    const shaded = Array.from({ length: n - y - 1 }, (_, i) => y + 1 + i).some((above) => state.voxels.has(voxelKey(x, above, z)))
    polygon(left, shade(hex, 0.82), edge)
    polygon(right, shade(hex, 0.66), edge)
    polygon(top, shade(hex, shaded ? 0.86 : 1.06), edge)
    faces.push(
      { voxel: true, x, y, z, nx: leftX, ny: 0, nz: leftZ, polygon: left },
      { voxel: true, x, y, z, nx: rightX, ny: 0, nz: rightZ, polygon: right },
      { voxel: true, x, y, z, nx: 0, ny: 1, nz: 0, polygon: top },
    )
  }
  if (hover) polygon(hover.polygon, 'rgb(255 255 255 / 0.45)', '#fff')
}

function render(): void {
  draw()
  $('#voxel-count').textContent = String(state.voxels.size)
  undoButton.disabled = state.undoStack.length === 0
  redoButton.disabled = state.redoStack.length === 0
  document.querySelectorAll<HTMLElement>('[data-voxel-tool]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.voxelTool === tool)))
  palette.querySelectorAll('button').forEach((button, index) => button.setAttribute('aria-pressed', String(index + 1 === color)))
}

function faceAt(event: MouseEvent): Face | null {
  const rect = canvas.getBoundingClientRect()
  const px = event.clientX - rect.left
  const py = event.clientY - rect.top
  for (let i = faces.length - 1; i >= 0; i -= 1) {
    const shape = faces[i]!.polygon
    let inside = false
    for (let a = 0, b = shape.length - 1; a < shape.length; b = a, a += 1) {
      const [ax, ay] = shape[a]!
      const [bx, by] = shape[b]!
      if ((ay > py) !== (by > py) && px < (bx - ax) * (py - ay) / (by - ay) + ax) inside = !inside
    }
    if (inside) return faces[i]!
  }
  return null
}

function use(face: Face | null, action: string): void {
  if (!face) return
  if (action === 'erase') { if (face.voxel) state = removeVoxel(state, face.x, face.y, face.z) }
  else if (action === 'paint') { if (face.voxel) state = setVoxel(state, face.x, face.y, face.z, color) }
  else {
    const [x, y, z] = [face.x + face.nx, face.y + face.ny, face.z + face.nz]
    if (inBounds(x, y, z, state.size)) state = setVoxel(state, x, y, z, color)
    else status.textContent = 'That is the edge.'
  }
  hover = null
  render()
}

function download(url: string, name: string): void {
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
}

BLOCKS.forEach(([name, hex], index) => {
  const button = document.createElement('button')
  button.type = 'button'
  button.title = name
  button.setAttribute('aria-label', name)
  button.style.setProperty('--c', hex)
  button.addEventListener('click', () => { color = index + 1; if (tool === 'erase') tool = 'add'; render() })
  palette.append(button)
})
canvas.addEventListener('click', (event) => use(faceAt(event), tool))
canvas.addEventListener('contextmenu', (event) => { event.preventDefault(); use(faceAt(event), 'erase') })
canvas.addEventListener('pointermove', (event) => {
  if (event.pointerType !== 'mouse') return
  hover = faceAt(event)
  draw()
})
canvas.addEventListener('pointerleave', () => { hover = null; draw() })
document.querySelectorAll<HTMLElement>('[data-voxel-tool]').forEach((button) => button.addEventListener('click', () => { tool = button.dataset.voxelTool!; render() }))
const turn = (by: number): void => { state = { ...state, rotation: ((state.rotation + by) % 4) as 0 | 1 | 2 | 3 }; hover = null; render() }
$('#voxel-rotate-left').addEventListener('click', () => turn(3))
$('#voxel-rotate-right').addEventListener('click', () => turn(1))
undoButton.addEventListener('click', () => { state = undoVoxel(state); render() })
redoButton.addEventListener('click', () => { state = redoVoxel(state); render() })

$('#voxel-menu-open').addEventListener('click', () => { fileStatus.textContent = ''; menu.showModal() })
$('#voxel-clear').addEventListener('click', () => { menu.close(); ask(clearDialog) })
clearDialog.addEventListener('close', () => { if (clearDialog.returnValue === 'clear') { state = clearVoxels(state); render() } })
document.querySelectorAll<HTMLElement>('[data-voxel-preset]').forEach((button) => button.addEventListener('click', () => {
  state = applyPreset(state, button.dataset.voxelPreset as 'island' | 'tower')
  menu.close()
  render()
}))
$('#voxel-export-png').addEventListener('click', () => { hover = null; draw(); download(canvas.toDataURL('image/png'), 'voxels.png') })
$('#voxel-export-json').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(serializeVoxels(state), null, 2)], { type: 'application/json' }))
  download(url, 'voxels.json')
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
})
importInput.addEventListener('change', async () => {
  const file = importInput.files?.[0]
  importInput.value = ''
  if (!file) return
  const parsed = parseVoxelDocument(await file.text())
  if (!parsed.ok) {
    fileStatus.textContent = parsed.error
    console.error('[art-voxel] import refused', parsed.error)
    return
  }
  state = createVoxelState(parsed.document.size, parsed.document.voxels)
  menu.close()
  render()
})
window.addEventListener('keydown', (event) => {
  if (dialogOpen()) return
  if (event.key.toLowerCase() === 'z' && (event.metaKey || event.ctrlKey)) {
    event.preventDefault()
    state = event.shiftKey ? redoVoxel(state) : undoVoxel(state)
  } else if (event.key >= '1' && event.key <= '8' && !event.metaKey && !event.ctrlKey) color = Number(event.key)
  else return
  render()
})
new ResizeObserver(draw).observe(canvas)
render()
console.info('[art-voxel] ready', { blocks: state.voxels.size })
