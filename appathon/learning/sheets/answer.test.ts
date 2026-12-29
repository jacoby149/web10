import { describe, expect, it } from 'vitest'
import { answerInk, frameInk, numberIn } from './answer.ts'
import type { Stroke } from './ink.ts'

const box = { x: 20, y: 40, w: 24, h: 24 }
const stroke = (...points: number[]): Stroke => ({ color: '#000', points: points.map((n) => n * 10) })

describe('answerInk', () => {
  const one = stroke(26, 43, 26, 51)
  const two = stroke(32, 43, 35, 46, 32, 51, 36, 51)
  const crossOut = stroke(24, 47, 38, 48)
  const low = stroke(30, 54, 30, 62)

  it('keeps every digit on one line together', () => {
    expect(answerInk([one, two], box)).toEqual([one, two])
  })

  it('keeps the loose bar of a 5 with the rest of it', () => {
    const bar = stroke(26, 43, 30, 43)
    const body = stroke(26, 44.2, 26, 47, 30, 49, 26, 52)
    expect(answerInk([body, bar], box)).toEqual([body, bar])
  })

  it('takes the new answer under one that was crossed out', () => {
    expect(answerInk([one, two, crossOut, low], box)).toEqual([low])
    expect(answerInk([low, one, two, crossOut], box)).toEqual([low])
  })

  it('leaves out working above and sums next door', () => {
    const carried = stroke(27, 20, 27, 25)
    const neighbour = stroke(70, 45, 70, 55)
    expect(answerInk([carried, one, neighbour], box)).toEqual([one])
  })

  it('allows writing that spills under the box', () => {
    const spilled = stroke(30, 60, 30, 72)
    expect(answerInk([spilled], box)).toEqual([spilled])
  })

  it('ignores a stray dot, unless it is all there is', () => {
    const dot = stroke(40, 63)
    expect(answerInk([one, dot], box)).toEqual([one])
    expect(answerInk([dot], box)).toEqual([dot])
    expect(answerInk([], box)).toEqual([])
  })
})

describe('frameInk', () => {
  it('draws small and large writing at one size, centred', () => {
    for (const size of [5, 20]) {
      const { width, height, scale, x, y } = frameInk([stroke(30, 50, 30 + size / 2, 50 + size)])
      expect(size * scale).toBeCloseTo(70)
      expect((30 + size / 4) * scale + x).toBeCloseTo(width / 2)
      expect((50 + size / 2) * scale + y).toBeCloseTo(height / 2)
    }
  })

  it('keeps a dash or a long number inside the picture', () => {
    for (const strokes of [[stroke(20, 50, 44, 50)], [stroke(20, 50, 80, 52)], [stroke(30, 50)]]) {
      const { width, height } = frameInk(strokes)
      expect(width).toBeLessThanOrEqual(640)
      expect(height).toBe(130)
    }
  })
})

describe('numberIn', () => {
  it('takes one number and refuses anything else', () => {
    expect(numberIn('42')).toBe(42)
    expect(numberIn('The number is 07.')).toBe(7)
    expect(numberIn('1,204')).toBe(1204)
    expect(numberIn('3 5')).toBe(35)
    for (const reply of ['', 'unreadable', '12 or 17', '123456789012']) expect(numberIn(reply)).toBeNull()
  })
})
