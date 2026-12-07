# DAU initial candidate seeks: fewer waits, same plan inputs

One warmed 8×16 feed in the shared-form run had 73 API → ClickHouse calls;
the main request accounted for 47, including 22 candidate statements. These
are research-adapter calls, not a production query-engine measurement.
Those 22 statements accounted for 276.1 ms summed client-side query wall
time (13.03 ms median) in that trace, including the old observer guard.
That is not a claim that batching saves 276 ms or that the trace represents
the peak window.

The opt-in `form-cache --batch-candidates` successor sends a bounded `UNION
ALL` of the existing authorized, individually limited candidate seeks on
the initial independent per-group fetch. It groups the returned pointers by
their actual group, then uses the same full-key merge, route reconciliation,
canonical window, body/prepare reads and cursor refills. Recipient-cache
reads stay on the original path. Bound one statement to 32 branches and
192 KiB. No top-N across mixed groups, candidate cache of returned rows,
stale-grant path, new indexes, app change or production switch is introduced.
Twenty-two independent per-group seeks that fit those bounds become one
statement, not a claim of 21 fewer calls for every feed or workload.

Before load, on a separately admitted restored lease, record the same warmed
reader's complete page through the serial shared-cache research control and
the batched one. All 150 exact oracles must pass in the treatment. Reconcile
each query's exact native finish, rows, bytes, native duration and statement
peak memory, and keep the API's driver-call wall duration separate from
observer overhead and complete HTTP duration. A driver call includes transport
and decoding; it is not a pure database wait sample. The comparison retains
per-statement rows, separate main-handler phases and the native totals for
candidate statements. Fewer candidate calls and no candidate scan growth
are required before calibration. A real native peak-memory excess still
refuses under the unchanged engine limit; the reported peak is per statement,
not concurrent memory. The unchanged 8×16 gates come after comparison and
parity. At load, handler/queue observations are not a per-request slot timer.

The ordinary query-engine path is a useful **separate** control; match the
document-stream dedupe, ordering and response first rather than comparing
different pages. The implemented pair isolates candidate transport, not
the gap between ordinary and research execution. The [banked native run](evidence/dau-candidate-batch-20261130/RESULTS.md)
reduced calls with exact parity and no candidate scan growth, but peak
calibration failed drain. No sustained result or further lease is implied.
