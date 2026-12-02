# Reader main-thread profile and API metadata log control

`dau_reader_stack_profile.py` reduces all eight successful folded `py-spy`
captures from each SHA-256-verified stopped private archive. The classifier
requires the Uvicorn process launcher and asyncio runner frames; AnyIO worker
and spool frames are excluded from the main-thread denominator. The capture
was wall-clock sampling, not scheduler or on-CPU accounting.

| Main-thread samples | [Direct control](../dau-direct-ingress-20261201/RESULTS.md) | [Deferred research stdout](../dau-deferred-stdout-20261201/RESULTS.md) |
|---|---:|---:|
| Recognized Uvicorn main-thread stacks | 3,867 | 3,881 |
| In the API metadata `_insert_log` task | 3,605 (93.2%) | 3,621 (93.3%) |
| `_insert_log` with a Python socket read at the leaf | 3,489 | 3,476 |

[`api/app/middleware.py`](../../../../../api/app/middleware.py#L13) schedules
an asynchronous task whose body calls the synchronous ClickHouse driver to
insert one metadata row into `logs`. Scheduling the coroutine does not make
that call asynchronous. The research stdout flush previously removed is a
different sink. The profile strongly localizes observed loop blocking, but
the stack counts are not per-request timings or proof of a native speedup.

Across five resource snapshots spanning 58.34 seconds of the deferred stdout
burst, host CPU was 20.2% busy with 0.29% I/O wait, and minimum available
memory was 118.8 GiB. Peak sampled API and ClickHouse cgroup memory were
1.97/4 GiB and 9.94/28 GiB. Neither recorded new major faults or reclaim in
that span. The attached device was busy 12.2% of the interval at about 21.36
MB/s writes with negligible physical reads. These are sampled load counters,
not a measurement of available disk bandwidth or of individual thread limits.

## Local experiment

`python3 research/experiments/costfn/dau_metadata_probe.py` loads the real
API request middleware, exercises it over a real loopback socket, and
substitutes a controlled 20 ms blocking insert for ClickHouse. It compares
the original logger against a bounded dedicated writer thread executing the
same insert. A separate driver thread sends 48 requests per arm.

| Measurement | Original | Dedicated writer |
|---|---:|---:|
| Observed maximum loop timer lag | 913 ms | 1.09 ms |
| Local HTTP p95 | 1,126 ms | 37 ms |
| Successful responses and exact log rows | 48 / 48 | 48 / 48 |

The metadata content matched apart from generated timestamps and measured
latency. The experiment verifies thread placement and the blocking mechanism
under a synthetic sink, not native capacity. The only saved Atlanta refresh
used here is past its 22-hour admission window. No additional paid run or
production change took place.

The production-path source follow-up uses a bounded per-process writer for the
same API metadata only, not the delivery ledger. The updated loopback probe
recreates the old task on the control arm and uses the actual production writer
on the treatment arm. One local run again reconciled 48 responses and inserts
per arm: maximum loop lag **836 ms vs. 0.78 ms**, HTTP p95 **1,127 ms vs. 43
ms**. The mocked sink is unchanged; these are not native gains. The test suite
also keeps responses moving with a held insert and a full queue, checks loss
diagnostics, and exercises bounded shutdown and restart.
The API regression suite had 2,307 passes (plus eight subtests), one skip,
and one unrelated OAuth refresh fixture with a December 1 expiry. The same
assertion (`400` instead of `200`) failed on untouched `origin/dev` on December
2. With only that fixture deselected, the full rerun passed.

For a native comparison, revalidate a fresh disposable store without touching
the sealed export. Keep the direct route, 8×16 readers and ClickHouse settings;
compare the original logger with bounded off-loop writes. Reconcile exact
metadata insert terminals and responses; compare accepts, event-loop delay,
and backlogs at a common cutoff. Keep drops and writer errors a failed gate.
