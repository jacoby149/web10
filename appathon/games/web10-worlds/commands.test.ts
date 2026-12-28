import { describe, expect, it } from 'vitest'
import { HELP_LINES, parseCommand } from './commands'

describe('chat slash commands', () => {
  it('leaves normal chat messages untouched', () => {
    expect(parseCommand('hello world')).toBeNull()
    expect(parseCommand('   hey /not-a-command')).toBeNull()
  })

  it('parses /help, /mv, /wand, /rg, /lp, /explore, and /tp', () => {
    expect(parseCommand('/help')).toEqual({ kind: 'help' })
    expect(HELP_LINES.some((l) => l.includes('/side create'))).toBe(true)
    expect(HELP_LINES.join(' ')).not.toMatch(/worldedit|worldguard|luckperms|multiverse/i)
    expect(parseCommand('/side list')).toEqual({ kind: 'mv-list' })
    expect(parseCommand('/mv list')).toEqual({ kind: 'mv-list' })
    expect(parseCommand('/rules locked')).toEqual({ kind: 'rg-set', access: 'locked' })
    expect(parseCommand('/mv create Sky Studio flat mods')).toEqual({
      kind: 'mv-create', name: 'Sky Studio', style: 'flat', access: 'mods',
    })
    expect(parseCommand('/mv create Oasis oasis')).toEqual({
      kind: 'mv-create', name: 'Oasis', style: 'oasis', access: 'builders',
    })
    expect(parseCommand('/mv flat Studio')).toEqual({
      kind: 'mv-create', name: 'Studio', style: 'flat', access: 'builders',
    })
    expect(parseCommand('/mv tp sky-studio')).toEqual({ kind: 'mv-tp', target: 'sky-studio' })
    expect(parseCommand('/mv portal Overworld')).toEqual({ kind: 'mv-portal', target: 'Overworld' })
    expect(parseCommand('/wand')).toEqual({ kind: 'wand-set', wand: 'wand' })
    expect(parseCommand('//wand')).toEqual({ kind: 'wand-set', wand: 'wand' })
    expect(parseCommand('/wand list')).toEqual({ kind: 'wand-list' })
    expect(parseCommand('/wand portal')).toEqual({ kind: 'wand-set', wand: 'portal' })
    expect(parseCommand('/pos1')).toEqual({ kind: 'pos', which: 1 })
    expect(parseCommand('/pos2')).toEqual({ kind: 'pos', which: 2 })
    expect(parseCommand('//set stone')).toEqual({ kind: 'set', block: 'stone' })
    expect(parseCommand('//copy')).toEqual({ kind: 'copy' })
    expect(parseCommand('//cut')).toEqual({ kind: 'cut' })
    expect(parseCommand('/paste')).toEqual({ kind: 'paste' })
    expect(parseCommand('//rotate 180')).toEqual({ kind: 'rotate', steps: 2 })
    expect(parseCommand('/rotate')).toEqual({ kind: 'rotate', steps: 1 })
    expect(parseCommand('/rg')).toEqual({ kind: 'rg-info' })
    expect(parseCommand('/rg locked')).toEqual({ kind: 'rg-set', access: 'locked' })
    expect(parseCommand('/lp')).toEqual({ kind: 'perms' })
    expect(parseCommand('/setspawn')).toEqual({ kind: 'setspawn' })
    expect(parseCommand('/spawn')).toEqual({ kind: 'spawn' })
    expect(parseCommand('/setwarp North Base')).toEqual({ kind: 'setwarp', name: 'North Base' })
    expect(parseCommand('/warp North Base')).toEqual({ kind: 'warp', name: 'North Base' })
    expect(parseCommand('/warp')).toEqual({ kind: 'warps' })
    expect(parseCommand('/warps')).toEqual({ kind: 'warps' })
    expect(parseCommand('/delwarp North Base')).toEqual({ kind: 'delwarp', name: 'North Base' })
    expect(parseCommand('/explore')).toEqual({ kind: 'explore' })
    expect(parseCommand('/tp alice')).toEqual({ kind: 'tp', player: 'alice' })
  })

  it('returns clear errors for unknown or incomplete commands', () => {
    expect(parseCommand('/mv create')?.kind).toBe('unknown')
    expect(parseCommand('/wand lasers')?.kind).toBe('unknown')
    expect(parseCommand('/rg everyone')?.kind).toBe('unknown')
    expect(parseCommand('/nope')?.kind).toBe('unknown')
  })
})
