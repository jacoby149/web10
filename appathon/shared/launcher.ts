/** The shelf. Each cover is drawn in its game's own style on a 200 x 200 square. */

interface Entry { kind: 'games' | 'art'; name: string; path: string; cover: string }

const grid = (rows: string[], size: number, left: number, top: number, cell: (key: string, x: number, y: number) => string): string =>
  rows.map((row, y) => [...row].map((key, x) => key === '.' ? '' : cell(key, left + x * size, top + y * size)).join('')).join('')

const mineColors: Record<string, string> = { 1: '#00f', 2: '#007b00', 3: '#f00' }
const bubbleColors: Record<string, string> = { r: '#ff4d6d', o: '#ff9a1f', y: '#ffd02e', g: '#2fc46b', b: '#3b82f6' }
const brickColors: Record<string, string> = { s: '#b9c2d0', r: '#e0332f', y: '#f2c52c', b: '#2f6fe0', g: '#31b356' }

const playingCard = (x: number, y: number, turn: number, rank: string, suit: string, color: string, face = '#fffdf6'): string =>
  `<g transform="translate(${x} ${y}) rotate(${turn})" fill="${color}" font-family="Georgia,serif" font-weight="700"><rect x="-37" y="-52" width="74" height="104" rx="7" fill="${face}" stroke="#0004"/><text x="-31" y="-31" font-size="21">${rank}</text><text y="26" font-size="54" text-anchor="middle">${suit}</text></g>`

const cube = (x: number, y: number, top: string, left: string, right: string): string =>
  `<path d="M${x} ${y}l26-13 26 13-26 13z" fill="${top}"/><path d="M${x} ${y}l26 13v26l-26-13z" fill="${left}"/><path d="M${x + 52} ${y}l-26 13v26l26-13z" fill="${right}"/>`

const petals = Array.from({ length: 12 }, (_, i) =>
  `<g transform="rotate(${i * 30} 100 100)" fill="none" stroke-linecap="round" stroke-width="5"><path d="M100 82c26-14 8-40 26-62" stroke="#ff5470"/><path d="M106 70c22 2 26-20 46-22" stroke="#ffc14d"/><path d="M100 60c-6-14 6-20 0-34" stroke="#2ad4c9"/></g>`).join('')

const entries: Entry[] = [
  { kind: 'games', name: 'Web10 Worlds', path: 'games/web10-worlds/', cover: `<rect width="200" height="200" fill="#3f8fdc"/><path d="M0 128q26-22 52-6 28-24 60 0 34-22 88-4v82H0z" fill="#cfe3f2"/><path d="M0 164q40-22 82-4 48-22 118 0v40H0z" fill="#fff8ea"/><g transform="translate(19 46) scale(.8)">${[[74, 146], [48, 133], [100, 133], [74, 120]].map(([x, y]) => cube(x!, y!, '#8f94a0', '#747986', '#5b606d')).join('')}${[[74, 94], [48, 107], [100, 107], [22, 120], [126, 120], [74, 120], [48, 133], [100, 133]].map(([x, y]) => cube(x!, y! - 26, '#7dbb4e', '#8d6242', '#6d4a31')).join('')}${cube(74, 68, '#c49a6c', '#6b4a35', '#51372a')}${cube(74, 42, '#c49a6c', '#6b4a35', '#51372a')}${[[74, -10], [48, 3], [100, 3], [22, 16], [126, 16], [74, 16], [48, 29], [100, 29], [74, 42], [74, -10]].map(([x, y]) => cube(x!, y!, '#ffc0d4', '#f3a6c0', '#cf83a0')).join('')}</g>` },
  { kind: 'games', name: 'web10 paintball', path: 'games/web10-paintball/', cover: `<rect width="200" height="200" fill="#4a3a8c"/><path d="M0 112q50-24 100 0t100-8v96H0z" fill="#ff9c6b"/><circle cx="152" cy="52" r="24" fill="#ffe0a8"/><g fill="#b7ec2f"><circle cx="52" cy="148" r="22"/><circle cx="76" cy="138" r="10"/><circle cx="32" cy="132" r="7"/><circle cx="62" cy="176" r="6"/><circle cx="28" cy="166" r="8"/></g><g fill="#ff3b6b"><circle cx="122" cy="108" r="30"/><circle cx="154" cy="92" r="11"/><circle cx="152" cy="132" r="8"/><circle cx="96" cy="84" r="9"/><circle cx="110" cy="146" r="7"/></g><circle cx="112" cy="96" r="8" fill="#fff8"/><path d="M74 108 104 62l22 50z" fill="#ffd21f" stroke="#1d1730" stroke-width="5" stroke-linejoin="round"/><circle cx="102" cy="94" r="4" fill="#1d1730"/><circle cx="116" cy="90" r="4" fill="#1d1730"/>` },
  { kind: 'games', name: 'Tetris', path: 'games/tetris/', cover: `<rect width="200" height="200" fill="#9bbc0f"/>${grid(['....a.....', '...aaa....', '..........', '..........', 'b.......cc', 'b......cc.', 'bdd.eee.ff', 'bdd...e.ff'], 20, 0, 40, (key, x, y) => `<rect x="${x + 1}" y="${y + 1}" width="18" height="18" fill="#0f380f"/><rect x="${x + 4}" y="${y + 4}" width="12" height="12" fill="${'ace'.includes(key) ? '#8bac0f' : '#306230'}"/>`)}` },
  { kind: 'games', name: 'Minesweeper', path: 'games/minesweeper/', cover: `<rect width="200" height="200" fill="#c0c0c0"/>${grid(['##1.#', '#f2..', '#31..', '##1..', '####1'], 40, 0, 0, (key, x, y) => mineColors[key] ? `<text x="${x + 20}" y="${y + 31}" font-family="Arial Black,Arial" font-weight="900" font-size="28" text-anchor="middle" fill="${mineColors[key]}">${key}</text>` : `<path d="M${x} ${y}h40l-5 5h-30v30l-5 5z" fill="#fff"/><path d="M${x + 40} ${y}v40h-40l5-5h30v-30z" fill="#808080"/>${key === 'f' ? `<path d="M${x + 22} ${y + 8}v18" stroke="#000" stroke-width="3"/><path d="M${x + 23} ${y + 7}l-14 7 14 7z" fill="red"/><path d="M${x + 11} ${y + 26}h19v5h-19z"/>` : ''}`)}<path d="M0 0h200v200H0z" fill="none" stroke="#808080" stroke-width="2"/>` },
  { kind: 'games', name: 'Solitaire', path: 'games/solitaire/', cover: `<rect width="200" height="200" fill="#127040"/>${playingCard(62, 112, -18, 'K', '♣', '#1c1b1a')}${playingCard(98, 100, 0, 'Q', '♥', '#c4161c')}${playingCard(136, 108, 17, 'A', '♠', '#1c1b1a')}` },
  { kind: 'games', name: 'Spider', path: 'games/spider/', cover: `<rect width="200" height="200" fill="#4b0e1a"/><g fill="none" stroke="#fff" stroke-opacity=".32" stroke-width="1.5"><path d="M200 0 0 60M200 0 40 200M200 0 140 200M200 0 0 0M200 0 200 200"/><path d="M130 0q8 10 3 21 14 16 24 34 12-2 25 5 8-6 18 0M60 0q14 20 6 42 26 26 46 65 26-4 52 11 18-10 36 0"/></g>${playingCard(78, 128, -7, 'K', '♠', '#17110f', '#f7f1e6')}<g transform="translate(140 70)" stroke="#0d0204" stroke-width="3" fill="none"><path d="M0-70V-8M-6-2-22-14-28 0M-6 2-24 4-30 18M-5 6-18 16-20 30M6-2 22-14 28 0M6 2 24 4 30 18M5 6 18 16 20 30"/><ellipse cy="8" rx="9" ry="12" fill="#0d0204"/><circle cy="-6" r="6" fill="#0d0204"/></g>` },
  { kind: 'games', name: 'Brick Breaker', path: 'games/brick-breaker/', cover: `<rect width="200" height="200" fill="#0b1533"/>${grid(['sssss', 'rrrrr', 'yy.yy', 'b...b'], 40, 0, 18, (key, x, y) => `<rect x="${x + 1.5}" y="${18 + (y - 18) / 2}" width="37" height="17" fill="${brickColors[key]}"/><path d="M${x + 1.5} ${18 + (y - 18) / 2}h37v4h-37z" fill="#fff8"/>`)}<path d="m96 86 34 60" stroke="#fff" stroke-opacity=".25" stroke-width="8" stroke-linecap="round"/><circle cx="96" cy="84" r="8" fill="#fff"/><rect x="92" y="166" width="78" height="15" rx="7.5" fill="#d9252b"/><path d="M110 166h42v15h-42z" fill="#d5dce8"/><path d="M110 169h42v3h-42z" fill="#fff"/>` },
  { kind: 'games', name: 'Bubble Shooter', path: 'games/bubble-shooter/', cover: `<rect width="200" height="200" fill="#6fd0f5"/>${grid(['rryyb', 'gyyb.', 'g.bb.'], 40, 20, 18, (key, x, y) => { const row = (y - 18) / 40; const cx = x + (row % 2) * 20; const cy = 18 + row * 35; return `<circle cx="${cx}" cy="${cy}" r="19" fill="${bubbleColors[key]}"/><ellipse cx="${cx - 6}" cy="${cy - 8}" rx="7" ry="4" fill="#fffb" transform="rotate(-30 ${cx - 6} ${cy - 8})"/>` })}<path d="M100 164 128 122" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-dasharray="0 13"/><circle cx="100" cy="172" r="21" fill="#ff9a1f"/><ellipse cx="93" cy="163" rx="8" ry="4.500" fill="#fffb"/>` },
  { kind: 'games', name: 'Snake', path: 'https://www.web10.app/docs/snake/', cover: `<rect width="200" height="200" fill="#1d3b2a"/><path d="M40 160H90V110H50V60H130V130" fill="none" stroke="#7ddc5a" stroke-width="22" stroke-linejoin="round" stroke-linecap="round"/><circle cx="126" cy="128" r="3"/><circle cx="135" cy="128" r="3"/><circle cx="160" cy="164" r="11" fill="#ff5043"/><path d="M160 153q2-8 9-9" stroke="#7ddc5a" stroke-width="4" fill="none"/>` },
  { kind: 'art', name: 'Voxel Painter', path: 'art/voxel-painter/', cover: `<rect width="200" height="200" fill="#a5ddf3"/>${cube(74, 92, '#79cf56', '#57a03b', '#458230')}${cube(48, 105, '#79cf56', '#57a03b', '#458230')}${cube(100, 105, '#79cf56', '#57a03b', '#458230')}${cube(74, 118, '#79cf56', '#57a03b', '#458230')}${cube(74, 79, '#b06a38', '#8a4f26', '#6f3f1d')}${cube(74, 53, '#ff6b6b', '#d8434a', '#b0323a')}` },
  { kind: 'art', name: 'Painter', path: 'art/painter-studio/', cover: `<rect width="200" height="200" fill="#c99a62"/><path d="m28 34 140-12 10 146-142 10z" fill="#fff"/><g fill="none" stroke-linecap="round" stroke-width="13"><path d="M54 128c10-60 80-70 96-14" stroke="#e23b2e"/><path d="M68 132c8-40 56-46 68-14" stroke="#f5b921"/><path d="M83 135c5-20 30-24 39-14" stroke="#2475d0"/></g>` },
  { kind: 'art', name: 'Art Toys', path: 'art/art-toys/', cover: `<rect width="200" height="200"/>${petals}` },
]

const { kind, root } = document.body.dataset
const shelf = document.querySelector('#shelf')
for (const entry of entries.filter((item) => item.kind === kind)) {
  const link = document.createElement('a')
  link.className = 'tile'
  link.href = entry.path.startsWith('https:') ? entry.path : `${root}${entry.path}`
  link.innerHTML = `<svg viewBox="0 0 200 200" aria-hidden="true">${entry.cover}</svg>`
  link.append(entry.name)
  shelf?.append(link)
}
