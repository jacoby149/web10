import '@fontsource-variable/fredoka'
import './sheets/styles.css'
import { course as math } from './math/src/program.ts'
import { course as reading } from './reading/src/program.ts'
import { drawAptitude, drawPath } from './sheets/curriculum.ts'

for (const [name, course] of Object.entries({ math, reading })) {
  document.querySelector(`[data-subject="${name}"]`)!.innerHTML =
    `<h3 class="find-title">Find where to start</h3>${drawAptitude(course, `${name}/`)}${drawPath(course, `${name}/`)}`
}
