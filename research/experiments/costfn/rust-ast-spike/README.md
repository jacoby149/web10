# Local Rust AST spike — 8 December 2026

This compares one real research API step: `engagement_api.uniform_sql`
parses already-compiled ClickHouse SQL, walks the AST, replaces references
to `documents` with `engagement_documents`, and renders the query again.
The input is the captured main feed query compiled by the existing Python
compiler with synthetic reader/group inputs. Nothing here authorizes a
query, runs ClickHouse, or provides a production API integration.

The harness requires the complete Python and Rust output ASTs to match when
reparsed in SQLGlot (ignoring formatting parentheses), before timing begins.
The fixture was 10,072 bytes with four replaced table references. That is a
structural check for this fixture, not a dialect or native response guarantee.

| Same fixture and rewrite | Median batch mean | Range of batch means |
| --- | ---: | ---: |
| Python / SQLGlot | 17.400 ms | 17.246–20.191 ms |
| Rust / sqlparser, release build | 0.803 ms | 0.793–0.940 ms |

**21.7× for this stage.** Apple M3, macOS 26.3.1, Python 3.12.6,
SQLGlot 30.18.0, Rust 1.87.0, sqlparser 0.55.0. Seven alternating batches
of 150 calls per implementation, ten warm-ups per batch. Timing excludes
process startup, Rust/Python calling overhead, fixture preparation, auth,
cache traffic, and native execution.

## Uncached main tally rewrite

The `tally` mode uses the same captured input with two synthetic post/profile
pairs and three fixed synthetic tally scope keys. It ports the full
`engagement_tally_queries.main` output transformation for that fixture: bound
the post and profile CTEs by full keys, preserve attachment winner ordering,
replace three supported count subqueries, and add the exact page predicate.
The Rust implementation builds the AST and output anew on every call. It
avoids the Python implementation's intermediate rewrites of aggregates it
immediately replaces, so this is a comparison of implementations, not a
language-only speed ratio. No cache is consulted by either timed function.
Complete normalized AST parity passes; an additional aggregate filter is
refused with no SQL emitted.

| Same captured tally query | Median batch mean | Range of batch means |
| --- | ---: | ---: |
| Python / SQLGlot, uncached | 107.527 ms | 106.871–114.795 ms |
| Rust / sqlparser, uncached | 1.484 ms | 1.464–1.583 ms |

**72.5× for the fixture's uncached tally stage.** Seven alternating batches
of 40 calls per implementation, ten warm-ups per batch, same machine and
toolchain. This does not compare an actual cache hit, prove native response
parity, or estimate an API throughput improvement. The port is fixture-scoped
and not wired to a query entry point.

## Direct call from Python

The optional PyO3 module calls the same Rust rewrite in-process with the GIL
released during the Rust work. Unlike the CLI timings, these timings include
conversion and the Python-to-Rust call. Both arms still bypass every cache.
Five synthetic cases matched the Python output AST: single post, no profile,
21-post page, overlapping document IDs across authors and groups, and encoded
punctuation/Unicode. Empty pages and malformed scope keys were refused by the
binding. These are compiler-stage tests, not HTTP or ClickHouse result parity.

| Fixture | Python | Rust via Python | Speedup |
| --- | ---: | ---: | ---: |
| Single post | 102.73 ms | 1.69 ms | 60.7× |
| Full 21-post page | 135.39 ms | 2.88 ms | 47.1× |

Median batch mean, five alternating batches of 20 calls per arm, three
warm-ups per batch, same Apple M3 and toolchain.

From the repository root, with the research Python dependencies installed:

```sh
p=research/experiments/costfn/rust-ast-spike
export CARGO_TARGET_DIR="$PWD/.context/rust-ast-target"
cargo build --locked --release --manifest-path "$p/Cargo.toml"
python3 "$p/bench.py" "$CARGO_TARGET_DIR/release/dau-rust-ast-spike"
python3 "$p/bench.py" "$CARGO_TARGET_DIR/release/dau-rust-ast-spike" --stage tally --rounds 40 --batches 7
```

To repeat the direct Python call test on macOS:

```sh
PYO3_PYTHON=$(command -v python3) cargo rustc --locked --release --features python \
  --lib --manifest-path "$p/Cargo.toml" -- -C link-args=-Wl,-undefined,dynamic_lookup
python3 "$p/test_python_boundary.py" "$CARGO_TARGET_DIR/release/libdau_rust_tally.dylib"
```
