/**
 * Rankings: documents a node keeps sorted by a formula you write.
 *
 * The node reads numbers, applies the formula and sorts. It does not know what the
 * formula means. `powerMeanRanking` writes a good one for you: a tunable mix of
 * whatever you count, times freshness. Use your own `score` for anything else.
 */

/** A number to rank by: a total from one of the service's indexes. */
export interface V3RankingInput {
  /** `service.index`, such as `reactions.by_target`. Counted for each document. */
  total: string
  /** Only rows whose second key is this, such as `like`. */
  where?: string
  /** `n` counts rows (the default). `total` adds up the index's `sum`. */
  value?: 'n' | 'total'
}

export interface V3RankingSpec {
  /** The groups to rank documents in. */
  groups: string[]
  /** Leave out documents with any of these tags. */
  without?: string[]
  inputs?: Record<string, V3RankingInput>
  /** The knob settings to keep sorted, at most 1,024. Each names the same knobs. */
  settings: Record<string, number>[]
  /**
   * The formula, over your inputs, your knobs and `posted` (days since 1970, with
   * fractions). It may use + - * /, comparisons, ln, exp, pow, sqrt, abs, greatest,
   * least and if. It cannot read the current time: a stored order must hold still.
   */
  score: string
}

export const MAX_RANKING_SETTINGS = 1024

/** The text of one setting, as the `knobs` column holds it. */
export function knobsKey(setting: Record<string, number>): string {
  return JSON.stringify(Object.fromEntries(Object.keys(setting).sort().map((name) => [name, setting[name] + 0 || 0])))
}

const share = (value: number) => Math.round(value * 1e6) / 1e6

/**
 * A mixer that is already sorted at every setting.
 *
 * ```ts
 * const hot = powerMeanRanking({
 *   groups: [board],
 *   mix: { likes: { total: 'reactions.by_target', where: 'like' }, comments: { total: 'comments.by_post' } },
 *   steps: 6,
 *   freshness: [0, 0.5, 1, 2, 4, 8],
 * })
 * await w.declareIndexes('posts', { hot: hot.spec })
 * await w.query(`SELECT doc_id, author_key FROM posts.hot WHERE knobs = '${hot.key({ likes: 3, comments: 2, freshness: 2 })}' ORDER BY rank LIMIT 50`)
 * ```
 *
 * - Each fader in `mix` has positions 0 to `steps - 1`. Only their balance counts.
 * - `freshness` values are how fast things cool: at 0.7 a day newer is twice as hot.
 * - `character` below 0 wants every number to be good; above 0, one is enough.
 *
 * With every fader at 0 the order is newest first.
 */
export function powerMeanRanking<Name extends string>(options: {
  groups: string[]
  without?: string[]
  mix: Record<Name, V3RankingInput>
  steps?: number
  freshness?: number[]
  character?: number[]
}): { spec: V3RankingSpec; key: (faders: Record<Name, number> & { freshness: number; character?: number }) => string } {
  const names = Object.keys(options.mix) as Name[]
  const { steps = 6, freshness = [0, 0.5, 1, 2, 4, 8], character = [0] } = options

  const setting = (faders: Record<string, number>): Record<string, number> => {
    const sum = names.reduce((total, name) => total + Math.max(0, faders[name] || 0), 0)
    const used = names.filter((name) => faders[name] > 0).length
    return {
      ...Object.fromEntries(names.map((name) => [`${name}_weight`, sum ? share(Math.max(0, faders[name] || 0) / sum) : 0])),
      // Nothing to mix: time alone decides, at any speed. One number needs no mean.
      freshness: sum ? faders.freshness : 1,
      character: used > 1 ? faders.character ?? character[0] : 0,
    }
  }

  let faders: Record<string, number>[] = [{}]
  for (const name of names) faders = faders.flatMap((f) => Array.from({ length: steps }, (_, step) => ({ ...f, [name]: step })))
  const asked = faders.length * freshness.length * character.length
  if (asked > MAX_RANKING_SETTINGS) throw new Error(`${asked} knob settings asked for; the limit is ${MAX_RANKING_SETTINGS}`)
  const settings = new Map<string, Record<string, number>>()
  for (const f of faders) for (const speed of freshness) for (const c of character) {
    const one = setting({ ...f, freshness: speed, character: c })
    settings.set(knobsKey(one), one)
  }

  const sum = (part: (name: Name) => string) => names.map((name) => `${name}_weight * ${part(name)}`).join(' + ')
  return {
    spec: {
      groups: options.groups,
      ...(options.without ? { without: options.without } : {}),
      inputs: options.mix,
      settings: [...settings.values()],
      // The log of (power mean × freshness). Time stays outside the mean, so everything
      // cools at the same rate and the order holds still.
      score: `if(${names.map((name) => `${name}_weight`).join(' + ')} = 0, 0, if(character = 0, ` +
        `${sum((name) => `ln(1 + ${name})`)}, ln(${sum((name) => `pow(1 + ${name}, character)`)}) / character)) + freshness * posted`,
    },
    key: (faders) => knobsKey(setting(faders)),
  }
}
