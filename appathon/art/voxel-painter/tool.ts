import * as THREE from 'three'
import { canvasToThumb, registerGalleryAdapter } from '../../shared/gallery'
import { ask, dialogOpen } from '../../shared/play'
import { registerShareProvider } from '../../shared/share'
import {
  applyPreset, clearVoxels, createVoxelState, GRID_SIZE, inBounds, MAX_COLOR, parseVoxelDocument, parseVoxelKey,
  presetVoxels, redoVoxel, removeVoxel, serializeVoxels, setVoxel, undoVoxel, voxelKey,
  type VoxelDocument, type VoxelPainterState,
} from './engine'

const $ = <T extends Element>(selector: string): T => document.querySelector<T>(selector)!
const fitEl = $<HTMLElement>('.fit')
const canvas = $<HTMLCanvasElement>('#voxel-canvas')
const palette = $<HTMLElement>('#voxel-palette')
const status = $<HTMLElement>('#voxel-status')
const fileStatus = $<HTMLElement>('#voxel-file-status')
const menu = $<HTMLDialogElement>('#voxel-menu')
const clearDialog = $<HTMLDialogElement>('#voxel-clear-dialog')
const importInput = $<HTMLInputElement>('#voxel-import')
const photoInput = $<HTMLInputElement>('#voxel-photo-upload')
const undoButton = $<HTMLButtonElement>('#voxel-undo')
const redoButton = $<HTMLButtonElement>('#voxel-redo')

const BLOCKS: Array<[string, string]> = [
  ['Snow', '#f4f6f9'], ['Sand', '#ecc57a'], ['Water', '#3fa2e5'], ['Grass', '#6bc44a'],
  ['Gold', '#f7c92e'], ['Wood', '#a46431'], ['Brick', '#d44b48'], ['Stone', '#7b8594'],
]

let state: VoxelPainterState = createVoxelState(GRID_SIZE, presetVoxels('island'))
let tool = 'add'
let color = 4
// Custom photo block data URLs keyed by palette index ("9".."24").
const customTextures = new Map<number, string>()

function shade(hex: string, factor: number): string {
  const ch = (at: number): number => Math.round(Math.min(255, Math.max(0, parseInt(hex.slice(at, at + 2), 16) * factor)))
  return `rgb(${ch(1)} ${ch(3)} ${ch(5)})`
}

/** Deterministic pixel-art texture for each built-in block so surfaces feel tactile, not flat. */
function makeProceduralTexture(index: number, hex: string, side = false): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = 16
  c.height = 16
  const g = c.getContext('2d')!
  let seed = index * 97 + (side ? 13 : 3)
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }

  if (index === 4 && side) {
    // Grass block side: green overhang on warm dirt.
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const grass = y < (3 + ((x * 7) % 3))
      g.fillStyle = shade(grass ? '#6bc44a' : '#8b5e38', 0.85 + rand() * 0.25)
      g.fillRect(x, y, 1, 1)
    }
    return c
  }
  if (index === 6) {
    // Wood planks.
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const seam = y % 4 === 0 || (x === 0 && y < 8) || (x === 8 && y >= 8)
      g.fillStyle = shade(hex, seam ? 0.65 : 0.88 + rand() * 0.2)
      g.fillRect(x, y, 1, 1)
    }
    return c
  }
  if (index === 7) {
    // Brick & mortar.
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const row = Math.floor(y / 4)
      const mortar = y % 4 === 0 || (x + (row % 2) * 4) % 8 === 0
      g.fillStyle = mortar ? '#dfd7cb' : shade(hex, 0.88 + rand() * 0.22)
      g.fillRect(x, y, 1, 1)
    }
    return c
  }
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const border = x === 0 || y === 0 || x === 15 || y === 15
    const jitter = index === 5 ? (x + y < 6 ? 1.18 : 0.9 + rand() * 0.16) : 0.86 + rand() * 0.24
    g.fillStyle = shade(hex, border ? jitter * 0.86 : jitter)
    g.fillRect(x, y, 1, 1)
  }
  return c
}

function squarePhotoDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Could not read image.'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('Unsupported image format.'))
      img.onload = () => {
        const size = 128
        const out = document.createElement('canvas')
        out.width = size
        out.height = size
        const g = out.getContext('2d')!
        const crop = Math.min(img.width, img.height)
        g.drawImage(img, (img.width - crop) / 2, (img.height - crop) / 2, crop, crop, 0, 0, size, size)
        resolve(out.toDataURL('image/jpeg', 0.82))
      }
      img.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  })
}

// ── Three.js 3D renderer (with clean 2D fallback if WebGL is unavailable) ──
let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene | null = null
let camera: THREE.PerspectiveCamera | null = null
let voxelGroup: THREE.Group | null = null
let groundMesh: THREE.Mesh | null = null
let ghostMesh: THREE.Mesh | null = null
let yaw = Math.PI / 4
let pitch = 0.62
let distance = 17.5
const HALF = GRID_SIZE / 2
const builtInMaterials = new Map<number, THREE.Material[]>()
const customMaterials = new Map<number, THREE.MeshStandardMaterial>()
const boxGeo = new THREE.BoxGeometry(1, 1, 1)

function getMaterial(block: number): THREE.Material | THREE.Material[] {
  if (block >= 9) {
    const existing = customMaterials.get(block)
    if (existing) return existing
    const url = customTextures.get(block)
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.04 })
    if (url) {
      const img = new Image()
      img.onload = () => {
        const tex = new THREE.Texture(img)
        tex.colorSpace = THREE.SRGBColorSpace
        tex.needsUpdate = true
        mat.map = tex
        mat.needsUpdate = true
        draw()
      }
      img.src = url
    }
    customMaterials.set(block, mat)
    return mat
  }
  let mats = builtInMaterials.get(block)
  if (!mats) {
    const hex = BLOCKS[block - 1]?.[1] ?? '#cccccc'
    const topTex = new THREE.CanvasTexture(makeProceduralTexture(block, hex, false))
    const sideTex = new THREE.CanvasTexture(makeProceduralTexture(block, hex, true))
    for (const t of [topTex, sideTex]) {
      t.colorSpace = THREE.SRGBColorSpace
      t.magFilter = THREE.NearestFilter
      t.minFilter = THREE.NearestMipmapLinearFilter
    }
    const opts = block === 3
      ? { roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.88 }
      : block === 5
        ? { roughness: 0.35, metalness: 0.45 }
        : { roughness: 0.84, metalness: 0.02 }
    const sideMat = new THREE.MeshStandardMaterial({ map: sideTex, ...opts })
    const topMat = new THREE.MeshStandardMaterial({ map: topTex, ...opts })
    mats = [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]
    builtInMaterials.set(block, mats)
  }
  return mats
}

function initThree(): boolean {
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.outputColorSpace = THREE.SRGBColorSpace
    scene = new THREE.Scene()
    camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100)

    const hemi = new THREE.HemisphereLight(0xeef8ff, 0x7ca26c, 1.05)
    scene.add(hemi)
    const sun = new THREE.DirectionalLight(0xfff7e2, 1.25)
    sun.position.set(10, 18, 9)
    sun.castShadow = true
    sun.shadow.mapSize.set(1024, 1024)
    sun.shadow.camera.left = -8
    sun.shadow.camera.right = 8
    sun.shadow.camera.top = 8
    sun.shadow.camera.bottom = -8
    scene.add(sun)

    // Warm wooden checkerboard base slab.
    const boardTexCanvas = document.createElement('canvas')
    boardTexCanvas.width = 256
    boardTexCanvas.height = 256
    const bg = boardTexCanvas.getContext('2d')!
    const tile = 256 / GRID_SIZE
    for (let z = 0; z < GRID_SIZE; z++) for (let x = 0; x < GRID_SIZE; x++) {
      bg.fillStyle = (x + z) % 2 ? '#f0d9a8' : '#e4c78d'
      bg.fillRect(x * tile, z * tile, tile, tile)
    }
    const boardTex = new THREE.CanvasTexture(boardTexCanvas)
    boardTex.colorSpace = THREE.SRGBColorSpace
    const slabGeo = new THREE.BoxGeometry(GRID_SIZE, 0.6, GRID_SIZE)
    const woodSide = new THREE.MeshStandardMaterial({ color: 0xb7864c, roughness: 0.9 })
    const slabTop = new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.88 })
    groundMesh = new THREE.Mesh(slabGeo, [woodSide, woodSide, slabTop, woodSide, woodSide, woodSide])
    groundMesh.position.set(0, -0.3, 0)
    groundMesh.receiveShadow = true
    groundMesh.userData = { isGround: true }
    scene.add(groundMesh)

    voxelGroup = new THREE.Group()
    scene.add(voxelGroup)

    ghostMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.02, 1.02, 1.02),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, wireframe: false, depthWrite: false }),
    )
    ghostMesh.visible = false
    scene.add(ghostMesh)
    return true
  } catch (error) {
    console.warn('[art-voxel] WebGL unavailable, using 2D fallback', error)
    renderer = null
    return false
  }
}

const use3D = initThree()

function positionCamera(): void {
  if (!camera || !renderer) return
  const width = Math.max(1, canvas.clientWidth)
  const height = Math.max(1, canvas.clientHeight)
  renderer.setSize(width, height, false)
  camera.aspect = width / height
  camera.updateProjectionMatrix()
  const targetY = 1.25
  const x = Math.cos(pitch) * Math.sin(yaw) * distance
  const y = targetY + Math.sin(pitch) * distance
  const z = Math.cos(pitch) * Math.cos(yaw) * distance
  camera.position.set(x, y, z)
  camera.lookAt(0, targetY, 0)
}

function rebuildMeshes(): void {
  if (!voxelGroup) return
  voxelGroup.clear()
  for (const [key, block] of state.voxels) {
    const [x, y, z] = parseVoxelKey(key)
    const mesh = new THREE.Mesh(boxGeo, getMaterial(block))
    mesh.position.set(x - HALF + 0.5, y + 0.5, z - HALF + 0.5)
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.userData = { x, y, z, isVoxel: true }
    voxelGroup.add(mesh)
  }
}

function draw(): void {
  if (use3D && renderer && scene && camera) {
    positionCamera()
    renderer.render(scene, camera)
    return
  }
  // Minimal 2D fallback when WebGL is disabled.
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  canvas.width = width
  canvas.height = height
  ctx.fillStyle = '#8fd3f0'
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = '#1b364d'
  ctx.font = '14px sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText(`3D unavailable (${state.voxels.size} blocks)`, width / 2, height / 2)
}

const raycaster = new THREE.Raycaster()
const pointer = new THREE.Vector2()

function pickHit(clientX: number, clientY: number): { voxel: boolean; x: number; y: number; z: number; nx: number; ny: number; nz: number } | null {
  if (!camera || !voxelGroup || !groundMesh) return null
  const rect = canvas.getBoundingClientRect()
  pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1
  pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1
  raycaster.setFromCamera(pointer, camera)
  const hits = raycaster.intersectObjects([...voxelGroup.children, groundMesh], false)
  const hit = hits[0]
  if (!hit || !hit.face) return null
  const n = hit.face.normal
  if (hit.object.userData.isGround) {
    if (n.y < 0.5) return null
    const x = Math.floor(hit.point.x + HALF)
    const z = Math.floor(hit.point.z + HALF)
    if (!inBounds(x, 0, z, state.size)) return null
    return { voxel: false, x, y: 0, z, nx: 0, ny: 0, nz: 0 }
  }
  const { x, y, z } = hit.object.userData as { x: number; y: number; z: number }
  return { voxel: true, x, y, z, nx: Math.round(n.x), ny: Math.round(n.y), nz: Math.round(n.z) }
}

function updateGhost(clientX: number, clientY: number): void {
  if (!ghostMesh) return
  const hit = pickHit(clientX, clientY)
  if (!hit) { ghostMesh.visible = false; draw(); return }
  const tx = tool === 'add' ? hit.x + hit.nx : hit.x
  const ty = tool === 'add' ? hit.y + hit.ny : hit.y
  const tz = tool === 'add' ? hit.z + hit.nz : hit.z
  if ((tool !== 'add' && !hit.voxel) || !inBounds(tx, ty, tz, state.size)) { ghostMesh.visible = false; draw(); return }
  ghostMesh.position.set(tx - HALF + 0.5, ty + 0.5, tz - HALF + 0.5)
  const mat = ghostMesh.material as THREE.MeshBasicMaterial
  mat.color.set(tool === 'erase' ? 0xe5484d : 0xffffff)
  ghostMesh.visible = true
  draw()
}

function applyAt(clientX: number, clientY: number, action: string): void {
  if (!use3D) {
    // Fallback single-block placement for headless environments without WebGL.
    if (action === 'add') state = setVoxel(state, 3, 0, 3, color)
    render()
    return
  }
  const hit = pickHit(clientX, clientY)
  if (!hit) return
  if (action === 'erase') {
    if (hit.voxel) state = removeVoxel(state, hit.x, hit.y, hit.z)
  } else if (action === 'paint') {
    if (hit.voxel) state = setVoxel(state, hit.x, hit.y, hit.z, color)
  } else {
    const [x, y, z] = [hit.x + hit.nx, hit.y + hit.ny, hit.z + hit.nz]
    if (inBounds(x, y, z, state.size)) state = setVoxel(state, x, y, z, color)
    else status.textContent = 'That is the edge.'
  }
  if (ghostMesh) ghostMesh.visible = false
  render()
}

function buildPalette(): void {
  palette.replaceChildren()
  BLOCKS.forEach(([name, hex], index) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.title = name
    button.setAttribute('aria-label', name)
    button.style.setProperty('--c', hex)
    button.setAttribute('aria-pressed', String(color === index + 1))
    button.addEventListener('click', () => { color = index + 1; if (tool === 'erase') tool = 'add'; render() })
    palette.append(button)
  })
  for (const [id, dataUrl] of [...customTextures.entries()].sort((a, b) => a[0] - b[0])) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'custom'
    button.title = `Photo block ${id - 8}`
    button.setAttribute('aria-label', `Photo block ${id - 8}`)
    button.style.setProperty('--c', `url("${dataUrl}")`)
    button.setAttribute('aria-pressed', String(color === id))
    button.addEventListener('click', () => { color = id; if (tool === 'erase') tool = 'add'; render() })
    palette.append(button)
  }
}

function render(): void {
  rebuildMeshes()
  draw()
  buildPalette()
  $('#voxel-count').textContent = String(state.voxels.size)
  undoButton.disabled = state.undoStack.length === 0
  redoButton.disabled = state.redoStack.length === 0
  document.querySelectorAll<HTMLElement>('[data-voxel-tool]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.voxelTool === tool)))
}

async function addPhotoBlock(file: File): Promise<void> {
  if (customTextures.size >= MAX_COLOR - 8) {
    status.textContent = 'Photo palette is full (16 custom blocks).'
    return
  }
  try {
    const dataUrl = await squarePhotoDataUrl(file)
    let nextId = 9
    while (customTextures.has(nextId) && nextId <= MAX_COLOR) nextId += 1
    customTextures.set(nextId, dataUrl)
    customMaterials.delete(nextId)
    color = nextId
    tool = 'add'
    status.textContent = `Added photo block ${nextId - 8}. Tap to build or paint with it!`
    render()
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : 'Could not load image.'
  }
}

function exportDoc(): VoxelDocument {
  const doc = serializeVoxels(state)
  const textures: Record<string, string> = {}
  for (const v of doc.voxels) {
    if (v.color >= 9 && customTextures.has(v.color)) textures[String(v.color)] = customTextures.get(v.color)!
  }
  return Object.keys(textures).length ? { ...doc, textures } : doc
}

function loadDoc(doc: VoxelDocument): void {
  customTextures.clear()
  customMaterials.clear()
  if (doc.textures) {
    for (const [k, url] of Object.entries(doc.textures)) {
      const id = Number(k)
      if (id >= 9 && id <= MAX_COLOR) customTextures.set(id, url)
    }
  }
  state = createVoxelState(doc.size, doc.voxels)
  if (color >= 9 && !customTextures.has(color)) color = 4
  render()
}

registerGalleryAdapter({
  label: 'Voxel Painter',
  captureThumb: () => {
    if (ghostMesh) ghostMesh.visible = false
    draw()
    return canvasToThumb(canvas, 256, '#8fd3f0')
  },
  getData: () => exportDoc(),
  loadData: (raw) => {
    const parsed = parseVoxelDocument(JSON.stringify(raw))
    if (parsed.ok) loadDoc(parsed.document)
  },
})

// ── Orbit / click / wheel / drag-and-drop interactions ──
let drag: { id: number; startX: number; startY: number; lastX: number; lastY: number; moved: boolean } | null = null

canvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return
  drag = { id: event.pointerId, startX: event.clientX, startY: event.clientY, lastX: event.clientX, lastY: event.clientY, moved: false }
  canvas.setPointerCapture(event.pointerId)
})
canvas.addEventListener('pointermove', (event) => {
  if (drag && drag.id === event.pointerId) {
    const dx = event.clientX - drag.lastX
    const dy = event.clientY - drag.lastY
    if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 6) drag.moved = true
    if (drag.moved) {
      yaw -= dx * 0.0085
      pitch = Math.max(0.22, Math.min(1.38, pitch + dy * 0.0075))
      if (ghostMesh) ghostMesh.visible = false
      draw()
    }
    drag.lastX = event.clientX
    drag.lastY = event.clientY
    return
  }
  if (event.pointerType === 'mouse' && use3D) updateGhost(event.clientX, event.clientY)
})
canvas.addEventListener('pointerup', (event) => {
  if (!drag || drag.id !== event.pointerId) return
  const wasClick = !drag.moved
  drag = null
  if (wasClick) applyAt(event.clientX, event.clientY, tool)
})
canvas.addEventListener('pointercancel', () => { drag = null })
canvas.addEventListener('pointerleave', () => { if (ghostMesh) ghostMesh.visible = false; draw() })
canvas.addEventListener('contextmenu', (event) => { event.preventDefault(); applyAt(event.clientX, event.clientY, 'erase') })
canvas.addEventListener('wheel', (event) => {
  event.preventDefault()
  distance = Math.max(7.5, Math.min(28, distance + event.deltaY * 0.015))
  draw()
}, { passive: false })

// Drag-and-drop real-life images directly onto the 3D scene!
fitEl.addEventListener('dragover', (event) => { event.preventDefault(); fitEl.classList.add('drag-over') })
fitEl.addEventListener('dragleave', () => fitEl.classList.remove('drag-over'))
fitEl.addEventListener('drop', (event) => {
  event.preventDefault()
  fitEl.classList.remove('drag-over')
  const file = [...(event.dataTransfer?.files ?? [])].find((f) => f.type.startsWith('image/'))
  if (file) void addPhotoBlock(file)
})

photoInput.addEventListener('change', () => {
  const file = photoInput.files?.[0]
  photoInput.value = ''
  if (file) void addPhotoBlock(file)
})

document.querySelectorAll<HTMLElement>('[data-voxel-tool]').forEach((button) => button.addEventListener('click', () => { tool = button.dataset.voxelTool!; render() }))
$('#voxel-rotate-left').addEventListener('click', () => { yaw -= Math.PI / 2; draw() })
$('#voxel-rotate-right').addEventListener('click', () => { yaw += Math.PI / 2; draw() })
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
$('#voxel-export-png').addEventListener('click', () => {
  if (ghostMesh) ghostMesh.visible = false
  draw()
  const link = document.createElement('a')
  link.href = canvas.toDataURL('image/png')
  link.download = 'voxels.png'
  link.click()
})
$('#voxel-export-json').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(exportDoc(), null, 2)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'voxels.json'
  link.click()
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
  loadDoc(parsed.document)
  menu.close()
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
registerShareProvider(() => {
  const count = state.voxels.size
  return {
    title: count > 0 ? `${count} blocks · Voxel Painter` : 'Voxel Painter',
    description: count > 0 ? `A ${count}-block creation made in Voxel Painter.` : 'Build small worlds out of blocks.',
    url: location.href,
    text: count > 0 ? `Built a ${count}-block voxel creation in Voxel Painter on web10!` : 'Building in Voxel Painter on web10 art!',
    liveLabel: 'My build',
  }
})
console.info('[art-voxel] ready', { mode: use3D ? '3d' : '2d-fallback', blocks: state.voxels.size })
