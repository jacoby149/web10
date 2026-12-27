/** Block ids are part of the saved-world format: append, never renumber. */
export type Kind = 'air' | 'solid' | 'leaf' | 'glass' | 'water' | 'plant'
export interface Block { name: string; kind: Kind; color: string; side?: string }

export const BLOCKS: Block[] = [
  { name: 'Air', kind: 'air', color: '#000000' },
  { name: 'Grass', kind: 'solid', color: '#7dbb4e', side: '#8d6242' },
  { name: 'Earth', kind: 'solid', color: '#8d6242' },
  { name: 'Stone', kind: 'solid', color: '#8f94a0' },
  { name: 'Sand', kind: 'solid', color: '#ecd29a' },
  { name: 'Snow', kind: 'solid', color: '#f3f7fb' },
  { name: 'Water', kind: 'water', color: '#3aa0c8' },
  { name: 'Log', kind: 'solid', color: '#c49a6c', side: '#6b4a35' },
  { name: 'Leaves', kind: 'leaf', color: '#4f9a45' },
  { name: 'Blossom', kind: 'leaf', color: '#f3a6c0' },
  { name: 'Amber leaves', kind: 'leaf', color: '#e8913a' },
  { name: 'Planks', kind: 'solid', color: '#cf9f68' },
  { name: 'Brick', kind: 'solid', color: '#b9573f' },
  { name: 'Slate', kind: 'solid', color: '#49536a' },
  { name: 'Plaster', kind: 'solid', color: '#f0e8da' },
  { name: 'Glass', kind: 'glass', color: '#bfe8f0' },
  { name: 'Lamp', kind: 'solid', color: '#ffd685' },
  { name: 'Mossy stone', kind: 'solid', color: '#76875f' },
  { name: 'Gold', kind: 'solid', color: '#f5bd2f' },
  { name: 'Red', kind: 'solid', color: '#dc4040' },
  { name: 'Orange', kind: 'solid', color: '#f08030' },
  { name: 'Yellow', kind: 'solid', color: '#f7d546' },
  { name: 'Green', kind: 'solid', color: '#4bb062' },
  { name: 'Teal', kind: 'solid', color: '#29a99f' },
  { name: 'Blue', kind: 'solid', color: '#3f74d8' },
  { name: 'Violet', kind: 'solid', color: '#8659cc' },
  { name: 'Pink', kind: 'solid', color: '#ee7fae' },
  { name: 'Black', kind: 'solid', color: '#292a30' },
  { name: 'Tall grass', kind: 'plant', color: '#86c254' },
  { name: 'Poppy', kind: 'plant', color: '#ee4b3c' },
  { name: 'Bluebell', kind: 'plant', color: '#6b86ee' },
  { name: 'Daisy', kind: 'plant', color: '#fff3c4' },
]

export const AIR = 0, GRASS = 1, EARTH = 2, STONE = 3, SAND = 4, SNOW = 5, WATER = 6, LOG = 7, LEAVES = 8, BLOSSOM = 9, AMBER = 10,
  PLANKS = 11, BRICK = 12, SLATE = 13, PLASTER = 14, GLASS = 15, LAMP = 16, MOSS = 17, RED = 19, TALL = 28, POPPY = 29, BLUEBELL = 30, DAISY = 31

const table = (test: (kind: Kind) => boolean): Uint8Array => Uint8Array.from(BLOCKS, ({ kind }) => Number(test(kind)))
/** Hides the faces behind it. */
export const OPAQUE = table((kind) => kind === 'solid' || kind === 'leaf')
/** Stops feet. */
export const SOLID = table((kind) => kind === 'solid' || kind === 'leaf' || kind === 'glass')
/** A new block may take its place. */
export const SOFT = table((kind) => kind === 'air' || kind === 'water' || kind === 'plant')
export const PLANT = table((kind) => kind === 'plant')
/** How much light is lost passing through; 15 stops it. */
export const ABSORB = Uint8Array.from(BLOCKS, ({ kind }) => ({ air: 0, plant: 0, glass: 0, water: 1, leaf: 2, solid: 15 })[kind])
