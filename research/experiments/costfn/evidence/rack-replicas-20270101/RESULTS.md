# Replicated ClickHouse and web10's permissions — 1 January 2027

web10's own functions on three `Replicated*` ClickHouse 26.10.4.207 servers on VM 104.
`rack_replicas.sh IMAGE OUT` runs it. **Live nodes use one server and are not affected.**

| | Default | Majority | Every server |
|---|---|---|---|
| One server cut off: removed person still let in there | 30 of 30 | 0, all 30 checks refused | 30 of 30, all 30 removals reported as failed |
| Healthy servers: removed person still let in | 0 of 300 | 0 of 300 | 0 of 300 |
| Join on one server, removed through another: **removal lost for good** | **14 of 300** | 0 | 0 |
| Wrong totals after 300 random writes, of 76 | 76 | 1 | 0 |
| Eight writers at once: refused | 0 of 320 | **288 of 320** | 0 of 320 |
| Permission check, typical | 49 ms | 51 ms | 39 ms |
| Removal, typical | 71 ms | 158 ms | 173 ms |

**Waiting for every server is the one to use** (operator: non-read actions may take longer).
Settings: `async_insert=0, insert_quorum=<servers>, insert_quorum_parallel=1`, and a short
`insert_quorum_timeout`. Writes stop while a server is missing.

**Why a removal is lost:** `remove_group_member` copies the member's current row into a
tombstone. On a server that has not received the row it copies nothing and reports success.
Writing the tombstone without reading first would fix that at any setting.

**Limits:** small servers on one machine, so this says nothing about speed gained. It is not
ClickHouse Cloud, whose storage is shared and which needs its own run. An earlier run of this
test wrongly counted an index it had not declared; the one-server control caught it.

[Receipt](results.json). "Majority" and "every server" ran separately.
