/**
 * Hand-crafted 16-bit SNES/NES pixel-art sprites & tiles (Zelda ALttP / Crystalis / Soul Blazer style).
 * Every matrix uses hue-shifted color ramps with dark tinted selective outlines — never pure black MS-Paint strokes.
 */

export type Palette = Record<string, string>

export interface SpriteDef {
  rows: string[]
  palette: Palette
}

function bakeMatrix(def: SpriteDef): HTMLCanvasElement {
  const h = def.rows.length
  const w = Math.max(...def.rows.map((r) => r.length))
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  ctx.imageSmoothingEnabled = false
  for (let y = 0; y < h; y++) {
    const row = def.rows[y]!
    for (let x = 0; x < row.length; x++) {
      const ch = row[x]!
      if (ch === '.' || ch === ' ') continue
      const col = def.palette[ch]
      if (!col) continue
      ctx.fillStyle = col
      ctx.fillRect(x, y, 1, 1)
    }
  }
  return c
}

// ---------------------------------------------------------------------------
// Heroes — 16×22 true 3/4 top-down JRPG proportions (ALttP / Soul Blazer vibe)
// ---------------------------------------------------------------------------

const SAIYAN_PAL: Palette = {
  o: '#1a1426', // deep plum-ink outline
  H: '#fff4a3', // bright hair highlight
  h: '#f7c931', // golden hair mid
  d: '#b87a14', // warm amber hair shadow
  p: '#9b4de0', // headband highlight
  P: '#5c2596', // headband shadow
  s: '#f7d4b2', // skin light
  S: '#d99e75', // skin shadow
  e: '#1e162e', // eye
  w: '#ffffff', // eye glint
  r: '#e03e52', // crimson gi light
  R: '#9c1c36', // crimson gi shadow
  b: '#3b82f6', // cobalt vest light
  B: '#1e3f8a', // cobalt vest shadow
  g: '#f5b82e', // gold belt / crossguard
  l: '#e2e8f0', // steel blade light
  L: '#94a3b8', // steel blade shadow
  k: '#3d2820', // boot light
  K: '#211411', // boot shadow
}

const SAIYAN_ROWS_A: string[] = [
  '..o..o...o...o..',
  '.oHo.oHooHo.oHo.',
  '.ohhoHhhHhhohho.',
  '.ohhhhhhhhhhhdo.',
  'oHhhhhhhhhhhhddo',
  '.oppppppppppppo.',
  '.oPPPPPPPPPPPPo.',
  '.ohhsSShhSSshho.',
  '.ohssessssessho.',
  '..ossessssesso..',
  '..osssssssssso..',
  '..oSSssSSssSSo..',
  '...ooSSSSSSoo...',
  '..orbbBggBbbro..',
  '.orRbbBggBbbRro.',
  '.osrBBBBBBBBBlo.',
  '..orBBBBBBBBlo..',
  '..oRbbbggbbRLo..',
  '..oRrrR..RrrRo..',
  '...okKo..okKo...',
  '...oKKo..oKKo...',
  '....oo....oo....',
]

const SAIYAN_ROWS_B: string[] = [
  '..o..o...o...o..',
  '.oHo.oHooHo.oHo.',
  '.ohhoHhhHhhohho.',
  '.ohhhhhhhhhhhdo.',
  'oHhhhhhhhhhhhddo',
  '.oppppppppppppo.',
  '.oPPPPPPPPPPPPo.',
  '.ohhsSShhSSshho.',
  '.ohssessssessho.',
  '..ossessssesso..',
  '..osssssssssso..',
  '..oSSssSSssSSo..',
  '...ooSSSSSSoo...',
  '..orbbBggBbbro..',
  '.orRbbBggBbbRro.',
  '.osrBBBBBBBBBlo.',
  '..orBBBBBBBBlo..',
  '..oRbbbggbbRLo..',
  '..oRrrR..RrrRo..',
  '..okKo....okKo..',
  '..oKKo....oKKo..',
  '...oo......oo...',
]

const ALIEN_PAL: Palette = {
  o: '#132118', // deep pine outline
  G: '#e4f9a2', // cranium bright specular
  g: '#9ee043', // lime skin mid
  d: '#5fa127', // skin shadow
  D: '#3c6e18', // deep shade
  e: '#0d0c18', // glossy black eye
  w: '#d6f5ff', // eye glint
  b: '#3b82f6', // suit highlight
  B: '#1d4ed8', // suit mid
  n: '#172554', // suit shadow
  c: '#5eead4', // reactor core glow
  C: '#0f766e', // reactor rim
  p: '#aef7ff', // plasma orb core
  P: '#22d3ee', // plasma orb aura
  k: '#334155', // boot light
  K: '#0f172a', // boot shadow
}

const ALIEN_ROWS_A: string[] = [
  '....oooooooo....',
  '..ooGGggggGGoo..',
  '.oGGggggggggGdo.',
  '.oGggggggggggdo.',
  '.ogggggggggggdo.',
  '.oggeeggggeegdo.',
  '.odggeggggeggDo.',
  '..odggggggggDo..',
  '..odggggggggDo..',
  '...oddggggdDo.P.',
  '....ooddddDo.Ppo',
  '...oBBBBBBBBo.P.',
  '..ogBbbccbbBgo..',
  '.ogbBBbCCbBBbgo.',
  '.oDBBBBBBBBBBD..',
  '..onBBBBBBBBno..',
  '..onBnnnnnnBno..',
  '..oBBBBooBBBBo..',
  '...okKo..okKo...',
  '...okKo..okKo...',
  '...oKKo..oKKo...',
  '....oo....oo....',
]

const ALIEN_ROWS_B: string[] = [
  '....oooooooo....',
  '..ooGGggggGGoo..',
  '.oGGggggggggGdo.',
  '.oGggggggggggdo.',
  '.ogggggggggggdo.',
  '.oggeeggggeegdo.',
  '.odggeggggeggDo.',
  '..odggggggggDo..',
  '..odggggggggDo..',
  '...oddggggdDo...',
  '....ooddddDo.P..',
  '...oBBBBBBBBoPpo',
  '..ogBbbccbbBg.P.',
  '.ogbBBbCCbBBbgo.',
  '.oDBBBBBBBBBBD..',
  '..onBBBBBBBBno..',
  '..onBnnnnnnBno..',
  '..oBBBBooBBBBo..',
  '..okKo....okKo..',
  '..oKKo....oKKo..',
  '...oo......oo...',
  '................',
]

// ---------------------------------------------------------------------------
// Side-profile walk cycle — same 16×22 grids and palettes, drawn facing RIGHT.
// The renderer mirrors them for left. Cycle: contact A → passing → contact B →
// passing, with the head dipping one pixel on the contact frames (the weight
// drop of a real step). Idle is the passing pose. Feet stay on the last row.
// ---------------------------------------------------------------------------

export const HERO_W = 16
export const HERO_H = 22
const BLANK_ROW = '................'

const SAIYAN_SIDE_HEAD: string[] = [
  '....o..o..o.....',
  '...oHo.oHoHo....',
  '..oHhooHhhHho...',
  '.oHhhhhhhhhhhdo.',
  'oHhhhhhhhhhhhddo',
  'ohhhhhhhhhhhhddo',
  'oPPppppppppppppo',
  '.ohhdsssssssssso',
  '.ohdSssssssewso.',
  '..oSssssssssssso',
  '..ooSSssssSsso..',
  '....ooSSSSSoo...',
]

// Near arm hangs, legs together.
const SAIYAN_SIDE_TORSO_PASS: string[] = [
  '.....oSSSo......',
  '....orrbbBRo....',
  '....orRbbBRo....',
  '....orRBBBRo....',
  '....osRggggo....',
  '....oRrrrrRo....',
]
// Near arm swings back, far arm forward (contact A).
const SAIYAN_SIDE_TORSO_A: string[] = [
  '.....oSSSo......',
  '....orrbbBRo....',
  '...orRrbbBRoRo..',
  '..orRrRBBBBRoRRo',
  '.osoRRggggRo.oso',
  '..o.oRrrrrRo.o..',
]
// Contact B swaps the arms: the same torso mirrored (the neck stays under the head).
const SAIYAN_SIDE_TORSO_B: string[] = [
  SAIYAN_SIDE_TORSO_A[0]!,
  ...SAIYAN_SIDE_TORSO_A.slice(1).map((row) => [...row].reverse().join('')),
]

const SAIYAN_SIDE_LEGS_PASS: string[] = [
  '.....oRrrRo.....',
  '.....okKKo......',
  '.....oKKKKo.....',
  '......oooooo....',
]
// Front (near) leg reaches right, back leg trails left.
const SAIYAN_SIDE_LEGS_A: string[] = [
  '....oRrRoRrRo...',
  '...okKo..okKKo..',
  '..oKKKo...oKKKKo',
]
// Mirror of A: near leg back, far leg forward.
const SAIYAN_SIDE_LEGS_B: string[] = [
  '....oRrRoRrRo...',
  '..okKo...okKKo..',
  '.oKKKo....oKKKKo',
]

const ALIEN_SIDE_HEAD: string[] = [
  '....ooooooo.....',
  '..ooGGgggggoo...',
  '.oGGgggggggggo..',
  '.oGgggggggggggo.',
  '.ogggggggeeeggdo',
  '.odgggggggewegdo',
  '.odgggggggeeeggo',
  '..odgggggggggDo.',
  '..odddgggggggDo.',
  '...oddddggggdDo.',
  '....oodddDDDDo..',
]

const ALIEN_SIDE_TORSO_PASS: string[] = [
  '....oBBBBBBo....',
  '...ogBbbccBBo...',
  '...ogbBbCCBBo...',
  '...oDBBBBBBnPo..',
  '...onBBBBBBnpPo.',
  '...onBnnnnnno.P.',
  '...oBBBooBBBo...',
]
const ALIEN_SIDE_TORSO_A: string[] = [
  '....oBBBBBBo....',
  '..ogbBbbccBBo...',
  '..ogbbBbCCBBo.P.',
  '..oDgBBBBBBnPpo.',
  '...ogBBBBBBnoPo.',
  '...onBnnnnnno...',
  '...oBBBooBBBo...',
]
const ALIEN_SIDE_TORSO_B: string[] = [
  '....oBBBBBBo....',
  '...ogBbbccBBgo..',
  '...ogbBbCCBBgo..',
  '...oDBBBBBBnogo.',
  '...onBBBBBBnPpo.',
  '...onBnnnnnno.P.',
  '...oBBBooBBBo...',
]

const ALIEN_SIDE_LEGS_PASS: string[] = [
  '.....okKKKo.....',
  '.....okKKKo.....',
  '.....oKKKKKo....',
  '......ooooo.....',
]
const ALIEN_SIDE_LEGS_A: string[] = [
  '...okKo...okKo..',
  '..okKo.....oKKKo',
  '.oKKKo......oooo',
]
const ALIEN_SIDE_LEGS_B: string[] = [
  '...okKo...okKo..',
  '..oKKo....okKKo.',
  '.oKKKo....oKKKKo',
]

const stride = (head: string[], torso: string[], legs: string[], dip: boolean): string[] =>
  dip ? [BLANK_ROW, ...head, ...torso, ...legs] : [...head, ...torso, ...legs]

/** Frames in cycle order: [contact A, passing/idle, contact B]. */
export const SAIYAN_SIDE_ROWS: string[][] = [
  stride(SAIYAN_SIDE_HEAD, SAIYAN_SIDE_TORSO_A, SAIYAN_SIDE_LEGS_A, true),
  stride(SAIYAN_SIDE_HEAD, SAIYAN_SIDE_TORSO_PASS, SAIYAN_SIDE_LEGS_PASS, false),
  stride(SAIYAN_SIDE_HEAD, SAIYAN_SIDE_TORSO_B, SAIYAN_SIDE_LEGS_B, true),
]
export const ALIEN_SIDE_ROWS: string[][] = [
  stride(ALIEN_SIDE_HEAD, ALIEN_SIDE_TORSO_A, ALIEN_SIDE_LEGS_A, true),
  stride(ALIEN_SIDE_HEAD, ALIEN_SIDE_TORSO_PASS, ALIEN_SIDE_LEGS_PASS, false),
  stride(ALIEN_SIDE_HEAD, ALIEN_SIDE_TORSO_B, ALIEN_SIDE_LEGS_B, true),
]
export const SIDE_PALETTES: Record<'saiyan' | 'alien', Palette> = { saiyan: SAIYAN_PAL, alien: ALIEN_PAL }

// ---------------------------------------------------------------------------
// Back-profile walk-UP cycle — same 16×22 grids & palettes, facing AWAY.
// Cycle: [left-step A, idle/passing, right-step B]. Head dips 1px on steps.
// ---------------------------------------------------------------------------

const SAIYAN_BACK_HEAD: string[] = [
  '..o..o...o...o..',
  '.oHo.oHooHo.oHo.',
  '.ohhoHhhHhhohho.',
  '.oHhhhhhhhhhhdo.',
  'oHhhhhhhhhhhhddo',
  'ohhhdhhhhdhhhddo',
  '.oppppppppppppo.',
  '.oPPPPPPPPPPPPo.',
  '.ohhPddhhddPhho.',
  '..ohdPPPPPPdho..',
  '..ooddPddPddoo..',
  '...ooPPPPPPoo...',
]

const SAIYAN_BACK_TORSO_PASS: string[] = [
  '..oRbbBggBbbRo..',
  '.orRbbbbbbbbRro.',
  '.orRBBBBBBBBRro.',
  '.osRBBBBBBBBRso.',
  '..oRbbbggbbbRo..',
  '..oRrrrrrrrrRo..',
]
const SAIYAN_BACK_TORSO_A: string[] = [
  '..oRbbBggBbbRo..',
  '.osRbbbbbbbbRro.',
  '.orRBBBBBBBBRro.',
  '..oRBBBBBBBBRso.',
  '..oRbbbggbbbRo..',
  '..oRrrrrrrrrRo..',
]
const SAIYAN_BACK_TORSO_B: string[] = [
  '..oRbbBggBbbRo..',
  '.orRbbbbbbbbRso.',
  '.orRBBBBBBBBRro.',
  '.osRBBBBBBBBRo..',
  '..oRbbbggbbbRo..',
  '..oRrrrrrrrrRo..',
]

const SAIYAN_BACK_LEGS_PASS: string[] = [
  '...oRrr..rrRo...',
  '...okKo..okKo...',
  '...oKKo..oKKo...',
  '....oo....oo....',
]
const SAIYAN_BACK_LEGS_A: string[] = [
  '...okKo..rrRo...',
  '...oKKo..okKo...',
  '....oo...oKKo...',
]
const SAIYAN_BACK_LEGS_B: string[] = [
  '...oRrr..okKo...',
  '...okKo..oKKo...',
  '...oKKo...oo....',
]

const ALIEN_BACK_HEAD: string[] = [
  '....oooooooo....',
  '..ooGGggggGGoo..',
  '.oGGggggggggGdo.',
  '.oGggggggggggdo.',
  '.ogggggggggggdo.',
  '.ogggggggggggDo.',
  '.odggggdggggdDo.',
  '..odggggggggDo..',
  '..odddggggddDo..',
  '...ooddggddDo...',
  '....ooddddDo....',
]

const ALIEN_BACK_TORSO_PASS: string[] = [
  '...oBBBBBBBBo...',
  '..ogBbbCCbbBgo..',
  '.ogbBBbccbBBbgo.',
  '.oDBBBBBBBBBBD..',
  '..onBBBBBBBBno..',
  '..onBnnnnnnBno..',
  '..oBBBBooBBBBo..',
]
const ALIEN_BACK_TORSO_A: string[] = [
  '...oBBBBBBBBo.P.',
  '..ogBbbCCbbBgPpo',
  '.osbBBbccbBBb.P.',
  '.oDBBBBBBBBBBD..',
  '..onBBBBBBBBno..',
  '..onBnnnnnnBno..',
  '..oBBBBooBBBBo..',
]
const ALIEN_BACK_TORSO_B: string[] = [
  '.P.oBBBBBBBBo...',
  'opPgBbbCCbbBgo..',
  '.P.bBBbccbBBbso.',
  '..DBBBBBBBBBBD..',
  '..onBBBBBBBBno..',
  '..onBnnnnnnBno..',
  '..oBBBBooBBBBo..',
]

const ALIEN_BACK_LEGS_PASS: string[] = [
  '...okKo..okKo...',
  '...okKo..okKo...',
  '...oKKo..oKKo...',
  '....oo....oo....',
]
const ALIEN_BACK_LEGS_A: string[] = [
  '...oKKo..okKo...',
  '...okKo..oKKo...',
  '....oo...oKKo...',
]
const ALIEN_BACK_LEGS_B: string[] = [
  '...okKo..oKKo...',
  '...oKKo..okKo...',
  '...oKKo...oo....',
]

// Note: ALIEN_BACK_TORSO_A/B use `s` for shoulder edge? Make sure only valid ALIEN_PAL chars!
const fixAlienRow = (row: string) => row.replaceAll('s', 'g')

/** Back-facing frames in cycle order: [step A, passing/idle, step B]. */
export const SAIYAN_BACK_ROWS: string[][] = [
  stride(SAIYAN_BACK_HEAD, SAIYAN_BACK_TORSO_A, SAIYAN_BACK_LEGS_A, true),
  stride(SAIYAN_BACK_HEAD, SAIYAN_BACK_TORSO_PASS, SAIYAN_BACK_LEGS_PASS, false),
  stride(SAIYAN_BACK_HEAD, SAIYAN_BACK_TORSO_B, SAIYAN_BACK_LEGS_B, true),
]
export const ALIEN_BACK_ROWS: string[][] = [
  stride(ALIEN_BACK_HEAD, ALIEN_BACK_TORSO_A.map(fixAlienRow), ALIEN_BACK_LEGS_A, true),
  stride(ALIEN_BACK_HEAD, ALIEN_BACK_TORSO_PASS, ALIEN_BACK_LEGS_PASS, false),
  stride(ALIEN_BACK_HEAD, ALIEN_BACK_TORSO_B.map(fixAlienRow), ALIEN_BACK_LEGS_B, true),
]
export const BACK_PALETTES: Record<'saiyan' | 'alien', Palette> = { saiyan: SAIYAN_PAL, alien: ALIEN_PAL }

// ---------------------------------------------------------------------------
// Enemies — authentic 16-bit monster design
// ---------------------------------------------------------------------------

const SLIME_PAL: Palette = {
  o: '#0c2e3d',
  w: '#e8fdff',
  l: '#5be6f7',
  m: '#19a8cf',
  d: '#0e6a91',
  e: '#0c2030',
}

const SLIME_ROWS: string[] = [
  '................',
  '................',
  '......oooo......',
  '.....ollwlo.....',
  '....ollwllmo....',
  '...olllmmmmmo...',
  '..ollmmmmmmmmo..',
  '.ollmmeemmeemmo.',
  '.olmmmeemmeemdo.',
  '.ommmmmmmmmmdoo.',
  '.ommmmddmmmmdo..',
  '..oddddddddddo..',
  '...oooddddooo...',
  '.....oooooo.....',
  '................',
  '................',
]

const BANDIT_PAL: Palette = {
  o: '#1a1418',
  c: '#475569', C: '#2a3240',
  s: '#f2cfa8', S: '#c9936d',
  e: '#ef4444',
  r: '#dc2626', R: '#8c1717',
  t: '#6b4d37', T: '#422e20',
  l: '#e2e8f0', L: '#94a3b8',
  k: '#261b18',
}

const BANDIT_ROWS: string[] = [
  '.....ooooo......',
  '....occccco.....',
  '...ocCCCCcco....',
  '..ocCCsssCCco...',
  '..oCCseseSsCo...',
  '..oCCsssssSCo...',
  '..orrrrrrrrrro..',
  '..oRRRRRRRRRro..',
  '.ottTTTTTTTTtoL.',
  '.osTTTTTTTTTTlo.',
  '..oTTTTTTTTTlo..',
  '..oTTTTTTTTTLo..',
  '..oTTToooTTTo...',
  '...okk...okk....',
  '...okk...okk....',
  '....oo....oo....',
]

const CULTIST_PAL: Palette = {
  o: '#170f26',
  p: '#8b3fd9', P: '#581c87', d: '#351254',
  g: '#f5b82e', G: '#fff0a6',
  e: '#fde047',
  s: '#7c4e28',
  m: '#f5a6ff', M: '#c084fc',
}

const CULTIST_ROWS: string[] = [
  '.......oo....oMo',
  '......oppo..oMmo',
  '.....opPPpo..oMo',
  '....opPPPPpo..so',
  '...opPooooPpo.so',
  '...oPooeoeoPo.so',
  '...oPooooooPo.so',
  '..opPPggggPPp.so',
  '..oPPPpggpPPp.so',
  '.opPPPpggpPPPpso',
  '.oPPPPpggpPPPPso',
  '.oPdddpGGpdddPso',
  '.oddddpggpddddoo',
  '..odddppppdddo..',
  '..oooddddddooo..',
  '....oooooooo....',
]

const KNIGHT_PAL: Palette = {
  o: '#161b26',
  r: '#e03e3e', R: '#941c1c',
  l: '#e2e8f0', m: '#94a3b8', d: '#475569',
  e: '#38bdf8',
  v: '#111827',
  g: '#facc15',
}

const KNIGHT_ROWS: string[] = [
  '......oooro.....',
  '.....orrRro..o..',
  '....olllllo..lo.',
  '...ollllmmlo.lo.',
  '...olvvevveloLo.',
  '...olvvvvvvloLo.',
  '..orRmmmmmmmoLo.',
  '.orRrmlmmmlmrLo.',
  '.oRRrmlggglmrLo.',
  '.orRrmlmmmlmdLo.',
  '.oRRrmmmmmmmddo.',
  '..ooommddmmmdoo.',
  '...odddoodddo...',
  '...oDDoo.oDDo...',
  '...oddo..oddo...',
  '....oo....oo....',
]

const WARDEN_PAL: Palette = {
  o: '#140c24',
  g: '#fbbf24', G: '#fef08a', d: '#a16207',
  p: '#7c3aed', P: '#4c1d95', D: '#241047',
  m: '#e879f9',
  e: '#ff425b', E: '#ffd1d9',
  s: '#38bdf8',
}

const WARDEN_ROWS: string[] = [
  '...o..oGGo..o...',
  '..oGooggggGoGo..',
  '..ogGGgGGgGGgo..',
  '...ogggggggdo...',
  '...oPPPPPPPDo...',
  '..oPPooooooPDo..',
  '.opPooeEoeEoPDo.',
  '.opPPooooooPPDo.',
  'oGPpPmppppPmPGo.',
  'ogPPmPPPPPPmPgo.',
  'oGPPmPssssPmPGo.',
  '.oPPmPDDDDPmPo..',
  '.oDDmmDDDDmmDo..',
  '..oDDPPmmPPDo...',
  '..ooDDDDDDDoo...',
  '...oo.o..o.oo...',
]

// ---------------------------------------------------------------------------
// Villagers — cozy Soul Blazer / ALttP townsfolk (16×20)
// ---------------------------------------------------------------------------

function makeVillagerDef(tunicLight: string, tunicDark: string, hair: string, hat?: string): SpriteDef {
  const pal: Palette = {
    o: '#1e191a',
    h: hair,
    H: hat ?? hair,
    s: '#f5d2ae',
    S: '#d19871',
    e: '#1e162e',
    t: tunicLight,
    T: tunicDark,
    a: '#f0e5d0',
    k: '#4a3222',
  }
  const rows = [
    '.....oooooo.....',
    '....oHHHHHHo....',
    '...oHhhhhhhHo...',
    '...ohsshhssho...',
    '...osssssssso...',
    '...osesssseso...',
    '...osesssseso...',
    '...ooSSSSSSoo...',
    '...otttttttto...',
    '..ottTTaaTTtto..',
    '..ostTaaaaTtso..',
    '..oTTTaaaaTTTo..',
    '...oTTaaaaTTo...',
    '...oTTT..TTTo...',
    '....okk..okk....',
    '....ooo..ooo....',
  ]
  return { rows, palette: pal }
}

// ---------------------------------------------------------------------------
// 16×16 Terrain & Village Tiles (exact SNES integer pixel grid!)
// ---------------------------------------------------------------------------

interface BiomeTileSet {
  grass0: HTMLCanvasElement
  grass1: HTMLCanvasElement
  grassFlower: HTMLCanvasElement
  path: HTMLCanvasElement
  water0: HTMLCanvasElement
  water1: HTMLCanvasElement
  tree: HTMLCanvasElement
  farm: HTMLCanvasElement
  well: HTMLCanvasElement
  ruin: HTMLCanvasElement
  shrineOn: HTMLCanvasElement
  shrineOff: HTMLCanvasElement
  chestClosed: HTMLCanvasElement
  chestOpen: HTMLCanvasElement
  roofBlue: HTMLCanvasElement
  roofRed: HTMLCanvasElement
  roofSlate: HTMLCanvasElement
  wallWindow: HTMLCanvasElement
  wallDoor: HTMLCanvasElement
}

function makeGrass(base: string, mid: string, lit: string, shade: string, mode: 0 | 1 | 2, flowerA: string, flowerB: string): HTMLCanvasElement {
  const pal: Palette = { g: base, m: mid, l: lit, d: shade, f: flowerA, F: flowerB, c: '#fef9c3' }
  const rows = mode === 0 ? [
    'gggggggggggggggg',
    'ggmgggggggllgggg',
    'ggggggggggmggggg',
    'ggggllgggggggggg',
    'ggdgmggggggggmgg',
    'gggggggggggllggg',
    'ggggggggggggmggg',
    'ggllgggggggggggg',
    'ggmggggggdgggggg',
    'gggggggggggmgggg',
    'ggggggmggggggggg',
    'ggggllggggggggdg',
    'ggggmggggggggggg',
    'ggdggggggggllggg',
    'gggggggggggmgggg',
    'gggggggggggggggg',
  ] : mode === 1 ? [
    'ggggggmggggggggg',
    'gggllggggggggggg',
    'gggmggggggggdggg',
    'ggggggggggggmggg',
    'ggggggggllgggggg',
    'ggmgggggmggggggg',
    'gggggggggggggglg',
    'ggggdgggggggggmg',
    'ggggggggmggggggg',
    'ggllgggggggggggg',
    'ggmgggggggllgggg',
    'ggggggggggmggggg',
    'ggggggdggggggggg',
    'ggggmggggggggdgg',
    'ggggggggglgggggg',
    'gggggggggggggggg',
  ] : [
    'gggggggggggggggg',
    'gggffggggggggggg',
    'ggfcfggggggmgggg',
    'gggffggggllggggg',
    'gggggggggmgggggg',
    'ggdggggggggggggg',
    'ggggggggggggFFgg',
    'ggggmggggggFcFgg',
    'gggllgggggggFFgg',
    'ggggmggggggggggg',
    'ggggggggdggggggg',
    'ggllggggggggmggg',
    'ggmgggggggllgggg',
    'ggggggggggmggggg',
    'ggggdggggggggggg',
    'gggggggggggggggg',
  ]
  return bakeMatrix({ rows, palette: pal })
}

function makePath(border: string, base: string, stone: string, dark: string): HTMLCanvasElement {
  return bakeMatrix({
    palette: { b: border, p: base, s: stone, d: dark },
    rows: [
      'ppppdppppppppppp',
      'ppssspppsssspppp',
      'ppssspppsssspppp',
      'ppdppppppddppppp',
      'pppppppssspppssp',
      'pssspppssspppssp',
      'psssppppddppppdp',
      'ppdppppppppppppp',
      'pppppssspppssspp',
      'pssppssspppssspp',
      'psspppdppppppdpp',
      'pddpppppppsssppp',
      'pppppssspppssspp',
      'pppppssspppddppp',
      'ppppppdppppppppp',
      'pppppppppppppppp',
    ],
  })
}

function makeWater(deep: string, mid: string, lit: string, shore: string, frame: 0 | 1): HTMLCanvasElement {
  const r0 = [
    'wwwwwwwwwwwwwwww',
    'wwmmwwllwwwmwwww',
    'wwwwwwwwwwwwwwww',
    'wwwwwmwwwwwllwww',
    'wllwwwwwwwwmwwww',
    'wwwwwwwwwwwwwwww',
    'wwwwwwllwwwwwwww',
    'wwmwwwwwwwwwwlww',
    'wwwwwwwwwwwwwwww',
    'wllwwwwmwwwwwwww',
    'wwwwwwwwwwwllwww',
    'wwwwwwwwwwwwwwww',
    'wwwwmwwllwwwwwww',
    'wwwwwwwwwwwwmwsw',
    'wswwwwwwwwwwwwww',
    'wwwwwwwwwwwwwwww',
  ]
  const r1 = [
    'wwwwwwwwwwwwwwww',
    'wwwmwwwwwllwwwww',
    'wwwwwwwwwwwwwwww',
    'wwllwwwwwmwwwwww',
    'wwwwwwwwwwwwllww',
    'wwwwwwwwwwwwwwww',
    'wwwwmwwwwwllwwww',
    'wllwwwwwwwwwwmww',
    'wwwwwwwwwwwwwwww',
    'wwwwwllwwwwmwwww',
    'wwmwwwwwwwwwwlww',
    'wwwwwwwwwwwwwwww',
    'wllwwwwmwwwwwwww',
    'wwwwwwwwwwwllwww',
    'wwwwwwwwwwwwmwsw',
    'wwwwwwwwwwwwwwww',
  ]
  return bakeMatrix({ palette: { w: deep, m: mid, l: lit, s: shore }, rows: frame === 0 ? r0 : r1 })
}

function makeTree(o: string, bark: string, barkD: string, leafD: string, leafM: string, leafL: string): HTMLCanvasElement {
  return bakeMatrix({
    palette: { o, b: bark, B: barkD, d: leafD, m: leafM, l: leafL },
    rows: [
      '.....oooooo.....',
      '...oommllmmoo...',
      '..omllmlmllmmo..',
      '.omllmmmmlmmldo.',
      '.ommmmmmmmmmmmd.',
      'omllmmmmmmlmmmdo',
      'omlmmmdmmmllmmDo',
      'ommmdmmmmdmmmdDo',
      'odmmmmmmmdmmddDo',
      '.oddmddmddddDDo.',
      '..oooddddddDoo..',
      '.....obBBbo.....',
      '.....obBBbo.....',
      '....oobBBboo....',
      '....oBbbbbBo....',
      '.....oooooo.....',
    ],
  })
}

function makeRoof(colorMain: string, colorLight: string, colorDark: string): HTMLCanvasElement {
  return bakeMatrix({
    palette: { o: '#1f1622', r: colorMain, l: colorLight, d: colorDark, c: '#78716c' },
    rows: [
      'oooooooooooooooo',
      'llllllllllllllll',
      'rrrrdrrrrdrrrrdr',
      'rrrrdrrrrdrrrrdr',
      'dddddddddddddddd',
      'llllllllllllllll',
      'rrdrrrrdrrrrdrrr',
      'rrdrrrrdrrrrdrrr',
      'dddddddddddddddd',
      'llllllllllllllll',
      'rrrrdrrrrdrrrrdr',
      'rrrrdrrrrdrrrrdr',
      'dddddddddddddddd',
      'rrrrrrrrrrrrrrrr',
      'dddddddddddddddd',
      'oooooooooooooooo',
    ],
  })
}

function makeWallWindow(wall: string, shade: string, timber: string): HTMLCanvasElement {
  return bakeMatrix({
    palette: { o: '#261a14', w: wall, s: shade, t: timber, g: '#fde68a', G: '#f59e0b', f: '#4a2e1a' },
    rows: [
      'tttttttttttttttt',
      'twwwwwwwwwwwwwwt',
      'twwwwffffffwwwwt',
      'twwwwfggGgfwwwwt',
      'twwwwfggGgfwwwwt',
      'twwwwffffffwwwwt',
      'twwwwfGgggfwwwwt',
      'twwwwfGgggfwwwwt',
      'twwwwffffffwwwwt',
      'twwwwwwwwwwwwwwt',
      'tssssswwwwssssst',
      'tttttttttttttttt',
      'ssssssssssssssss',
      'sosssoossoosssos',
      'ssssssssssssssss',
      'oooooooooooooooo',
    ],
  })
}

function makeWallDoor(wall: string, shade: string, timber: string): HTMLCanvasElement {
  return bakeMatrix({
    palette: { o: '#261a14', w: wall, s: shade, t: timber, d: '#8a5229', D: '#543018', k: '#facc15' },
    rows: [
      'tttttttttttttttt',
      'twwwwwwwwwwwwwwt',
      'twwwwoooooowwwwt',
      'twwwoddddddowwwt',
      'twwwodDDDDdowwwt',
      'twwwoddddddowwwt',
      'twwwoddddddowwwt',
      'twwwoddkdddowwwt',
      'twwwoddddddowwwt',
      'twwwodDDDDdowwwt',
      'tsssoddddddosssT',
      'ttttoddddddotttt',
      'ssssoddddddossss',
      'sossoddddddossss',
      'ssssoddddddossss',
      'oooooooooooooooo',
    ],
  })
}

function makeFarm(): HTMLCanvasElement {
  return bakeMatrix({
    palette: { f: '#6b4226', s: '#4a2b17', d: '#361f10', l: '#4ade80', L: '#15803d', w: '#8f6239' },
    rows: [
      'wwwwwwwwwwwwwwww',
      'wssssssssssssssw',
      'wsddLlddLlddLldw',
      'wsddLLddLLddLLdw',
      'wssssssssssssssw',
      'wddddddddddddddw',
      'wssssssssssssssw',
      'wsddLlddLlddLldw',
      'wsddLLddLLddLLdw',
      'wssssssssssssssw',
      'wddddddddddddddw',
      'wssssssssssssssw',
      'wsddLlddLlddLldw',
      'wsddLLddLLddLLdw',
      'wssssssssssssssw',
      'wwwwwwwwwwwwwwww',
    ],
  })
}

function makeWell(): HTMLCanvasElement {
  return bakeMatrix({
    palette: { o: '#1e2430', s: '#94a3b8', d: '#475569', w: '#38bdf8', W: '#0284c7', l: '#e0f2fe', r: '#7c3f1d' },
    rows: [
      '.....orrrro.....',
      '....orrrrrro....',
      '....or....ro....',
      '...oossssssoo...',
      '..ossWWWWWWsso..',
      '.ossWWwwllWWsso.',
      '.osWWwwwwwwWWso.',
      '.osWWwwwwwwWWso.',
      '.osdWWWWWWWWdso.',
      '..odssssssssdo..',
      '..osddssddssdo..',
      '..odsddssddsdo..',
      '..osddssddssdo..',
      '...oddddddddo...',
      '....oooooooo....',
      '................',
    ],
  })
}

function makeRuin(): HTMLCanvasElement {
  return bakeMatrix({
    palette: { o: '#1e242b', l: '#cbd5e1', m: '#94a3b8', d: '#475569', g: '#4d8a55' },
    rows: [
      '....oooo.oo.....',
      '...oggloollo....',
      '..ogglmmmlmmo...',
      '..ollmmmmmdmo...',
      '..olmmddmmdmo...',
      '..olmmmmmmddo...',
      '..ommdmmmmmmo...',
      '..ommmmmlmdmo...',
      '..ommmmdddmdo...',
      '..omddmmmmgdo...',
      '..ommmmmmggdo...',
      '..omdmmmmgddo...',
      '.oodddddddddoo..',
      '.odddddddddddo..',
      '.ooooooooooooo..',
      '................',
    ],
  })
}

function makeShrine(lit: boolean): HTMLCanvasElement {
  return bakeMatrix({
    palette: {
      o: '#1a2030', s: '#94a3b8', d: '#475569',
      c: lit ? '#38bdf8' : '#64748b',
      l: lit ? '#e0f2fe' : '#94a3b8',
      b: lit ? '#0284c7' : '#334155',
    },
    rows: [
      '.......oo.......',
      '......olco......',
      '.....ollcbo.....',
      '....ollccboo....',
      '....oocccboo....',
      '.....occbbo.....',
      '......occo......',
      '.......oo.......',
      '....oosssooo....',
      '...osssssssso...',
      '..osdssssssddo..',
      '..osdddddddddo..',
      '..oddddddddddo..',
      '.ooddddddddddoo.',
      '.oooooooooooooo.',
      '................',
    ],
  })
}

function makeChest(opened: boolean): HTMLCanvasElement {
  return bakeMatrix({
    palette: {
      o: '#1f1510',
      b: opened ? '#475569' : '#b45309',
      B: opened ? '#1e293b' : '#78350f',
      g: opened ? '#94a3b8' : '#facc15',
      d: '#0f172a',
    },
    rows: [
      '................',
      '................',
      '...oooooooooo...',
      '..obbbbbbbbbbo..',
      '.obBggggggggBbo.',
      '.obBggggggggBbo.',
      '.oBBBBggggBBBBo.',
      '.oBBBBgddgBBBBo.',
      '.oBBBBggggBBBBo.',
      '.obBBBBBBBBBBbo.',
      '.obbbbbbbbbbbbo.',
      '..oooooooooooo..',
      '................',
      '................',
      '................',
      '................',
    ],
  })
}

const BAT_PAL: Palette = {
  o: '#150d24',
  p: '#7e22ce',
  P: '#4c1d95',
  l: '#c084fc',
  e: '#facc15',
  f: '#f8fafc',
}

const BAT_ROWS: string[] = [
  '................',
  '................',
  '.oo..........oo.',
  'olpo..oooo..oplo',
  'oPppoopPPpooppPo',
  'oPPPPPPeePPPPPPo',
  '.oPPPPfoofPPPPo.',
  '..oPPPppppPPPo..',
  '...ooPooooPoo...',
  '....o.o..o.o....',
  '................',
  '................',
  '................',
  '................',
  '................',
  '................',
]

const TURRET_PAL: Palette = {
  o: '#111827',
  s: '#94a3b8',
  d: '#475569',
  D: '#1e293b',
  r: '#ef4444',
  R: '#991b1b',
  g: '#fde047',
}

const TURRET_ROWS: string[] = [
  '................',
  '.....oooooo.....',
  '...oossssssoo...',
  '..ossddddddss...',
  '..osDrrggRrDso..',
  '..osDrRRRRrDso..',
  '..ossddddddss...',
  '...oossssssoo...',
  '....oDDDDDDo....',
  '...osddddddso...',
  '..ossDDDDDDsso..',
  '..oDDDDDDDDDDo..',
  '..oooooooooooo..',
  '................',
  '................',
  '................',
]

const MIMIC_PAL: Palette = {
  o: '#1f1010',
  b: '#b45309',
  B: '#78350f',
  g: '#facc15',
  m: '#991b1b',
  t: '#f8fafc',
  e: '#fde047',
}

const MIMIC_ROWS: string[] = [
  '................',
  '...oooooooooo...',
  '..obbbbbbbbbbo..',
  '.obBggggggggBbo.',
  '.obBeeBggBeeBbo.',
  '.oootototototo..',
  '.oommmmmmmmmmo..',
  '.oommmmmmmmmmo..',
  '.oootototototo..',
  '.obBBBBggBBBbo..',
  '.obBBBBBBBBBBbo.',
  '..oooooooooooo..',
  '...oo......oo...',
  '................',
  '................',
  '................',
]

const GOBLIN_PAL: Palette = {
  o: '#122114',
  g: '#4ade80',
  G: '#15803d',
  d: '#14532d',
  e: '#facc15',
  s: '#b45309',
  S: '#78350f',
  c: '#fde047',
  C: '#f59e0b',
}

const GOBLIN_ROWS: string[] = [
  '.......ooocoo...',
  '......oCCccCoo..',
  '..ooo..ossSSso..',
  '.ogggooosSSSSo..',
  'oGggeggosSSSSo..',
  '.oGGGGgoosSSo...',
  '..oGggGGoooo....',
  '..odGGGGdddo....',
  '..oSSSSssSdo....',
  '...oGG..GGo.....',
  '...oGG..GGo.....',
  '...odd..ddo.....',
  '....oo..oo......',
  '................',
  '................',
  '................',
]

function makePot(broken: boolean): HTMLCanvasElement {
  return bakeMatrix({
    palette: { o: '#21140d', c: '#b45309', l: '#d97706', d: '#78350f', s: '#451a03' },
    rows: broken ? [
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '...oo....o......',
      '..occo..odo.o...',
      '...oo...oo.oco..',
      '.....odo....oo..',
      '..o..oo...odo...',
      '.oco.......oo...',
      '..oo............',
      '................',
    ] : [
      '................',
      '................',
      '.....oooooo.....',
      '....ollllllo....',
      '.....oddddo.....',
      '....occcccco....',
      '...olccccccdo...',
      '...olccccccdo...',
      '...occcccccdo...',
      '...occcccccdo...',
      '...odccccccdo...',
      '....oddddddo....',
      '.....oooooo.....',
      '................',
      '................',
      '................',
    ],
  })
}

function makePortal(open: boolean): HTMLCanvasElement {
  return bakeMatrix({
    palette: {
      o: '#161124',
      s: '#64748b',
      d: '#334155',
      p: open ? '#e879f9' : '#475569',
      P: open ? '#9333ea' : '#334155',
      c: open ? '#67e8f9' : '#1e293b',
      w: open ? '#f8fafc' : '#64748b',
    },
    rows: [
      '....oooooooo....',
      '..oossddddssoo..',
      '.ossdPPPPPPdsso.',
      '.osPPppppppPPso.',
      'osPPppccccppPPso',
      'osPppccwwccppPso',
      'osPppccwwccppPso',
      'osPppccwwccppPso',
      'osPppccwwccppPso',
      'osPPppccccppPPso',
      '.osPPppppppPPso.',
      '.ossdPPPPPPdsso.',
      '..ossddddddss...',
      '..ooddddddddoo..',
      '..oooooooooooo..',
      '................',
    ],
  })
}

function makeCrackedWall(): HTMLCanvasElement {
  return bakeMatrix({
    palette: { o: '#0f172a', s: '#475569', l: '#64748b', d: '#334155', c: '#090d16', g: '#facc15' },
    rows: [
      'oooooooooooooooo',
      'ollllllllllllllo',
      'osssssscssssssso',
      'osssssscssssssso',
      'ossddddcdddddsoo',
      'ooodddccdddddooo',
      'osssccggcsssssso',
      'ossscggggcssssso',
      'osssscggccssssso',
      'oddddddcdddddddo',
      'ossssscddsssssso',
      'osssscddssssssso',
      'oddddccddddddddo',
      'oossscddddsssooo',
      'oddddddddddddddo',
      'oooooooooooooooo',
    ],
  })
}

function makeDungeonGate(): HTMLCanvasElement {
  return bakeMatrix({
    palette: { o: '#0f172a', b: '#94a3b8', d: '#475569', g: '#facc15', G: '#a16207', k: '#1e293b' },
    rows: [
      'oooooooooooooooo',
      'obdbdbdbdbdbdbdo',
      'obdbdbdbdbdbdbdo',
      'obdbdbdbdbdbdbdo',
      'obdbdbggggdbdbdo',
      'obdbdggGGggbdbdo',
      'obdbdggkkggbdbdo',
      'obdbdggkkggbdbdo',
      'obdbdggGGggbdbdo',
      'obdbdbggggdbdbdo',
      'obdbdbdbdbdbdbdo',
      'obdbdbdbdbdbdbdo',
      'obdbdbdbdbdbdbdo',
      'oddddddddddddddo',
      'oooooooooooooooo',
      'oooooooooooooooo',
    ],
  })
}

function makeStairs(down: boolean): HTMLCanvasElement {
  return bakeMatrix({
    palette: down
      ? { o: '#090c12', a: '#475569', b: '#334155', c: '#1e293b', d: '#0f172a', e: '#090c12' }
      : { o: '#090c12', a: '#cbd5e1', b: '#94a3b8', c: '#64748b', d: '#475569', e: '#fde68a' },
    rows: [
      'oooooooooooooooo',
      'oaaaaaaaaaaaaaao',
      'oaaaaaaaaaaaaaao',
      'obbbbbbbbbbbbbbo',
      'obbbbbbbbbbbbbbo',
      'occcccccccccccco',
      'occcccccccccccco',
      'oddddddddddddddo',
      'oddddddddddddddo',
      'oeeeeeeeeeeeeeeo',
      'oeeeeeeeeeeeeeeo',
      'oeeeeeeeeeeeeeeo',
      'oeeeeeeeeeeeeeeo',
      'oddddddddddddddo',
      'oooooooooooooooo',
      'oooooooooooooooo',
    ],
  })
}

function makeBrazier(lit: boolean): HTMLCanvasElement {
  return bakeMatrix({
    palette: {
      o: '#1a1412',
      s: '#64748b',
      d: '#334155',
      f: lit ? '#f97316' : '#475569',
      y: lit ? '#fde047' : '#334155',
      w: lit ? '#fffbeb' : '#475569',
    },
    rows: [
      '................',
      '.......ff.......',
      '......fyyf......',
      '.....fyyyyf.....',
      '.....fywwyf.....',
      '......fyyf......',
      '...oooossoooo...',
      '...osssssssso...',
      '....oddddddo....',
      '.....osssso.....',
      '.....oddddo.....',
      '.....oddddo.....',
      '....osssssso....',
      '....oooooooo....',
      '................',
      '................',
    ],
  })
}

function makeKeyIcon(): HTMLCanvasElement {
  return bakeMatrix({
    palette: { o: '#1f1505', g: '#facc15', G: '#ca8a04', w: '#fef9c3' },
    rows: [
      '................',
      '................',
      '.....ooooo......',
      '....ogwwwgo.....',
      '...ogw...wgo....',
      '...ogw...wgo....',
      '....ogGGggo.....',
      '.....oogoo......',
      '......ogo.......',
      '......ogGo......',
      '......ogggo.....',
      '......ogo.......',
      '......ogggo.....',
      '......ogGo......',
      '.......oo.......',
      '................',
    ],
  })
}

function makeBed(): HTMLCanvasElement {
  return bakeMatrix({
    palette: { o: '#1f1410', w: '#78350f', W: '#b45309', p: '#f8fafc', b: '#dc2626', B: '#991b1b' },
    rows: [
      'oooooooooooooooo',
      'oWWWWWWWWWWWWWWo',
      'owwwwwwwwwwwwwwo',
      'owppppppppppppwo',
      'owppppppppppppwo',
      'owbbbbbbbbbbbbwo',
      'owbBBBBBBBBBBbwo',
      'owbbbbbbbbbbbbwo',
      'owbbbbbbbbbbbbwo',
      'owbBBBBBBBBBBbwo',
      'owbbbbbbbbbbbbwo',
      'owBBBBBBBBBBBBwo',
      'owwwwwwwwwwwwwwo',
      'oWWWWWWWWWWWWWWo',
      'oooooooooooooooo',
      '................',
    ],
  })
}

function makeForgeTile(): HTMLCanvasElement {
  return bakeMatrix({
    palette: { o: '#141010', s: '#475569', d: '#334155', f: '#f97316', y: '#fde047', a: '#94a3b8' },
    rows: [
      'oooooooooooooooo',
      'osssssssssssssso',
      'osddddddddddddso',
      'osddfffyyfffddso',
      'osddffyyyyffddso',
      'osddfffyyfffddso',
      'osddddddddddddso',
      'ossssoooooosssso',
      'ossssoaaaassssso',
      'ossssoaaaassssso',
      'ossssssoosssssso',
      'ossssssoosssssso',
      'oddddddddddddddo',
      'oddddddddddddddo',
      'oooooooooooooooo',
      '................',
    ],
  })
}

function makeAlchemyTile(): HTMLCanvasElement {
  return bakeMatrix({
    palette: { o: '#141020', w: '#78350f', g: '#4ade80', c: '#38bdf8', p: '#e879f9', l: '#f8fafc' },
    rows: [
      'oooooooooooooooo',
      'owwwwwwwwwwwwwwo',
      'owwwoowwoowwooWo'.replace('W', 'w'),
      'owwocloowgplooWo'.replace('W', 'w'),
      'owwoccoowggpoowo',
      'owwoooowwoooowwo',
      'owwwwwwwwwwwwwwo',
      'owwwwwwppwwwwwoW'.replace('W', 'o'),
      'owwwwwppppwwwowo',
      'owwwwwpggpwwwowo',
      'owwwwwppppwwwowo',
      'owwwwwwppwwwwowo',
      'owwwwwwwwwwwwwwo',
      'oooooooooooooooo',
      '................',
      '................',
    ],
  })
}

export interface SpriteAtlas {
  saiyan: [HTMLCanvasElement, HTMLCanvasElement]
  alien: [HTMLCanvasElement, HTMLCanvasElement]
  /** Side-profile stride frames [contact A, passing/idle, contact B], facing right. */
  saiyanSide: [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement]
  alienSide: [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement]
  /** Back-facing walk-up stride frames [step A, passing/idle, step B]. */
  saiyanBack: [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement]
  alienBack: [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement]
  enemies: Record<'slime' | 'bandit' | 'cultist' | 'knight' | 'warden' | 'bat' | 'turret' | 'mimic' | 'goblin', HTMLCanvasElement>
  villagers: Record<'Elder' | 'Smith' | 'Healer' | 'Scout', HTMLCanvasElement>
  props: {
    pot: HTMLCanvasElement
    potBroken: HTMLCanvasElement
    portalOpen: HTMLCanvasElement
    portalLocked: HTMLCanvasElement
    crackedWall: HTMLCanvasElement
    dungeonGate: HTMLCanvasElement
    stairsDown: HTMLCanvasElement
    stairsUp: HTMLCanvasElement
    brazierLit: HTMLCanvasElement
    brazierOff: HTMLCanvasElement
    keyIcon: HTMLCanvasElement
    bed: HTMLCanvasElement
    forgeTile: HTMLCanvasElement
    alchemyTile: HTMLCanvasElement
  }
  biomes: Record<'meadow' | 'ember' | 'frost' | 'dream', BiomeTileSet>
}

let cached: SpriteAtlas | null = null

export function getAtlas(): SpriteAtlas {
  if (cached) return cached
  const chestClosed = makeChest(false)
  const chestOpen = makeChest(true)
  const shrineOn = makeShrine(true)
  const shrineOff = makeShrine(false)
  const farm = makeFarm()
  const well = makeWell()
  const ruin = makeRuin()

  const buildBiome = (
    g: [string, string, string, string],
    flowers: [string, string],
    p: [string, string, string, string],
    w: [string, string, string, string],
    tree: [string, string, string, string, string, string],
    wall: [string, string, string],
  ): BiomeTileSet => ({
    grass0: makeGrass(g[0], g[1], g[2], g[3], 0, flowers[0], flowers[1]),
    grass1: makeGrass(g[0], g[1], g[2], g[3], 1, flowers[0], flowers[1]),
    grassFlower: makeGrass(g[0], g[1], g[2], g[3], 2, flowers[0], flowers[1]),
    path: makePath(p[0], p[1], p[2], p[3]),
    water0: makeWater(w[0], w[1], w[2], w[3], 0),
    water1: makeWater(w[0], w[1], w[2], w[3], 1),
    tree: makeTree(tree[0], tree[1], tree[2], tree[3], tree[4], tree[5]),
    farm,
    well,
    ruin,
    shrineOn,
    shrineOff,
    chestClosed,
    chestOpen,
    roofBlue: makeRoof('#2563eb', '#60a5fa', '#1e3a8a'),
    roofRed: makeRoof('#c2410c', '#fb923c', '#7c2d12'),
    roofSlate: makeRoof('#4f46e5', '#818cf8', '#312e81'),
    wallWindow: makeWallWindow(wall[0], wall[1], wall[2]),
    wallDoor: makeWallDoor(wall[0], wall[1], wall[2]),
  })

  cached = {
    saiyan: [
      bakeMatrix({ rows: SAIYAN_ROWS_A, palette: SAIYAN_PAL }),
      bakeMatrix({ rows: SAIYAN_ROWS_B, palette: SAIYAN_PAL }),
    ],
    alien: [
      bakeMatrix({ rows: ALIEN_ROWS_A, palette: ALIEN_PAL }),
      bakeMatrix({ rows: ALIEN_ROWS_B, palette: ALIEN_PAL }),
    ],
    saiyanSide: SAIYAN_SIDE_ROWS.map((rows) => bakeMatrix({ rows, palette: SAIYAN_PAL })) as SpriteAtlas['saiyanSide'],
    alienSide: ALIEN_SIDE_ROWS.map((rows) => bakeMatrix({ rows, palette: ALIEN_PAL })) as SpriteAtlas['alienSide'],
    saiyanBack: SAIYAN_BACK_ROWS.map((rows) => bakeMatrix({ rows, palette: SAIYAN_PAL })) as SpriteAtlas['saiyanBack'],
    alienBack: ALIEN_BACK_ROWS.map((rows) => bakeMatrix({ rows, palette: ALIEN_PAL })) as SpriteAtlas['alienBack'],
    enemies: {
      slime: bakeMatrix({ rows: SLIME_ROWS, palette: SLIME_PAL }),
      bandit: bakeMatrix({ rows: BANDIT_ROWS, palette: BANDIT_PAL }),
      cultist: bakeMatrix({ rows: CULTIST_ROWS, palette: CULTIST_PAL }),
      knight: bakeMatrix({ rows: KNIGHT_ROWS, palette: KNIGHT_PAL }),
      warden: bakeMatrix({ rows: WARDEN_ROWS, palette: WARDEN_PAL }),
      bat: bakeMatrix({ rows: BAT_ROWS, palette: BAT_PAL }),
      turret: bakeMatrix({ rows: TURRET_ROWS, palette: TURRET_PAL }),
      mimic: bakeMatrix({ rows: MIMIC_ROWS, palette: MIMIC_PAL }),
      goblin: bakeMatrix({ rows: GOBLIN_ROWS, palette: GOBLIN_PAL }),
    },
    props: {
      pot: makePot(false),
      potBroken: makePot(true),
      portalOpen: makePortal(true),
      portalLocked: makePortal(false),
      crackedWall: makeCrackedWall(),
      dungeonGate: makeDungeonGate(),
      stairsDown: makeStairs(true),
      stairsUp: makeStairs(false),
      brazierLit: makeBrazier(true),
      brazierOff: makeBrazier(false),
      keyIcon: makeKeyIcon(),
      bed: makeBed(),
      forgeTile: makeForgeTile(),
      alchemyTile: makeAlchemyTile(),
    },
    villagers: {
      Elder: bakeMatrix(makeVillagerDef('#8b5cf6', '#5b21b6', '#cbd5e1', '#7c3aed')),
      Smith: bakeMatrix(makeVillagerDef('#d97706', '#92400e', '#451a03')),
      Healer: bakeMatrix(makeVillagerDef('#0ea5e9', '#0369a1', '#facc15')),
      Scout: bakeMatrix(makeVillagerDef('#22c55e', '#15803d', '#92400e', '#166534')),
    },
    biomes: {
      meadow: buildBiome(
        ['#3c8044', '#46914c', '#63b559', '#2b6135'],
        ['#fef08a', '#f9a8d4'],
        ['#8c6239', '#c9a06b', '#dec08f', '#a67b4d'],
        ['#1d5e91', '#277bb5', '#64c2ed', '#d9bf8c'],
        ['#142b1c', '#7c4e2a', '#4a2b14', '#1d522c', '#2e7d3c', '#5eb857'],
        ['#efe0c0', '#c7b088', '#6b4226'],
      ),
      ember: buildBiome(
        ['#693d30', '#7a4838', '#995b45', '#4d2b22'],
        ['#fb923c', '#fde047'],
        ['#472a21', '#8a5f49', '#ab7b61', '#694433'],
        ['#9a3412', '#c2410c', '#fb923c', '#543025'],
        ['#261310', '#4f2c22', '#301913', '#4d1e18', '#7d2f23', '#b84c32'],
        ['#d4beb0', '#9e8372', '#4d3025'],
      ),
      frost: buildBiome(
        ['#bcd7eb', '#d2e6f5', '#f0f9ff', '#92b4cf'],
        ['#ffffff', '#7dd3fc'],
        ['#475569', '#94a3b8', '#cbd5e1', '#64748b'],
        ['#0c5280', '#0284c7', '#7dd3fc', '#e0f2fe'],
        ['#152533', '#4f4640', '#2e2925', '#1e425c', '#2f6a8f', '#a8dcf7'],
        ['#e2e8f0', '#94a3b8', '#475569'],
      ),
      dream: buildBiome(
        ['#472e75', '#55388a', '#7452b3', '#321f57'],
        ['#f5d0fe', '#93c5fd'],
        ['#3a2263', '#8060ad', '#ad90d9', '#61458c'],
        ['#4c1d95', '#7e22ce', '#e879f9', '#c4b5fd'],
        ['#1a0d30', '#3d2461', '#23133b', '#2e1654', '#5f2ea6', '#b774f7'],
        ['#e9d5ff', '#a78bfa', '#4c1d95'],
      ),
    },
  }
  return cached
}
