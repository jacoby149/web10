import { canvasToThumb, registerGalleryAdapter } from '../../shared/gallery'
import { ask, dialogOpen } from '../../shared/play'
import { registerShareProvider } from '../../shared/share'
import {
  createHistory, floodFillPixels, hexToRgba, pushHistory, redoHistory, undoHistory,
  type HistoryStack, type PaintTool,
} from './engine'

const $ = <T extends Element>(selector: string): T => document.querySelector<T>(selector)!
const area = $<HTMLElement>('#paper-area')
const canvas = $<HTMLCanvasElement>('#paint-canvas')
const status = $<HTMLElement>('#paint-status')
const size = $<HTMLInputElement>('#paint-size')
const paints = $<HTMLElement>('#paints')
const undoButton = $<HTMLButtonElement>('#paint-undo')
const redoButton = $<HTMLButtonElement>('#paint-redo')
const clearDialog = $<HTMLDialogElement>('#paint-clear-dialog')
const ctx = canvas.getContext('2d', { willReadFrequently: true })!

const PAPER = '#ffffff'
const PAINTS: Array<[string, string]> = [
  ['Black', '#1f1c1a'], ['White', '#ffffff'], ['Red', '#e23b2e'], ['Orange', '#f28a1d'], ['Yellow', '#f8cf26'], ['Green', '#3a9d44'],
  ['Teal', '#169c9c'], ['Blue', '#2475d0'], ['Pink', '#f07aa6'], ['Brown', '#8a5527'], ['Skin', '#f2c39c'],
]

// The tray goes in first: the paper is measured from what is left.
for (const [name, hex] of PAINTS) {
  const button = document.createElement('button')
  button.type = 'button'
  button.dataset.color = hex
  button.title = name
  button.setAttribute('aria-label', name)
  button.style.setProperty('--c', hex)
  button.addEventListener('click', () => useColor(hex))
  paints.append(button)
}
const mix = document.createElement('label')
mix.title = 'Mix a colour'
const picker = document.createElement('input')
picker.type = 'color'
picker.setAttribute('aria-label', 'Mix a colour')
picker.addEventListener('input', () => useColor(picker.value))
mix.append(picker)
paints.append(mix)

// The sheet takes the shape of the space it first opens in, and keeps it, so
// turning the phone never crops a drawing. Capped to bound undo memory.
const scale = Math.min(window.devicePixelRatio || 1, 1500 / Math.max(area.clientWidth, area.clientHeight, 1))
canvas.width = Math.round((area.clientWidth - 4) * scale)
canvas.height = Math.round((area.clientHeight - 4) * scale)
ctx.fillStyle = PAPER
ctx.fillRect(0, 0, canvas.width, canvas.height)

registerGalleryAdapter({
  label: 'Painter',
  captureThumb: () => canvasToThumb(canvas, 256, '#ffffff'),
  getData: () => ({ width: canvas.width, height: canvas.height }),
  loadData: (_data, thumb) => {
    const img = new Image()
    img.onload = () => {
      ctx.fillStyle = PAPER
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      const scale = Math.min(canvas.width / img.width, canvas.height / img.height)
      ctx.drawImage(img, (canvas.width - img.width * scale) / 2, (canvas.height - img.height * scale) / 2, img.width * scale, img.height * scale)
      history = pushHistory(history, snapshot())
      sync()
    }
    img.src = thumb
  },
})

const snapshot = (): ImageData => ctx.getImageData(0, 0, canvas.width, canvas.height)
let history: HistoryStack<ImageData> = createHistory(snapshot(), 20)
let tool: PaintTool = 'brush'
let color = PAINTS[2]![1]
let stroke: { id: number; x: number; y: number; lastX: number; lastY: number } | null = null

function fitPaper(): void {
  const ratio = Math.min((area.clientWidth - 4) / canvas.width, (area.clientHeight - 4) / canvas.height)
  canvas.style.width = `${canvas.width * ratio}px`
  canvas.style.height = `${canvas.height * ratio}px`
}

function sync(): void {
  undoButton.disabled = history.past.length === 0
  redoButton.disabled = history.future.length === 0
  document.querySelectorAll<HTMLElement>('[data-paint-tool]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.paintTool === tool)))
  paints.querySelectorAll<HTMLElement>('button').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.color === color)))
}

function commit(): void {
  history = pushHistory(history, snapshot())
  sync()
}

function travel(next: HistoryStack<ImageData>): void {
  history = next
  ctx.putImageData(history.present, 0, 0)
  sync()
}

function point(event: PointerEvent): [number, number] {
  const rect = canvas.getBoundingClientRect()
  return [(event.clientX - rect.left) * canvas.width / rect.width, (event.clientY - rect.top) * canvas.height / rect.height]
}

function useColor(next: string): void {
  color = next
  if (tool === 'eraser') tool = 'brush'
  sync()
}

canvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || stroke) return
  const [x, y] = point(event)
  if (tool === 'fill') {
    const image = snapshot()
    if (floodFillPixels(image.data, image.width, image.height, x, y, hexToRgba(color), 60)) {
      ctx.putImageData(image, 0, 0)
      commit()
    }
    return
  }
  canvas.setPointerCapture(event.pointerId)
  stroke = { id: event.pointerId, x, y, lastX: x, lastY: y }
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.lineWidth = Number(size.value) * scale * (tool === 'eraser' ? 2 : 1)
  ctx.strokeStyle = tool === 'eraser' ? PAPER : color
  if (tool === 'brush' || tool === 'eraser') {
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x, y + 0.01)
    ctx.stroke()
  }
})

canvas.addEventListener('pointermove', (event) => {
  if (!stroke || event.pointerId !== stroke.id) return
  if (tool === 'brush' || tool === 'eraser') {
    // Coalesced points keep fast curves round; midpoints smooth the joins.
    const events = event.getCoalescedEvents?.() ?? []
    for (const part of events.length ? events : [event]) {
      const [x, y] = point(part)
      ctx.beginPath()
      ctx.moveTo(stroke.lastX, stroke.lastY)
      ctx.lineTo(x, y)
      ctx.stroke()
      stroke.lastX = x
      stroke.lastY = y
    }
    return
  }
  const [x, y] = point(event)
  ctx.putImageData(history.present, 0, 0)
  ctx.beginPath()
  if (tool === 'line') { ctx.moveTo(stroke.x, stroke.y); ctx.lineTo(x, y) }
  else if (tool === 'rect') ctx.rect(stroke.x, stroke.y, x - stroke.x, y - stroke.y)
  else ctx.ellipse((stroke.x + x) / 2, (stroke.y + y) / 2, Math.abs(x - stroke.x) / 2, Math.abs(y - stroke.y) / 2, 0, 0, Math.PI * 2)
  ctx.stroke()
})
const finish = (event: PointerEvent): void => {
  if (!stroke || event.pointerId !== stroke.id) return
  stroke = null
  commit()
}
canvas.addEventListener('pointerup', finish)
canvas.addEventListener('pointercancel', finish)

document.querySelectorAll<HTMLElement>('[data-paint-tool]').forEach((button) => button.addEventListener('click', () => {
  tool = button.dataset.paintTool as PaintTool
  sync()
}))
undoButton.addEventListener('click', () => travel(undoHistory(history)))
redoButton.addEventListener('click', () => travel(redoHistory(history)))
$('#paint-clear').addEventListener('click', () => ask(clearDialog))
clearDialog.addEventListener('close', () => {
  if (clearDialog.returnValue !== 'clear') return
  ctx.fillStyle = PAPER
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  commit()
})
$('#paint-export-png').addEventListener('click', () => {
  const link = document.createElement('a')
  link.href = canvas.toDataURL('image/png')
  link.download = 'painting.png'
  link.click()
  status.textContent = 'Saved.'
})
window.addEventListener('keydown', (event) => {
  if (dialogOpen() || event.key.toLowerCase() !== 'z' || !(event.metaKey || event.ctrlKey)) return
  event.preventDefault()
  travel(event.shiftKey ? redoHistory(history) : undoHistory(history))
})
new ResizeObserver(fitPaper).observe(area)
fitPaper()
sync()
console.info('[art-painter] ready', { width: canvas.width, height: canvas.height })
registerShareProvider(() => ({
  title: 'My painting · Painter',
  description: 'A sheet of paper and a tray of paint on web10 art.',
  url: location.href,
  text: 'Painted this in Painter on web10 art!',
  liveLabel: 'My painting',
}))
