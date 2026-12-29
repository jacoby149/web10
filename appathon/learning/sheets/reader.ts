import { numberIn } from './answer.ts'
import type { Stroke } from './ink.ts'
import type { ReadRequest, ReaderReply } from './reader.worker.ts'

/** What the reader downloads the first time, in bytes. The browser keeps it. */
export const DOWNLOAD = 1.32e9

const CHOICE = 'web10-learning:reader'
/** `off` still has the download, so turning it back on asks nothing. */
export type Choice = 'on' | 'off' | null
export const readerChoice = () => localStorage.getItem(CHOICE) as Choice
export const chooseReader = (choice: 'on' | 'off') => localStorage.setItem(CHOICE, choice)

/** The reader needs WebGPU, which older phones and browsers lack. */
export const canRead = () => 'gpu' in navigator && typeof Worker !== 'undefined'

let worker: Worker | null = null

/** Ends any reading under way and gives the memory back. */
export function stopReader(): void {
  worker?.terminate()
  worker = null
}

/**
 * Reads each answer in turn. `null` means no number could be made out. Rejects if the
 * device cannot run the reader; never settles once `stopReader` is called.
 */
export function readNumbers(answers: Stroke[][], onStep: (step: { loading: number } | { done: number }) => void): Promise<Array<number | null>> {
  if (!answers.length) return Promise.resolve([])
  const w = worker ??= new Worker(new URL('./reader.worker.ts', import.meta.url), { type: 'module' })
  return new Promise((resolve, reject) => {
    const numbers: Array<number | null> = []
    const fail = (message: string) => { stopReader(); reject(new Error(message)) }
    w.onerror = (event) => fail(event.message || 'The reader stopped')
    w.onmessage = ({ data }: MessageEvent<ReaderReply>) => {
      if (data.type === 'loading') onStep({ loading: Math.min(1, data.bytes / DOWNLOAD) })
      else if (data.type === 'failed') fail(data.message)
      else if (data.type === 'ready') onStep({ done: 0 })
      else {
        numbers[data.id] = numberIn(data.text)
        onStep({ done: data.id + 1 })
        if (data.id === answers.length - 1) resolve(numbers)
      }
    }
    answers.forEach((strokes, id) => w.postMessage({ id, strokes } satisfies ReadRequest))
  })
}
