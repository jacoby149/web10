import { start } from '../../sheets/app.ts'
import { hasInk } from '../../sheets/ink.ts'
import { GENERATOR_VERSION, sourceOf } from './generate.ts'
import { drawPage, layout } from './page.ts'
import { course } from './program.ts'

start({
  key: 'math',
  name: 'web10 Math',
  tagline: 'One small step per sheet. Write on the screen or print it.',
  generator: GENERATOR_VERSION,
  course,
  layout,
  drawPage,
  sourceOf,
  finished: (cell, strokes) => cell.boxes.every((box) => hasInk(strokes, box)),
  unfinished: (count) => (count === 1 ? 'One question is empty' : `${count} questions are empty`),
  hasKey: true,
  printNote: 'Print on both sides at actual size. Write the start and finish time on each sheet.',
  coach: {
    write: 'Write your answers in the boxes.',
    check: 'Grown-ups: tap any answer that is wrong. Empty ones are already marked.',
    fix: (count) => (count === 1 ? 'One to fix. Find the mistake, rub it out and try again.' : `${count} to fix. Find each mistake, rub it out and try again.`),
  },
})
