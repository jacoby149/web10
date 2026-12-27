# Scale V2: shared paths, not a surface-by-surface rewrite

This is the short V2 map. The detailed V1 diagrams and contracts are preserved
under [`archive/v1/`](archive/v1/README.md).

```text
Any Social request
   ├─ request metadata insert ──> bounded off-loop writer
   │                               (already merged; verify target build)
   └─ query read ───────────────> live policy + readable-group resolver
                                   ├─ K groups, batched in byte-bounded chunks
                                   └─ same permission result; no authority cache
                                          ↓
                                   canonical documents + group attachments
                                          ↓
                                   surface-specific query / prepare / response
```

| Surface/path | Shared-win applicability | What remains outside the shared wins |
|---|---|---|
| Following feed / mixed feed | Request logging; readable batching when candidate-group K is high | Engagement aggregation and media/face prepare cost are separate read work |
| People / follower lists | Request logging; readable batching where many groups are composed | Per-person counts/profile reads are client fan-out; use existing aggregate seams if measured |
| Profile | Request logging; readable batching over its readable group set | Header count loops and duplicate face/prepare work are profile-specific |
| Group pages / directories | Request logging; readable batching for multi-group pages | Per-card face queries and per-turn media recount are group-surface work |
| Discover / Watch / Shorts / Music / search | Request logging; readable batching only when actual query candidate K warrants it | Some board paths use K=1; tally/offset/ranking issues are not fixed by auth batching |

“Cross-cutting” means these are shared code paths, **not** that every surface
gets an equal or measurable gain. The research receipts establish the specific
workloads they ran; the V2 baseline determines which remaining surface cleanup
is worth doing. V2 also has one separate, bounded overlap smoke for ordinary
write contention: a few simultaneous writes and their metadata-log drain, not a
rate ramp or load/capacity claim.
