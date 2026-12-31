import { start } from '../../sheets/app.ts'
import { GENERATOR_VERSION, itemsFor, sourceOf, spoken } from './generate.ts'
import { drawPage, layout, traced, type Cell } from './page.ts'
import { course } from './program.ts'

start({
  key: 'reading',
  name: 'web10 Reading',
  tagline: 'Say it, trace it, read it. Write on the screen or print it.',
  generator: GENERATOR_VERSION,
  course,
  layout,
  drawPage,
  sourceOf,
  finished: (cell, strokes) => traced(cell as Cell, strokes),
  unfinished: (count) => (count === 1 ? 'One is not traced yet' : `${count} are not traced yet`),
  printNote: 'Sit together: the reading aloud matters as much as the tracing.',
  coach: {
    write: 'Say each one aloud, then trace it.',
    hand: 'All done! Now read each one aloud to a grown-up.',
    check: 'Grown-ups: listen to each one read aloud. Tap any that need another try.',
    fix: (count) => (count === 1 ? 'One to try again. Say it, then trace it.' : `${count} to try again. Say each one, then trace it.`),
  },
  speech: (ref, side, index) => spoken(itemsFor(ref, side)[index]!),
})
