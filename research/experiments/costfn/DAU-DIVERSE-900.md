# DAU distinct-reader burst: 900 readers, one load each

**Executed attempt:** [setup stopped before load](evidence/dau-diverse-900-20261203/RESULTS.md).
**Peak-only replay:** [setup complete; API boot refused](evidence/dau-diverse-900-peak-20261203/RESULTS.md).
**Fanout-preflight replay:** [900 offered; drain and receipt gates failed](evidence/dau-diverse-900-fanout-20261204/RESULTS.md).
**16-reader-process replay:** [API container memory stop before the burst](evidence/dau-diverse-900-scale-20261206/RESULTS.md).

**Rust tally diagnostic:** compare the uncached internal Rust implementation
to the same-guest Python tally renderer, with both inside the unchanged
Valkey/cache configuration. Only the research main tally rewrite changes;
the web10 query validator, live scope gate, follow-ups and ClickHouse stay
unchanged. A discarded cell requires Python/Rust output AST parity and
exact real HTTP responses on all 900 readers. Reset Valkey and boot a fresh
cell before the same peak. Report actual native calls and their thread CPU
separately from aggregate worker CPU, exact receipts, and the drain verdict.
No production extension, sustained phase, or smaller API cap.

**Rust generic-only follow-up:** preserve the 898-offer Rust result as a
diagnostic, not a matched 900-reader verdict. Keep only generic reusable
forms in Valkey; bypass reader-keyed resolution gets and writes. Retain
the same Rust binary, Valkey server, workload, memory limits and 900 exact
HTTP preflight responses. The prior Python/Rust shadow proof is retained,
not replayed. During the burst, the load-generator process gets nice −5,
decodes JSON and reads host probes off its event loop, and flushes timed
client metadata after the window. Report scheduling lag and preserve
partial receipts separately; never admit a missed offer or extend the
60-second clock. This is a combined harness/cache follow-up, not an
isolated effect size for either change.

**Valkey diagnostic:** one same-guest peak-only successor to the archived
16×8 SQLite profiling arm. Keep the sealed store, reader set, offer schedule,
exact response and native gates, and the 8/18–14 GiB API/engine split. A private
Unix-socket Valkey sidecar receives a 96 MiB cgroup cap and a 64 MiB
`volatile-lru` `maxmemory` setting; the measured host reserve must remain at
least 3.75 GiB. Retain the versioned exact keys and 128 KiB raw-value bound.
Valkey accounts overhead and approximates LRU in one pool with one-hour
entry TTLs; this deliberately differs from SQLite's two-tier exact payload
budget, so this is a cache-backend-and-policy comparison, not an isolated
lock-wait measurement. Verify all 900 responses in a discarded Valkey cell
and flush the private cache before any timed offers. No production change or
simultaneous 4 GiB API treatment.

**8 GiB API treatment:** repeat exactly the 16×8 peak-only experiment on a
fresh capped guest. Allocate 8 GiB API, 18 GiB ClickHouse container with a
14 GiB internal server limit, and 512 MiB MinIO; require at least 3.75 GiB
unassigned. Verify each cap, preserve native refusals and preflight cgroup
memory events, and require full 900-reader preflight and the same timed
response, drain and receipt gates. No change to CPU, total handler slots, or
offer schedule. This compares memory allocations, not production capacity.

**6 December reader-process replay:** one fresh capped Atlanta guest with
16×8 reader handlers, rather than 8×16, still exactly 128 total slots and
the same host, engine and API memory caps. Halve per-worker retained
ClickHouse connections to hold the aggregate at 256. Keep bounded per-shard
trace collection and require all sixteen shards to reconcile. Keep the API
alive for the independent native log drain even when research traces fail.
No changes to production middleware. Compare to the banked eight-reader
burst as a cross-guest diagnostic, with the same 900 first-use readers and
rates, not a randomized same-host comparison. No repeat if the burst fails.

**4 December fanout-preflight replay:** on a fresh owned copy, classify the
complete 900-reader group domain using bounded native current-membership
queries before extending tallies. Every selected reader must be present in
its groups, the retained counts must agree, and the canonical generation
must stay fixed. Apply the resulting counts only to the disposable workers'
copies of the fanout build. Keep the sealed template, pointer rows, serving
algorithm, delivery refresh, real HTTP parity, and peak-only schedule intact.

**3 December replay amendment:** one fresh identical capped guest with a
120 GiB disposable volume and the existing 12-hour hard stop. Reuse only
the off-host verified 900 reference packets on a revalidated sealed restore;
rebuild the incomplete tallies. Stage entry reserves are 150 minutes for
scope preparation, 30 each for delivery refresh and parity, 10 for the
candidate control, and 15 for timed work. The replay is peak-only: no
average or idle feed traffic in the timed cell, 900 feeds at 15/s for 60 s,
fixed +3 s drain scored by completion timestamps, and 3,600 exact metadata
inserts. Other parity, delivery, cleanup, and custody gates remain unchanged.

The [32-vCPU cache pair](evidence/dau-cache-32-20261202/RESULTS.md) passed the
fixed burst with the application caches on, but its workload cycled the same
150 sealed readers six times each. That measures repeat visits from a hot
audience, not new readers arriving. This admission measures the other extreme
at the same offered rate.

## Treatment

On one fresh Atlanta guest with the same 32-vCPU SKU, the boot-time `mem=32G`
kernel ceiling and the compact 4/22–16 GiB API/engine caps as the cache-pair
run, offer the same schedule:

- average calibration: 348 feeds in 120 s at 2.9/s,
- peak burst: 900 feeds in 60 s at 15/s,

but the schedule's reader index is `i % 900` over **900 distinct readers,
one feed load per reader, no repeats**. Each feed load still makes its four
HTTP calls under that same reader's identity. The new API log writer, direct
route, candidate batching, deferred stdout, read spool, slot ledger and 8×16
reader shape are unchanged from the cache-pair admission.

The 900 readers are the first 900 rows of the frozen 20,000-reader census in
key order: the sealed 150 is a strict prefix, so readers 0–149 keep their
sealed oracles' identities and pages. The parity and refresh cells are
discarded before calibration, and no bulk warm-up or profile offer runs in
the timed cell. However, the implemented average calibration and burst share
that cell and the first 348 readers, so even a complete burst would not prove
900 first-use cache accesses. A first-use successor must isolate those readers
or their personalized cache state while retaining generic form reuse. The
Linux page cache stays warm. This is
a fixed single arm, not an order-randomized comparison; the cache-on 150
result is the banked reference, and cross-guest differences are diagnostic.

## Shell preparation (untimed, on the disposable working copy)

The sealed store's 150-reader shell stays byte-identical and is re-verified
against the seal first. The 900 shell is then derived on the working copy,
each step receipted:

1. the frozen census is re-executed natively and must match the sealed
   census rows; the 900 selection is frozen from the live rows;
2. all 900 reader oracles are built in the isolated API-container reference
   process against the settled billboard ledger (per-reader checkpointed),
   in a new oracle directory that leaves the sealed 150 directory untouched;
3. the indexed scope proof extends the banked tally ledger: readers 0–149
   reuse their certified scope keys, readers 150–899 get new page scopes,
   every new scope verified against the bounded independent canonical tally;
4. the writer pool is re-derived against the 900 exclusion set with native
   receipts, and the 900 cell bundle is validated by the cell policy;
5. a shell manifest binds all of the above (selection, oracle index, proof,
   bundle, writer pool, census receipt, 150 seal digest, source revision and
   host) and is what the timed admission requires.

No oracle, scope or shell file may be re-derived after the manifest is
banked; the manifest digest is carried in every later admission.

## Delivery refresh and gates

The restore stage refreshes the delivery dedupe domain for all 900 readers
through the serving path before any timed window: the sealed 150 readers'
aged deliveries are restamped and the 750 new readers' first deliveries are
recorded, exactly on their frozen page domains, receipted with native
finishes. The refresh domain must equal the 900 oracle pages exactly. All
later stages (parity, candidate control, timed calibration) must add zero
new reader-delivery writes.

Gates, in order:

- exact ordered oracle for all 900 readers in a fresh cell (cache on,
  shared compiled form actually used);
- the timed cell starts with an initialized but segment-free derived cache;
- candidate batching still reduces native calls at the matched scan bound,
  against this host's banked serial control;
- CAL and CAL-BURST finish with `drained` and zero failed feeds;
- all 1,248 responses and 4,992 request IDs reconcile through the read
  spool with exact ordered parity against the 900 oracles and their
  delivery-settled view bookends;
- exactly 4,992 timed API metadata inserts reconcile in ClickHouse with zero
  drops, failures and pending writer rows;
- the slot ledger and ingress bank complete with no native-missing receipts;
- append-only delivery history holds across the timed windows.

## Host and budget

One `g5-32vcpu-64gb-80gb` Atlanta guest (`$1.16559/h`), booted with `mem=32G`,
Linux reporting no more than 32 GiB usable and at least 3.75 GiB unassigned
after the compact caps. One 80 GiB temporary working volume beside the
retained 400 GiB sealed source, which stays mounted read-only and detached
afterward. The shell preparation multiplies the reader-facing setup work six
fold, so this task admits a 12-hour budget window (`budget_deadline` 12 h
after lease creation) inside the 24-hour hard stop; every other portable
replay keeps its 6-hour pin. Fresh compute cap **$25**, separate from all
banked attempts; no host upsizing after the run begins, no second paid
attempt under this admission, no sustained window, no higher offered rate.
The predecessor chain is the closed cache-pair guest `625731343`.

## Boundaries

This result is a distinct-reader burst at the modeled peak rate on one host
class. It is not a sustained-load result, not a cold-storage result (page
cache and indexed tallies are warm from preparation), not proof that 900
simultaneous new readers are the real peak mix, and not a production
capacity claim. A fail banks the stopped state with receipts; it does not
authorize a retry, a rate change or a cache-off pairing.
