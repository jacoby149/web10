/** Borderlands × WoW procedural loot permutation engine (pure — no DOM, no network).
 *
 * Multiplies Weapon Archetype × Manufacturer × Element × Rarity × Wild Red-Text Affix
 * across all 10 equipment slots and 10 stats. Every weapon changes real-time combat!
 */

export type StatKey =
  | 'speech' | 'stealth' | 'lockpick' | 'alchemy'
  | 'attack' | 'destruction' | 'health' | 'defense' | 'fortune' | 'speed'

export type SlotKey =
  | 'pendant' | 'bracers' | 'lockpick' | 'spoon' | 'sword'
  | 'staff' | 'helmet' | 'chestplate' | 'ring' | 'boots'

export const SLOT_ORDER: SlotKey[] = [
  'pendant', 'bracers', 'lockpick', 'spoon', 'sword',
  'staff', 'helmet', 'chestplate', 'ring', 'boots',
]

export const SLOT_LABELS: Record<SlotKey, string> = {
  pendant: 'Pendant', bracers: 'Bracers', lockpick: 'Lockpick', spoon: 'Spoon', sword: 'Sword',
  staff: 'Staff', helmet: 'Helmet', chestplate: 'Chestplate', ring: 'Ring', boots: 'Boots',
}

export const STAT_LABELS: Record<StatKey, string> = {
  speech: 'Speech', stealth: 'Stealth', lockpick: 'Lockpick', alchemy: 'Alchemy',
  attack: 'Attack', destruction: 'Magic', health: 'Health', defense: 'Defense', fortune: 'Fortune', speed: 'Speed',
}

export const STAT_KEYS: StatKey[] = [
  'speech', 'stealth', 'lockpick', 'alchemy',
  'attack', 'destruction', 'health', 'defense', 'fortune', 'speed',
]

export const SLOT_PRIMARY_STAT: Record<SlotKey, StatKey> = {
  pendant: 'speech', bracers: 'stealth', lockpick: 'lockpick', spoon: 'alchemy', sword: 'attack',
  staff: 'destruction', helmet: 'health', chestplate: 'defense', ring: 'fortune', boots: 'speed',
}

/** WoW / Borderlands rarity ladder: Common → Uncommon → Rare → Epic → Legendary → Mythic. */
export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythic'

export const RARITY_ORDER: readonly Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic']

export const RARITY_LABELS: Record<Rarity, string> = {
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  epic: 'Epic',
  legendary: 'Legendary',
  mythic: 'Mythic',
}

export const RARITY_COLORS: Record<Rarity, string> = {
  common: '#cbd5e1',
  uncommon: '#4ade80',
  rare: '#38bdf8',
  epic: '#c084fc',
  legendary: '#fb923c',
  mythic: '#f472b6',
}

export const RARITY_MULT: Record<Rarity, number> = {
  common: 1,
  uncommon: 1.25,
  rare: 1.55,
  epic: 1.9,
  legendary: 2.35,
  mythic: 2.9,
}

export type ElementType = 'kinetic' | 'incendiary' | 'cryo' | 'shock' | 'corrosive' | 'void'

export const ELEMENTS: readonly ElementType[] = ['kinetic', 'incendiary', 'cryo', 'shock', 'corrosive', 'void']

export const ELEMENT_LABELS: Record<ElementType, string> = {
  kinetic: 'Kinetic',
  incendiary: 'Fire',
  cryo: 'Cryo',
  shock: 'Shock',
  corrosive: 'Acid',
  void: 'Void',
}

export const ELEMENT_COLORS: Record<ElementType, string> = {
  kinetic: '#f8fafc',
  incendiary: '#fb923c',
  cryo: '#67e8f9',
  shock: '#fde047',
  corrosive: '#84cc16',
  void: '#c084fc',
}

export type Manufacturer = 'hyper' | 'brute' | 'vortex' | 'chrono' | 'voidcorp' | 'chaos'

export const MANUFACTURERS: readonly Manufacturer[] = ['hyper', 'brute', 'vortex', 'chrono', 'voidcorp', 'chaos']

export const MANUFACTURER_LABELS: Record<Manufacturer, string> = {
  hyper: 'Hyper',
  brute: 'Brute',
  vortex: 'Vortex',
  chrono: 'Chrono',
  voidcorp: 'VoidCorp',
  chaos: 'Chaos',
}

export const MANUFACTURER_PERKS: Record<Manufacturer, string> = {
  hyper: '+15% crit chance',
  brute: 'Heavy knockback + blast',
  vortex: 'Shots bend & bounce',
  chrono: 'Rapid attack speed',
  voidcorp: 'Bonus void pierce',
  chaos: 'Random element per use',
}

/** Real-time combat geometry for weapons & A/B slot items. */
export type WeaponKind =
  | 'blade'
  | 'daggers'
  | 'lance'
  | 'blaster'
  | 'scatter'
  | 'chakram'
  | 'orb_staff'
  | 'bomb_lobber'
  | 'spoon'
  | 'persuade_horn'

export const WEAPON_KINDS: readonly WeaponKind[] = [
  'blade', 'daggers', 'lance', 'blaster', 'scatter',
  'chakram', 'orb_staff', 'bomb_lobber', 'spoon', 'persuade_horn',
]

export const WEAPON_KIND_LABELS: Record<WeaponKind, string> = {
  blade: 'Blade',
  daggers: 'Daggers',
  lance: 'Lance',
  blaster: 'Blaster',
  scatter: 'Scattergun',
  chakram: 'Chakram',
  orb_staff: 'Orb Staff',
  bomb_lobber: 'Bomb',
  spoon: 'Spoon',
  persuade_horn: 'Horn',
}

export function isMeleeKind(kind?: WeaponKind): boolean {
  return kind === 'blade' || kind === 'daggers' || kind === 'lance' || kind === 'spoon'
}

export type AffixId =
  | 'ricochet'
  | 'split'
  | 'vampiric'
  | 'nova_kill'
  | 'hero_beam'
  | 'dash_mine'
  | 'reflect'
  | 'homing'
  | 'chain_shock'
  | 'frost_shatter'
  | 'gravity_pull'
  | 'armor_melt'
  | 'persuade_aura'
  | 'loot_burst'

export const AFFIXES: readonly AffixId[] = [
  'ricochet', 'split', 'vampiric', 'nova_kill', 'hero_beam', 'dash_mine',
  'reflect', 'homing', 'chain_shock', 'frost_shatter', 'gravity_pull',
  'armor_melt', 'persuade_aura', 'loot_burst',
]

export const AFFIX_META: Record<AffixId, { prefix: string; redText: string }> = {
  ricochet: { prefix: 'Bouncing', redText: 'Refuses to stay in a straight line.' },
  split: { prefix: 'Fractal', redText: 'Two shots for the price of one crime.' },
  vampiric: { prefix: 'Leeching', redText: 'Tastes suspiciously like tomato soup.' },
  nova_kill: { prefix: 'Volcanic', redText: 'Every KO throws a tiny party.' },
  hero_beam: { prefix: 'Radiant', redText: 'It is dangerous to go alone... zap.' },
  dash_mine: { prefix: 'Trapper', redText: 'Leave a surprise in your dust.' },
  reflect: { prefix: 'Mirror', redText: 'No u.' },
  homing: { prefix: 'Seeking', redText: 'Good luck dodging that.' },
  chain_shock: { prefix: 'Tesla', redText: 'Everybody in the pool!' },
  frost_shatter: { prefix: 'Glacial', redText: 'Handle with oven mitts.' },
  gravity_pull: { prefix: 'Singularity', redText: 'Group hug!' },
  armor_melt: { prefix: 'Melting', redText: 'Warranty void on contact.' },
  persuade_aura: { prefix: 'Silver-Tongued', redText: 'Why fight when you can unionize?' },
  loot_burst: { prefix: 'Jackpot', redText: 'Drops extra shiny nonsense.' },
}

export interface Item {
  id: string
  slot: SlotKey
  aspect: StatKey
  level: number
  rarity: Rarity
  name: string
  stats: Partial<Record<StatKey, number>>
  /** Borderlands-style combat metadata (optional for backward compatibility with v1 saves). */
  kind?: WeaponKind
  element?: ElementType
  manufacturer?: Manufacturer
  affix?: AffixId
  redText?: string
  /** Whether this item can be equipped into the active Zelda A / B slots. */
  equippableAB?: boolean
}

const SLOT_DEFAULT_KINDS: Partial<Record<SlotKey, WeaponKind[]>> = {
  sword: ['blade', 'daggers', 'lance'],
  staff: ['blaster', 'scatter', 'chakram', 'orb_staff', 'bomb_lobber'],
  spoon: ['spoon'],
  pendant: ['persuade_horn'],
}

export function isEquippableAB(item: Item): boolean {
  if (item.equippableAB !== undefined) return item.equippableAB
  return item.slot === 'sword' || item.slot === 'staff' || item.slot === 'spoon' || item.slot === 'pendant' || item.kind !== undefined
}

export function defaultWeaponKind(slot: SlotKey): WeaponKind {
  if (slot === 'staff') return 'blaster'
  if (slot === 'spoon') return 'spoon'
  if (slot === 'pendant') return 'persuade_horn'
  return 'blade'
}

export function rollRarity(rng: () => number, bonusTier = 0): Rarity {
  const r = rng() - Math.min(0.28, bonusTier * 0.04)
  if (r < 0.03) return 'mythic'
  if (r < 0.11) return 'legendary'
  if (r < 0.27) return 'epic'
  if (r < 0.49) return 'rare'
  if (r < 0.76) return 'uncommon'
  return 'common'
}

export function generateItem(
  idSeed: string,
  slot: SlotKey,
  level: number,
  rng: () => number,
  forceRarity?: Rarity,
  opts?: { kind?: WeaponKind; element?: ElementType; manufacturer?: Manufacturer; affix?: AffixId; luckTier?: number },
): Item {
  const primary = SLOT_PRIMARY_STAT[slot]
  const aspect = STAT_KEYS[Math.floor(rng() * STAT_KEYS.length)]!
  const rarity = forceRarity ?? rollRarity(rng, opts?.luckTier ?? 0)
  const mult = RARITY_MULT[rarity]

  const stats: Partial<Record<StatKey, number>> = {}
  const baseVal = Math.max(1, Math.round((level * 2.2 + 2) * mult))
  stats[primary] = (stats[primary] ?? 0) + baseVal

  if (aspect !== primary) {
    stats[aspect] = (stats[aspect] ?? 0) + Math.max(1, Math.round(level * 1.15 * mult))
  } else {
    stats[primary] = (stats[primary] ?? 0) + Math.max(1, Math.round(level * 0.9 * mult))
  }

  const extraLines = rarity === 'mythic' ? 3 : rarity === 'legendary' ? 2 : rarity === 'epic' || rarity === 'rare' ? 1 : 0
  for (let i = 0; i < extraLines; i++) {
    const bonus = STAT_KEYS[Math.floor(rng() * STAT_KEYS.length)]!
    stats[bonus] = (stats[bonus] ?? 0) + Math.max(1, Math.round((level * 0.8 + 1) * (mult * 0.65)))
  }

  const kindPool = SLOT_DEFAULT_KINDS[slot]
  const kind: WeaponKind | undefined = opts?.kind ?? (kindPool ? kindPool[Math.floor(rng() * kindPool.length)]! : undefined)
  const element: ElementType = opts?.element ?? ELEMENTS[Math.floor(rng() * ELEMENTS.length)]!
  const manufacturer: Manufacturer = opts?.manufacturer ?? MANUFACTURERS[Math.floor(rng() * MANUFACTURERS.length)]!

  let affix: AffixId | undefined = opts?.affix
  if (!affix && (rarity === 'rare' || rarity === 'epic' || rarity === 'legendary' || rarity === 'mythic' || kind === 'spoon')) {
    affix = kind === 'spoon' && rng() < 0.7 ? 'reflect' : AFFIXES[Math.floor(rng() * AFFIXES.length)]!
  }

  const elemWord = element === 'kinetic' ? '' : `${ELEMENT_LABELS[element]} `
  const baseLabel = kind ? WEAPON_KIND_LABELS[kind] : SLOT_LABELS[slot]
  const prefixWord = affix ? `${AFFIX_META[affix].prefix} ` : ''
  const name = rarity === 'common'
    ? `${baseLabel} of ${STAT_LABELS[aspect]}`
    : `${MANUFACTURER_LABELS[manufacturer]} ${elemWord}${prefixWord}${baseLabel}`

  return {
    id: idSeed,
    slot,
    aspect,
    level,
    rarity,
    name,
    stats,
    kind,
    element,
    manufacturer,
    affix,
    redText: affix && (rarity === 'epic' || rarity === 'legendary' || rarity === 'mythic' || kind === 'spoon')
      ? AFFIX_META[affix].redText
      : undefined,
    equippableAB: Boolean(kind),
  }
}

export function itemPower(item: Item): number {
  let total = 0
  for (const key of STAT_KEYS) total += item.stats[key] ?? 0
  if (item.affix) total += item.level * 2
  return total
}

export function makeStarterLoadout(heroClass: 'saiyan' | 'alien', rng: () => number): {
  slotA: Item
  slotB: Item
  bag: Item[]
} {
  if (heroClass === 'saiyan') {
    const slotA = generateItem('starter-saiyan-blade', 'sword', 1, rng, 'uncommon', {
      kind: 'blade',
      element: 'incendiary',
      manufacturer: 'brute',
      affix: 'hero_beam',
    })
    slotA.name = 'Golden Energy Blade'
    slotA.redText = 'Hold A for a spinning aura slash!'
    const slotB = generateItem('starter-saiyan-blaster', 'staff', 1, rng, 'uncommon', {
      kind: 'blaster',
      element: 'shock',
      manufacturer: 'hyper',
    })
    slotB.name = 'Ki Pulse Cannon'
    const spoon = generateItem('starter-spoon', 'spoon', 1, rng, 'rare', {
      kind: 'spoon',
      element: 'kinetic',
      manufacturer: 'chaos',
      affix: 'reflect',
    })
    spoon.name = 'Deflecting Soup Spoon'
    spoon.redText = 'No u. Bats fireballs back at 3x.'
    const bomb = generateItem('starter-bomb', 'staff', 1, rng, 'uncommon', {
      kind: 'bomb_lobber',
      element: 'incendiary',
      manufacturer: 'brute',
    })
    bomb.name = 'Pocket Bomb Pouch'
    return { slotA, slotB, bag: [spoon, bomb] }
  }
  const slotA = generateItem('starter-alien-lance', 'sword', 1, rng, 'uncommon', {
    kind: 'lance',
    element: 'cryo',
    manufacturer: 'vortex',
    affix: 'frost_shatter',
  })
  slotA.name = 'Starlight Plasma Lance'
  slotA.redText = 'Freeze packs, then smash them!'
  const slotB = generateItem('starter-alien-orb', 'staff', 1, rng, 'uncommon', {
    kind: 'orb_staff',
    element: 'void',
    manufacturer: 'voidcorp',
    affix: 'gravity_pull',
  })
  slotB.name = 'Singularity Orb Staff'
  const bomb = generateItem('starter-alien-bomb', 'staff', 1, rng, 'uncommon', {
    kind: 'bomb_lobber',
    element: 'shock',
    manufacturer: 'chrono',
  })
  bomb.name = 'EMP Bomb Pouch'
  const horn = generateItem('starter-alien-horn', 'pendant', 1, rng, 'rare', {
    kind: 'persuade_horn',
    element: 'void',
    manufacturer: 'hyper',
    affix: 'persuade_aura',
  })
  horn.name = 'Mind-Trick Horn'
  horn.redText = 'Turn weak foes into loyal sidekicks.'
  return { slotA, slotB, bag: [bomb, horn] }
}

/** Formats a short human badge for an A/B item button. */
export function shortWeaponTag(item: Item): string {
  const k = item.kind ? WEAPON_KIND_LABELS[item.kind] : SLOT_LABELS[item.slot]
  const el = item.element && item.element !== 'kinetic' ? `${ELEMENT_LABELS[item.element]} ` : ''
  return `${el}${k}`
}
