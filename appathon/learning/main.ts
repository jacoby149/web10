import '@fontsource-variable/fredoka'
import './sheets/styles.css'
import './sheets/coach.css'
import { registerStoreApp } from '../shared/register.ts'
import { course as math } from './math/src/program.ts'
import { course as reading } from './reading/src/program.ts'
import { startCoach } from './sheets/coach.ts'
import { drawPath } from './sheets/curriculum.ts'

registerStoreApp()

startCoach(document.querySelector<HTMLElement>('#root')!, [
  { key: 'math', name: 'Math', course: math, firstLine: 'From counting to long division, one small step at a time.' },
  { key: 'reading', name: 'Reading', course: reading, firstLine: 'Letters, sounds and first sentences, read aloud together.' },
], (track) => drawPath(track.course, `${track.key}/`))
