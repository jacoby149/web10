# Move the prepared research store off the boot disk

Docker packages the services, not their persistent volumes. This workflow
cold-copies the sealed ClickHouse and MinIO volume directories, the verified
input and the prepared request/oracle state, then bundles the pinned source
revision. It does not clone the OS or export machine SSH keys, Docker registry
logins, or controller credentials. The resulting package is private (the
fixtures and prepared state include synthetic accounts and raw evidence).

## Source: boot and export

Use an explicitly admitted $25 c-32 transfer lease with the existing 24-hour
failsafe. The tool never creates, attaches, formats or deletes a volume. Have
an adequately sized private ext4 or XFS volume available in `nyc1` and enough
free space for the package. The hosts need Linux `rsync`, Docker and Python
3.11 or later. A first boot is a paid operation; rerun with the
same state file to bind an already-created source, not provision again.

```sh
tool=research/experiments/costfn/dau_portable_store.py
state=.context/dau-portable/source.json
mkdir -p .context/dau-portable
python3 "$tool" boot --state "$state"
```

Attach and mount the approved volume on the returned droplet, using the
exact block device identity from `lsblk`/`findmnt`. Keep the sealed Compose
project stopped; the exporter refuses running users of the owned volumes.
For example, with a volume named `web10-transfer`:

```sh
python3 "$tool" export --state "$state" --mount /mnt/web10-transfer \
  --device /dev/disk/by-id/scsi-0DO_Volume_web10-transfer
```

The export preserves numeric ownership, permissions, symlinks, hard links
and sparse files; `rsync` also preserves ACLs and extended attributes. It
compares file bytes and general metadata against the stopped source, checks
the oracle seal, flushes the volume, and then renames the `.incomplete` tree
to `web10-dau-prepared`. Record the manifest SHA-256 from the off-host
`portable-export.json` printed by the command. A failed copy stays labelled
`.incomplete`; never rename it as a substitute for verification. The
controller can recover a lost SSH acknowledgement only from the atomically
committed manifest on the same pinned host and exact snapshot identity.
That readback is not a substitute for checking the destination bytes.
The source boot snapshot is unchanged. After the receipt is banked, unmount and detach
the volume; only then close the owned transfer lease using
`arm_f_cloud.py stop --lease "$(jq -r .lease "$state")"` and the normal
cleanup verification. The transfer script never deletes the droplet itself.

## Destination: verify and make a writable copy

DigitalOcean block volumes and volume snapshots cannot move between regions.
Within one region, detach and reattach the volume. For the 64-vCPU region,
transfer **the sealed directory** privately to an attached destination
volume, preserving owner IDs, hard links, ACLs, xattrs and symlinks (e.g.
root-to-root `rsync -aHAXS --numeric-ids` over an operator-owned restricted
SSH path). That transfer is not automated or separately authorized here.

On a clean Linux Docker host, with the volume already mounted and enough
room for **both** the package and a separate writable copy:

```sh
python3 "$tool" verify /mnt/web10-transfer/web10-dau-prepared --sha256 "$DIGEST"
python3 "$tool" materialize /mnt/web10-transfer/web10-dau-prepared --sha256 "$DIGEST" \
  --mount /mnt/web10-transfer --device /dev/disk/by-id/scsi-0DO_Volume_web10-transfer \
  --work /mnt/web10-transfer/dau-working
```

This creates `dau-working/run/portable.overlay.json`, which retains the
pinned image and maps the two Docker volumes onto the writable directories.
It refuses an existing Docker project and the boot filesystem. Restore the
source checkout from `sealed-source.bundle` or the pinned repository
revision. Use the research Compose stack and the generated restore record;
never start a service directly on the sealed export. Moving state is not
restoring authority: the working copy is explicitly
`NATIVE_REVALIDATION_REQUIRED`. A fresh destination admission and production-
independent native counts, census, and oracle spots must match before any
workload. The old same-snapshot runner does not automatically admit a new
64-vCPU guest or a portable-volume restore. A stale delivery-dedupe window
also needs a separately validated setup before timed traffic. Network block
storage has different performance from the originally measured local disk;
record the destination storage and don't attribute that difference to cores.

The [Atlanta replay](evidence/dau-portable-64-20261130/RESULTS.md) verified the
cross-region transfer and native boot with no rebuild. The sealed package is
on the retained, detached Atlanta volume; the peak drain did not pass.
