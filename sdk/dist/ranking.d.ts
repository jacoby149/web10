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
    total: string;
    /** Only rows whose second key is this, such as `like`. */
    where?: string;
    /** `n` counts rows (the default). `total` adds up the index's `sum`. */
    value?: 'n' | 'total';
}
export interface V3RankingSpec {
    /** The groups to rank documents in. */
    groups: string[];
    /** Leave out documents with any of these tags. */
    without?: string[];
    inputs?: Record<string, V3RankingInput>;
    /** The knob settings to keep sorted, at most 1,024. Each names the same knobs. */
    settings: Record<string, number>[];
    /**
     * The formula, over your inputs, your knobs and `posted` (days since 1970, with
     * fractions). It may use + - * /, comparisons, ln, exp, pow, sqrt, abs, greatest,
     * least and if. It cannot read the current time: a stored order must hold still.
     */
    score: string;
}
export declare const MAX_RANKING_SETTINGS = 1024;
/** The text of one setting, as the `knobs` column holds it. */
export declare function knobsKey(setting: Record<string, number>): string;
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
export declare function powerMeanRanking<Name extends string>(options: {
    groups: string[];
    without?: string[];
    mix: Record<Name, V3RankingInput>;
    steps?: number;
    freshness?: number[];
    character?: number[];
}): {
    spec: V3RankingSpec;
    key: (faders: Record<Name, number> & {
        freshness: number;
        character?: number;
    }) => string;
};
//# sourceMappingURL=ranking.d.ts.map