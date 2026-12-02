# Atlanta API request logging A/B

At the API -> ClickHouse boundary, the sole treatment is the execution thread
for ordinary HTTP metadata inserts. Arm A recreates the original `create_task`
plus synchronous insert on the reader loop. Arm B uses the implemented
dedicated writer, one per reader. Both call the same insert with the same row
and leave research stdout, delivery accounting and publication audit unchanged.

## 2 December operator amendment: B only

Use the stopped [deferred stdout arm](evidence/dau-deferred-stdout-20261201/RESULTS.md)
as the banked A comparison: 490/900 in-window and 388 unfinished at the common
three-second cutoff. Authorize one fresh Atlanta B guest and one temporary
80 GiB working volume. Mount the retained source read-only, restore the exact
sealed package, prove a fresh delivery refresh, and layer just the API logger
files onto the verified existing API image. Preserve the existing direct route,
8×16 shape and research stdout treatment. Check exact timed metadata inserts in
native ClickHouse before calling B comparable. `dau_logging_ab.py`'s same-host
comparison stays strict; cross-guest differences are diagnostic, not a
single-variable causal or capacity claim. Do not repeat A or raise load in B.

**Compact follow-up:** after B clears the burst, run the identical offered
schedule and 8×16 direct route on the Atlanta 16-vCPU / 32-GB SKU. Reserve at
least 4 GiB of guest memory outside the 4 GiB API, 22 GiB engine container and
512 MiB MinIO caps; ClickHouse's server limit is 16 GiB. Keep the 256-query
ceiling, exact output/native log gates, and no sustained or higher-rate work.
Same sealed data and image treatment, different host and memory envelope;
attribute the result to the tested configuration, not to CPU count alone.

**32-vCPU cache pair:** one fresh Atlanta guest with the boot-time `mem=32G`
ceiling and the compact service caps above. The capped guest must report at
least 3.75 GiB unassigned and at most 32 GiB usable RAM. Keep the new logger,
candidate batching, exact oracle, direct route and offered workload in both
arms. After banking cache-on, start fresh API processes and disable the DAU
shared SQL cache and local query/render memoization for cache-off; retain
Linux page cache, driver behavior and observation-only sampling/parse reuse.
Use the same disposable DB with still-fresh verified delivery state and no
writer. This fixed-order pair does not measure cold storage, unfamiliar
readers, policy churn or sustained capacity.

## Native launch prerequisites

The following full paired protocol remains available as a later confirmation;
the amendment above controls the current B-only launch.

- On one 64-vCPU Atlanta guest, use one API image (including this source) and
  choose the logging arm only in the research launcher. Do not compare the
  sealed API image to an unrelated rebuilt image, or use different hosts.
- The retained sealed export is read-only. The previous reader-delivery refresh
  is outside admission. Use a fresh temporary Atlanta working volume and
  materialize identical untimed starts from the sealed export. One copy fits at
  a time: verify and archive the first arm, then replace only its owned working
  directory with a fresh copy on the same temporary filesystem for arm B.
- Bind provider identity, pinned images/runtime, manifest and both clean native
  starts, exact 150-reader oracles, and fresh delivery proofs. Keep the direct
  bridge route, 8×16 readers, client settings, caps, query and warm-up schedule.
- This receipt contract is not a launch script. Before provisioning, implement
  and dry-run both arm selectors, the copy/re-census and cleanup procedure, and
  the per-arm native log join; saving supplied JSON gate flags is not proof of
  any of those gates. Do not open the paid clock during harness development.

## Fixed comparison

Offer the same 348 average feeds in 120 seconds and 900 peak feeds in 60
seconds. End each arm after calibration and native reconciliation, even if the
drain passes. Compare in-window finishes and outstanding feeds at 0, 3, 10,
20 and 30 seconds after the offer ends. Keep existing run-specific drain
results separately; a different idle-derived deadline cannot decide the A/B.

For each reader worker record event-loop lag, accept latency, scheduler time
where available, CPU per core, memory limits/reclaim, socket queues and disk
I/O. At the API -> ClickHouse boundary, require exactly one successful metadata
insert per timed HTTP request with research-only correlation, exactly **4,992**
in each arm, and reconcile against zero queue drops, insert failures and pending
logs after drain. Retain exact outputs and zero new delivery writes. Preserve
the source and failed arms instead of repeating them into a pass. Reduce the
bound, post-verified arm receipts with `dau_logging_ab.py`.

If arm B clears the fixed burst and retains exact custody, bank that result
before raising the rate. A higher-rate ceiling search is a separate measurement;
check the first growing queue and its occupied resource, not just top-line host
utilization. No experiment result deploys the fix to production.
