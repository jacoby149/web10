/** Pure parser for classic Bukkit-style slash commands inside Web10 Worlds chat. */
import { DIMENSION_ACCESS_LEVELS, DIMENSION_STYLES, type DimensionAccess, type DimensionStyle } from './multiverse'
import { WANDS, type WandId } from './wands'

export type Command =
  | { kind: 'help' }
  | { kind: 'mv-list' }
  | { kind: 'mv-create'; name: string; style: DimensionStyle; access: DimensionAccess }
  | { kind: 'mv-tp'; target: string }
  | { kind: 'mv-portal'; target: string }
  | { kind: 'wand-list' }
  | { kind: 'wand-set'; wand: WandId }
  | { kind: 'pos'; which: 1 | 2 }
  | { kind: 'set'; block: string }
  | { kind: 'copy' }
  | { kind: 'cut' }
  | { kind: 'paste' }
  | { kind: 'rotate'; steps: 1 | 2 | 3 }
  | { kind: 'rg-info' }
  | { kind: 'rg-set'; access: DimensionAccess }
  | { kind: 'perms' }
  | { kind: 'setspawn' }
  | { kind: 'spawn' }
  | { kind: 'setwarp'; name: string }
  | { kind: 'warp'; name: string }
  | { kind: 'warps' }
  | { kind: 'delwarp'; name: string }
  | { kind: 'explore' }
  | { kind: 'tp'; player: string }
  | { kind: 'unknown'; raw: string; message: string }

export const HELP_LINES: readonly string[] = [
  'Commands:',
  '/help — Show this list',
  '/setspawn — Set this world’s spawn point here (owner)',
  '/spawn — Teleport to this world’s spawn point',
  '/setwarp <name> — Save a named teleport point here',
  '/warp <name> — Teleport to a named warp',
  '/warps — List all named warps',
  '/delwarp <name> — Delete a named warp',
  '/side list — List side worlds',
  '/side create <name> [biomes|flat|peaks|oasis] [builders|mods|locked]',
  '/side flat <name> — Shortcut for a totally flat grassland world',
  '/side tp <world> — Jump to a side world',
  '/side portal <world> — Place a portal at your feet',
  '/wand [name|list] — Equip a build wand (left click pos1, right click pos2)',
  '/pos1, /pos2, /set <block> — Select & fill an area',
  '/copy, /cut, /paste, /rotate [90|180|270] — Copy & paste selections',
  '/rules [builders|mods|locked] — View or set the edit rule',
  '/invite — Open edit rules & invite',
  '/explore — Browse public worlds',
  '/tp <player> — Jump to an online player',
]

const WAND_IDS = new Set<string>(WANDS.map((w) => w.id))

/** Returns null when `raw` is ordinary chat text rather than a slash command. */
export function parseCommand(raw: string): Command | null {
  const trimmed = raw.trim()
  if (!trimmed.startsWith('/')) return null
  const parts = trimmed.slice(1).trim().split(/\s+/).filter(Boolean)
  const head = (parts[0] ?? '').toLowerCase().replace(/^\/+/, '')
  const rest = parts.slice(1)

  if (!head || head === 'help' || head === '?') return { kind: 'help' }

  // The short aliases stay so existing players' habits keep working.
  if (head === 'side' || head === 'mv' || head === 'multiverse') {
    const sub = (rest[0] ?? 'list').toLowerCase()
    if (sub === 'list' || sub === 'ls') return { kind: 'mv-list' }
    if (sub === 'flat') {
      const name = rest.slice(1).join(' ').trim().slice(0, 32)
      return name
        ? { kind: 'mv-create', name, style: 'flat', access: 'builders' }
        : { kind: 'unknown', raw: trimmed, message: 'Usage: /side flat <name>' }
    }
    if (sub === 'tp' || sub === 'go') {
      const target = rest.slice(1).join(' ').trim()
      return target ? { kind: 'mv-tp', target } : { kind: 'unknown', raw: trimmed, message: 'Usage: /side tp <world>' }
    }
    if (sub === 'portal') {
      const target = rest.slice(1).join(' ').trim()
      return target ? { kind: 'mv-portal', target } : { kind: 'unknown', raw: trimmed, message: 'Usage: /side portal <world>' }
    }
    if (sub === 'create' || sub === 'new') {
      const tokens = [...rest.slice(1)]
      let access: DimensionAccess = 'builders'
      let style: DimensionStyle = 'biomes'
      if (tokens.length > 1 && DIMENSION_ACCESS_LEVELS.includes(tokens.at(-1)!.toLowerCase() as DimensionAccess)) {
        access = tokens.pop()!.toLowerCase() as DimensionAccess
      }
      if (tokens.length > 1 && DIMENSION_STYLES.includes(tokens.at(-1)!.toLowerCase() as DimensionStyle)) {
        style = tokens.pop()!.toLowerCase() as DimensionStyle
      }
      const name = tokens.join(' ').trim().slice(0, 32)
      return name
        ? { kind: 'mv-create', name, style, access }
        : { kind: 'unknown', raw: trimmed, message: 'Usage: /side create <name> [biomes|flat|peaks|oasis] [builders|mods|locked]' }
    }
    return { kind: 'unknown', raw: trimmed, message: 'Unknown /side subcommand. Try /help.' }
  }

  if (head === 'pos1') return { kind: 'pos', which: 1 }
  if (head === 'pos2') return { kind: 'pos', which: 2 }
  if (head === 'set') {
    const block = rest.join(' ').trim().toLowerCase()
    return block ? { kind: 'set', block } : { kind: 'unknown', raw: trimmed, message: 'Usage: /set <block> (e.g. /set stone, /set air)' }
  }
  if (head === 'copy') return { kind: 'copy' }
  if (head === 'cut') return { kind: 'cut' }
  if (head === 'paste') return { kind: 'paste' }
  if (head === 'rotate') {
    const deg = rest[0] ?? '90'
    if (deg === '90' || deg === '1') return { kind: 'rotate', steps: 1 }
    if (deg === '180' || deg === '2') return { kind: 'rotate', steps: 2 }
    if (deg === '270' || deg === '3') return { kind: 'rotate', steps: 3 }
    return { kind: 'unknown', raw: trimmed, message: 'Usage: /rotate [90|180|270]' }
  }
  if (head === 'wand' || head === 'we') {
    const id = (rest[0] ?? '').toLowerCase()
    // /wand with no args equips the selection wand right away.
    if (!id) return { kind: 'wand-set', wand: 'wand' }
    if (id === 'list' || id === 'ls') return { kind: 'wand-list' }
    if (WAND_IDS.has(id)) return { kind: 'wand-set', wand: id as WandId }
    return { kind: 'unknown', raw: trimmed, message: `Unknown wand "${rest[0]}". Try /wand list.` }
  }

  if (head === 'rules' || head === 'rg') {
    const arg = (rest[0] ?? '').toLowerCase()
    if (!arg || arg === 'info') return { kind: 'rg-info' }
    if (DIMENSION_ACCESS_LEVELS.includes(arg as DimensionAccess)) return { kind: 'rg-set', access: arg as DimensionAccess }
    return { kind: 'unknown', raw: trimmed, message: 'Usage: /rules [builders|mods|locked]' }
  }

  if (head === 'setspawn') return { kind: 'setspawn' }
  if (head === 'spawn') return { kind: 'spawn' }
  if (head === 'setwarp') {
    const name = rest.join(' ').trim().slice(0, 32)
    return name ? { kind: 'setwarp', name } : { kind: 'unknown', raw: trimmed, message: 'Usage: /setwarp <name>' }
  }
  if (head === 'warp') {
    const name = rest.join(' ').trim().slice(0, 32)
    return name ? { kind: 'warp', name } : { kind: 'warps' }
  }
  if (head === 'warps') return { kind: 'warps' }
  if (head === 'delwarp' || head === 'rmwarp') {
    const name = rest.join(' ').trim().slice(0, 32)
    return name ? { kind: 'delwarp', name } : { kind: 'unknown', raw: trimmed, message: 'Usage: /delwarp <name>' }
  }
  if (head === 'lp' || head === 'perms' || head === 'permissions' || head === 'invite') return { kind: 'perms' }
  if (head === 'explore' || head === 'worlds') return { kind: 'explore' }
  if (head === 'tp') {
    const player = rest.join(' ').trim()
    return player ? { kind: 'tp', player } : { kind: 'unknown', raw: trimmed, message: 'Usage: /tp <player>' }
  }

  return { kind: 'unknown', raw: trimmed, message: `Unknown command "/${head}". Type /help for commands.` }
}
