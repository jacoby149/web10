/** Reads two real nodes with the social app's own mixer. Bundled by run.py. */
import { createMixedFeedReader, type Source, type SourcedPost } from '../../marketing/shared/discover/src/mixedFeed';

const seed = JSON.parse(process.env.SEED!);
const A = 'https://node-a.federation.test', B = 'https://node-b.federation.test';
const stage = process.env.STAGE!;
console.info = () => {};
const knobState = { recency: 2, likes: 3, comments: 1, halfLife: 2, character: 2 } as any;
const reader = (sources: Source[], initialCursor?: string) => createMixedFeedReader({
  sources, homeOrigin: A, credential: seed.alice, knobState, isCurrent: () => true, initialCursor,
});
const assert = (ok: unknown, what: string) => { if (!ok) throw Error(what); };
const mix = (a: number, b: number) => [{ origin: A, weight: a }, { origin: B, weight: b }];
const from = (posts: SourcedPost[], origin: string) => posts.filter(post => post.source_origin === origin);
const keys = (posts: SourcedPost[]) => posts.map(post => post.source_key);
const median = (values: number[]) => values.sort((x, y) => x - y)[values.length >> 1];

// Nodes allow 60 queries a minute per reader, so start pages at least this far apart.
const PAGE_GAP_MS = 1050;
let lastStart = 0;

/** A failed source read shortens the page, so it must never pass for a mixing result. */
async function read(sources: Source[], pages: number, cursor?: string, mayFail?: string) {
  const session = reader(sources, cursor), posts: SourcedPost[] = [], counts: number[] = [], ms: number[] = [], snapshots: string[] = [];
  let errors: Record<string, string> = {};
  for (let page = 0; page < pages; page++) {
    await Bun.sleep(Math.max(0, lastStart + PAGE_GAP_MS - performance.now()));
    const started = lastStart = performance.now(), result = await session.next();
    ms.push(performance.now() - started);
    posts.push(...result.posts); counts.push(from(result.posts, B).length);
    errors = result.errors; snapshots.push(session.snapshot());
    const unexpected = Object.entries(errors).filter(([origin]) => origin !== mayFail);
    assert(!unexpected.length, `a source read failed on page ${page + 1} after ${Math.round(ms.at(-1)!)} ms: ${JSON.stringify(unexpected)}`);
  }
  session.dispose();
  return { posts, counts, errors, snapshots, ms: Math.round(median(ms)) };
}

const out: Record<string, unknown> = {};
if (stage === 'mix') {
  const alone = { [A]: (await read(mix(100, 0), 8)).posts, [B]: (await read(mix(0, 100), 8)).posts };
  for (const origin of [A, B]) {
    assert(alone[origin].length === seed.posts_each, `all posts of ${origin}: ${alone[origin].length}`);
    assert(!alone[origin].some(post => [seed.a_closed, seed.b_closed].includes(post.author_username!)), 'closed group leaked');
  }
  // What a single merged ranking would show, using each node's own score for the same formula.
  const ranked = [...alone[A], ...alone[B]].sort((x, y) => (y as any).score - (x as any).score || (x.source_key < y.source_key ? -1 : 1));
  out.one_ranking_b_posts_in_first_100 = from(ranked.slice(0, 100), B).length;
  out.mixes = [];
  for (const [a, b] of [[100, 0], [99, 1], [90, 10], [75, 25], [50, 50], [10, 90]]) {
    const { posts, counts, ms, errors } = await read(mix(a, b), 5);
    assert(posts.length === 100 && !Object.keys(errors).length, `five full pages at ${a}:${b}: ${posts.length}`);
    assert(new Set(keys(posts)).size === posts.length, 'a post appeared twice');
    for (const origin of [A, B]) {
      const mine = keys(from(posts, origin));
      assert(JSON.stringify(mine) === JSON.stringify(keys(alone[origin]).slice(0, mine.length)), `order of ${origin} at ${a}:${b}`);
    }
    (out.mixes as unknown[]).push({ weights: [a, b], b_posts_per_page: counts, b_posts_of_100: from(posts, B).length, page_ms: ms });
  }
}
if (stage === 'resume') {
  // Save the position after every page, then reopen the feed from each one.
  let reopened = 0;
  for (const [a, b] of [[99, 1], [90, 10], [75, 25], [50, 50], [10, 90]]) {
    const whole = await read(mix(a, b), 5);
    for (let after = 1; after < 5; after++) {
      const rest = await read(mix(a, b), 5 - after, whole.snapshots[after - 1]);
      const want = keys(whole.posts.slice(after * 20)), got = keys(rest.posts);
      const at = want.findIndex((key, i) => key !== got[i]);
      assert(at < 0 && got.length === want.length, 'resuming changed the feed ' + JSON.stringify({ mix: [a, b], after, at, lengths: [got.length, want.length],
        want: want.slice(Math.max(0, at - 1), at + 3), got: got.slice(Math.max(0, at - 1), at + 3), cursor: JSON.parse(whole.snapshots[after - 1]) }));
      reopened++;
    }
    if (a === 75) out.cursor = whole.snapshots[1];
  }
  out.reopened_feeds_identical = reopened;
}
if (stage === 'removed') {
  const { posts, errors } = await read(mix(50, 50), 3);
  assert(!Object.keys(errors).length, 'no error expected');
  assert(!posts.some(post => post.author_username === seed.b_first.name && post.source_origin === B), 'removed follower still sees posts');
  assert(from(posts, B).length === 30, `B still fills its share: ${from(posts, B).length}`);
  out.removed_author_posts = 0; out.b_posts_of_60 = from(posts, B).length;
}
if (stage === 'down') {
  const { posts, errors } = await read(mix(75, 25), 3, seed.cursor, B);
  assert(Object.keys(errors).length === 1 && B in errors, 'only B fails');
  assert(from(posts, B).length === 0 && from(posts, A).length >= 55, `A keeps going: ${from(posts, A).length}`);
  out.posts_while_b_down = posts.length; out.error = Object.values(errors)[0];
}
if (stage === 'back') {
  const { posts, errors } = await read(mix(75, 25), 3, seed.cursor);
  assert(!Object.keys(errors).length && posts.length === 60 && from(posts, B).length === 15, `B returns: ${from(posts, B).length}`);
  out.posts = posts.length; out.b_posts = from(posts, B).length;
}
process.stdout.write(JSON.stringify(out));
