# Debian rack cutover plan

**Checkpoint: 24 December 2026. Production and dev are live on Debian VM 102.** Production serves through the public router forwards; dev uses its own private listener and DNS-only records. After the shutdown proof and explicit clearance, Ubuntu VM **100** was removed and its original SSD and local insurance clone were sanitized. Hosted GitHub deployment to Debian still needs to be enrolled and verified.

The goal was to move only web10 onto a clean guest and keep unrelated business data off the new serving machine. The operator authorized retirement separately, after verifying both live environments independently of Ubuntu. This receipt does not authorize any further erase.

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
| Production cutover | Fresh ClickHouse restore matched source counts. Both MinIO inventories and the scoped policy matched under the barrier. Both web forwards now point to Debian. All seven public production hostnames returned HTTP 200, the status manifest reports `4f835f28` / `6.39.3`, and a public signed video range returned HTTP 206. | A hosted Debian deploy, certificate renewal, connected browser/federation checks, or a shutdown test for Ubuntu-hosted dev. |
| CDN origin recovery | Restored the existing read-only CDN identity missing from the object migration. Fresh public avatar and thumbnail requests returned 206, the HLS master and variant returned 200, and a signed segment returned 206. Unsigned CDN/private-origin reads remained 403. | Full browser playback, later-segment renewal, or all integration routes. |
| Ubuntu shutdown | The production storefront, API readiness, and fresh CDN avatar, thumbnail and HLS requests passed during the initial shutdown proof. | A hosted GitHub deploy or permission to retire the old disk. |
| Private dev cutover | A final restore matched 1,075 active users, 4 active posts, 24 documents and 84 media objects at the barrier. All seven dev A records and TLS routes moved to a separate LAN listener; signup, login and read smoke passed. Production rejected the dev hostname; both environments passed after Ubuntu was stopped again. | Hosted deployment or ongoing certificate renewal. |
| Ubuntu retirement | ATA block sanitize completed successfully on the original and its local insurance clone. Both SSDs had no visible signatures and passed zero-readback spot checks before removing VM 100 and its EFI volume. Debian web10 and TorahAnytime remained healthy. | Erasure of any copies outside the two identified SSDs or expansion of `local-lvm`. |
| Marketing static assets | The 403s on the homepage fractal, portrait, pledge, stats and header logo were owner-only file modes baked into the built image, not missing files. The patched marketing image (same `4f835f28` revision, assets byte-identical) was swapped in; smoke now checks each asset's status and content type. | A future normal build is what carries the Dockerfile normalization. |

Counts and branch revisions above are receipts, not values to hard-code in the cutover. See [the ops log](OPS-LOG.md) for the receipts and [the rack lane](../knowledge-base/strategy/parallel-execution.md#lane-rack-deployment) for the work queue.

## Still to do, in order

### 1. Prove hosted dev on Debian (may follow the production switch)

- [ ] Review and land the deployment fix through `dev`. Decide how to sequence the merge and dedicated dev enrollment: merging with no dedicated settings still targets Ubuntu. Do not leave partial GitHub secrets in service or retarget the shared legacy secret to test dev.
- [ ] Provision the dedicated `/opt/web10-dev` checkout, deployment identity and approved SSH path, verified SSH fingerprint, private env and `proxy` network. Follow [GitHub Actions target handoff](README.md#github-actions-target-handoff). Keep credentials out of chat, git, and command output; do not reuse the old OS accounts or SSH keys.
- [x] Set a separate stable LAN address and persistent dev ingress, reconcile the old dev data under a write fence, and switch the DNS-only dev records. Keep `*.dev.web10.app` LAN/VPN-only.
- [ ] Set up and verify automatic TLS renewal for the dev hostnames.
- [ ] Enroll **only** the dev target. Verify a real GitHub `dev` push runs on Debian, its smoke tests hit Debian's dev node, and `/status.json` reports the exact event SHA and version. Capture the run URL, revision, and serving origin. Ubuntu production must remain unchanged throughout.

**Gate:** a green run on Ubuntu, a manual build, or a green response with the wrong commit does not count.

### 2. Make production ingress and runtime ready

- [x] Reserve Debian's LAN address and verify the two existing router web forwards before changing them. Keep Proxmox and storage/admin consoles off public web ingress.
- [x] Start production listeners with the serving certificate, normal API startup, and the exact scoped media policy. Verify public hostnames and a signed media range after the switch.
- [ ] Finish certificate renewal, connected browser login/playback, WebSocket/RTC and federation checks. Verify backup/restore, monitoring, CDN/Worker routing where enabled, and third-party integrations as applicable.
- [ ] Prepare the dedicated `/opt/web10-prod` checkout and pinned deployment settings separately from dev. Run a hosted deploy against Debian and verify the exact served commit. Production deploy automation has not been handed off.

**Gate:** private HTTP 200 and a signed range test are evidence, not production readiness by themselves.

### 3. Final sync and single-writer switch

- [x] Fence Ubuntu production API writes and detach production MinIO from the old edge without stopping unrelated LAN services.
- [x] Verify and restore the final ClickHouse snapshot on Debian; compare user, post and document counts. Reconcile the MinIO object inventory and scoped policy under the barrier. No source media delta was needed.
- [x] Confirm Debian readiness on the final data volume, switch both public web forwards, then let Debian accept traffic. Verify the public hostnames, exact commit, and a signed media range while the old production writer is fenced.
- [ ] Watch errors, queue progress, and media and auth behavior. Complete post-switch application acceptance, including a controlled write if approved. Keep the old production writer fenced and keep dev and production deployment receipts distinct.

**Recovery now:** Ubuntu was retired after the cutover proof. Do not point ingress back at its old address; recovery must use the current Debian data and a verified backup/restore path.

### 4. Ubuntu retirement (complete for the identified local copies)

This cutover is step 4 of the nine-step [hardening program](HARDENING-2026-12.md) (the 23.12.2026 rack review). Host, edge and CI follow-ups remain separate.

- [x] Power off VM 100 and verify both serving environments independently of Ubuntu.
- [x] Confirm the operator's data-owner clearance and the two-device scope. Match both devices by live identity; no local VM backup or snapshot was listed.
- [x] Sanitize the original and insurance clone, verify both, and then remove VM 100. Off-host copies are outside this receipt. Adding the blank SSDs to Proxmox storage requires a separate storage decision.
