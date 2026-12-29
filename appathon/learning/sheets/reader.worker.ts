/**
 * Reads handwritten numbers on this device with LFM3-VL-2B. The model and its runtime are
 * downloaded once, when someone asks for marking. The writing itself is never sent anywhere.
 */

import { frameInk } from './answer.ts'
import { strokePath, type Stroke } from './ink.ts'

export interface ReadRequest { id: number; strokes: Stroke[] }
export type ReaderReply =
  | { type: 'loading'; bytes: number }
  | { type: 'ready' }
  | { type: 'read'; id: number; text: string }
  | { type: 'failed'; message: string }

const RUNTIME = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.4.0/dist/transformers.min.js'
const MODEL = 'onnx-community/LFM3-VL-2B-ONNX'
const REVISION = 'd40cacd75af603679f80574054ab763d3ebd8f3b'
/**
 * Asked without the right answer on purpose. Told the answer, the model passed 13 of 60
 * wrong ones; asked this way it passed none.
 */
const QUESTION = 'Read the handwritten number. Reply with the digits only.'

interface Tensor { dims: number[]; slice(...ranges: Array<null | [number, number | null]>): Tensor }
interface Processor {
  (image: unknown, prompt: string, options: object): Promise<{ input_ids: Tensor }>
  apply_chat_template(messages: object[], options: object): string
  batch_decode(tokens: Tensor, options: object): string[]
}
interface Model { generate(options: object): Promise<Tensor> }
interface Runtime {
  env: { allowLocalModels: boolean }
  AutoProcessor: { from_pretrained(id: string, options: object): Promise<Processor> }
  AutoModelForImageTextToText: { from_pretrained(id: string, options: object): Promise<Model> }
  RawImage: new (data: Uint8ClampedArray, width: number, height: number, channels: number) => { rgb(): unknown }
}
interface Progress { status: string; file?: string; loaded?: number }

const log = (...args: unknown[]) => console.log('[reader]', ...args)
const post = (reply: ReaderReply) => self.postMessage(reply)

async function load() {
  log('loading', MODEL)
  const runtime = await import(/* @vite-ignore */ RUNTIME) as Runtime
  runtime.env.allowLocalModels = false
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> } }).gpu
  const adapter = await gpu?.requestAdapter()
  if (!adapter) throw new Error('This device has no graphics support for the reader')
  const dtype = adapter.features.has('shader-f16') ? 'q4f16' : 'q4'
  const files = new Map<string, number>()
  const progress_callback = ({ status, file, loaded }: Progress) => {
    if (status !== 'progress' || !file) return
    files.set(file, loaded ?? 0)
    post({ type: 'loading', bytes: [...files.values()].reduce((sum, n) => sum + n, 0) })
  }
  const processor = await runtime.AutoProcessor.from_pretrained(MODEL, { revision: REVISION, progress_callback })
  const model = await runtime.AutoModelForImageTextToText.from_pretrained(MODEL, { revision: REVISION, device: 'webgpu', dtype, progress_callback })
  log('ready', dtype)
  post({ type: 'ready' })
  return { runtime, processor, model }
}

function draw(strokes: Stroke[]): ImageData {
  const { width, height, scale, x, y, pen } = frameInk(strokes)
  const paper = new OffscreenCanvas(width, height).getContext('2d')!
  paper.fillStyle = '#fff'
  paper.fillRect(0, 0, width, height)
  paper.setTransform(scale, 0, 0, scale, x, y)
  paper.strokeStyle = '#232328'
  paper.lineWidth = pen / scale
  paper.lineCap = paper.lineJoin = 'round'
  for (const stroke of strokes) paper.stroke(new Path2D(strokePath(stroke)))
  return paper.getImageData(0, 0, width, height)
}

let loaded: ReturnType<typeof load> | undefined

async function read({ id, strokes }: ReadRequest): Promise<void> {
  const { runtime, processor, model } = await (loaded ??= load())
  const started = performance.now()
  const picture = draw(strokes)
  const image = new runtime.RawImage(picture.data, picture.width, picture.height, 4).rgb()
  const prompt = processor.apply_chat_template(
    [{ role: 'user', content: [{ type: 'image' }, { type: 'text', text: QUESTION }] }],
    { add_generation_prompt: true, enable_thinking: false },
  )
  const inputs = await processor(image, prompt, { add_special_tokens: false })
  // Repeated digits are normal in a number, so repeating is not penalised.
  const output = await model.generate({ ...inputs, do_sample: false, repetition_penalty: 1, max_new_tokens: 12 })
  const text = processor.batch_decode(output.slice(null, [inputs.input_ids.dims.at(-1)!, null]), { skip_special_tokens: true })[0]!.trim()
  log('read', { id, text, ms: Math.round(performance.now() - started) })
  post({ type: 'read', id, text })
}

// One at a time: the graphics chip is shared.
let queue = Promise.resolve()
self.addEventListener('message', ({ data }: MessageEvent<ReadRequest>) => {
  queue = queue.then(() => read(data)).catch((error: unknown) => {
    console.error('[reader] failed', error)
    loaded = undefined
    post({ type: 'failed', message: error instanceof Error ? error.message : String(error) })
  })
})
