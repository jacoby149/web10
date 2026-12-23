# Debian rack cutover plan

**Checkpoint: 23 December 2026.** Ubuntu VM **100** still serves production and dev. Debian VM **102** has verified private copies of both and a LAN production listener held in maintenance. **No traffic, DNS, or GitHub deployment target has moved. Nothing was erased.** The operator permits deferring the hosted `dev` proof; the production switch still needs the router handoff and final write sync.

The goal is to move only web10 onto a clean guest and keep unrelated business data off the new serving machine. Keep Ubuntu intact during and after this cutover. This plan does not authorize a wipe.

## Done and verified

| Item | Evidence | What it does not prove |
|---|---|---|
| Fresh Debian guest | VM 102 runs Debian 13 on a new 1 TiB thin-provisioned disk. Docker and Compose are installed. The CPU mode was corrected after the default virtual CPU failed container instruction checks. No Ubuntu disk, OS, home directory, or unrelated service was imported. | A live edge, a stable LAN reservation, or a recovery drill. |
| Production database | A native ClickHouse backup restored 27 tables. The current node configuration matched exactly. Both copies reported **602 active users, 186 active posts, and 972 active documents** at comparison time. | Ongoing replication or final write parity. |
| Production media and state | **8,687 media objects** (34,108,606,623 bytes) and **5 upload-state objects** (80 bytes) matched by key and size. The three large synthetic research files transferred with bounded, checkpointed reads and matched the original SHA-256 manifest on Debian. The retired smoke bucket was excluded. | Current live deltas, full-object hashing of all media, or policy parity. |
| Dev data | Separate dev volumes restored **1,075 active users, 8 active posts, and 84 media objects** before the isolated smoke account was created. | A current dev snapshot at handoff or an actual hosted deploy. |
| Branch parity | Debian rebuilt production from `main` **`4f835f28` / `6.39.3`** and dev from `dev` **`0ee68a8d` / `6.40.0`**, matching Ubuntu's deployed status manifests at the checkpoint. The shared Ubuntu checkout was not proof of the production revision. | That a later GitHub push lands on Debian. |
| Private HTTPS | All seven production and all seven dev hostnames returned HTTP 200 through Debian's loopback TLS previews. A signed video range returned **206** with 64 KiB. The dev API ran its normal startup and passed isolated signup, login, stats, profile, document reads, groups, apps, contracts, and media listing. | Browser playback, connected federation or RTC, public ingress, certificate renewal, or production worker behavior. Production preview workers are still off. |
| Deployment source fixes | Local commit `3aa372a6d` preserves MinIO credentials, supports separate SSH targets, selects the exact branch-tip event commit, and checks the commit served by the selected hostname. `actionlint` and 10 isolated deploy/smoke tests passed; both live Ubuntu stacks passed the read-only configuration and credential comparison. | A merged change, GitHub enrollment, or a hosted deploy to Debian. |

Counts and branch revisions above are receipts, not values to hard-code in the cutover. See [the ops log](OPS-LOG.md) for the receipts and [the rack lane](../knowledge-base/strategy/parallel-execution.md#lane-rack-deployment) for the work queue.

## Still to do, in order

### 1. Prove hosted dev on Debian (may follow the production switch)

- [ ] Review and land the deployment fix through `dev`. Decide how to sequence the merge and dedicated dev enrollment: merging with no dedicated settings still targets Ubuntu. Do not leave partial GitHub secrets in service or retarget the shared legacy secret to test dev.
- [ ] Provision the dedicated `/opt/web10-dev` checkout, deployment identity and approved SSH path, verified SSH fingerprint, private env and `proxy` network. Follow [GitHub Actions target handoff](README.md#github-actions-target-handoff). Keep credentials out of chat, git, and command output; do not reuse the old OS accounts or SSH keys.
- [ ] Set a stable Debian LAN address and prepare persistent dev ingress and certificate renewal. Keep `*.dev.web10.app` LAN/VPN-only. Reconcile the dev-only data delta before handing over dev writes; do not treat the synthetic smoke account in the rehearsal as source data.
- [ ] Enroll **only** the dev target. Verify a real GitHub `dev` push runs on Debian, its smoke tests hit Debian's dev node, and `/status.json` reports the exact event SHA and version. Capture the run URL, revision, and serving origin. Ubuntu production must remain unchanged throughout.

**Gate:** a green run on Ubuntu, a manual build, or a green response with the wrong commit does not count.

### 2. Make production ingress and runtime ready

- [ ] Agree on the router handoff: verified management access or an operator who can switch the existing web ingress rules on cue. Record the current targets and rollback; use Debian's stable address. Do not redirect traffic to the loopback preview. Keep Proxmox, SSH administration, and storage/admin consoles off public web ingress.
- [ ] Provision durable production listeners for the storefront/apex and `www`, API, auth, Social, RTC, and MinIO. Verify the production TLS chain, HTTP redirect, renewal, signed-media headers and range handling, and WebSocket behavior against Debian without changing public routing. Reconcile required MinIO bucket policy by exact resource scope; do not turn on broad anonymous reads. Check any necessary CDN/Worker routing separately. Do not import the entire NPM database or unrelated proxy configuration.
- [ ] Rehearse normal production API/worker startup on an isolated copy with controlled outbound access. Verify browser login and playback, existing content reads, and federation with a controlled peer without advertising two live nodes with one identity. Check required integration paths such as backups, monitoring, deploy status, and enabled contact/billing/analytics services without triggering duplicate live work.
- [ ] Prepare the dedicated `/opt/web10-prod` checkout and pinned deployment settings separately from dev. Verify service health and enough storage for the final restore, media growth, and backups. Freeze or coordinate deployments for the cutover window.

**Gate:** private HTTP 200 and a signed range test are evidence, not production readiness by themselves.

### 3. Final sync and single-writer switch

- [ ] Establish a reversible maintenance/write barrier on Ubuntu for the production node, including API writes, scheduled jobs, and direct/presigned object writes. Keep rollback available and leave unrelated LAN services alone. Record the barrier time and check for in-flight writes.
- [ ] Take a fresh ClickHouse snapshot after the barrier, verify and restore it to the designated Debian live data set, then reconcile MinIO media, upload state, and required metadata and policy. Compare current node identity/configuration, canonical user/post/document counts, and exact object inventory at that boundary. If Ubuntu changed since rehearsal, reconcile the delta rather than requiring the historical counts above. Do not silently resurrect objects removed upstream or delete data to force parity.
- [ ] Bring up the approved Debian production runtime. Verify the real listeners directly and confirm Ubuntu stays fenced before Debian accepts writes. Switch the router/origin rule and any necessary web ingress settings. Check `web10.app` externally, all production hostnames, the expected commit, login/read, playback/range, and one controlled write on Debian. Confirm requests are landing on Debian, not an old origin or cache.
- [ ] Watch errors, queue progress, and media and auth behavior. Retain Ubuntu intact and off public web ingress; keep the old production writer fenced. Keep dev and production deployment receipts distinct.

**Rollback:** before Debian accepts writes, the recorded route and Ubuntu write path can be restored. After Debian accepts writes, do not simply flip the route back: preserve Debian writes and reconcile them before restoring Ubuntu as writer. If a gate fails, stop the switch rather than running both writers.

### 4. Retain Ubuntu; handle any retirement separately

- [ ] Keep VM 100 and its data intact for the agreed verification window. Decide whether to leave it powered off or LAN-only based on the unrelated services it still supports. Do not leave it reachable from public web ingress.
- [ ] Account for the old guest disk by live inventory and serial, any insurance clone, snapshots, and backups. Confirm any retention or incident-handling obligations with the authorized data owner. Keep unrelated business records out of web10 exports and this repository.
- [ ] **Later, only with explicit approval:** retire or sanitize the authorized devices and copies under the agreed procedure. Deleting a Proxmox VM definition is not proof that a disk or backup was sanitized.
