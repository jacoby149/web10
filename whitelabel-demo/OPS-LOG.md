# White-label demo ops log

Append dated execution entries here. Record revision, exact owned scope,
action, sanitized result, rollback receipt location and remaining gates.
Never include secrets, private addresses, signed URLs or credential screenshots.
Failed/inconclusive checks stay in the record. Host-specific authoritative
ops logs must also be updated when required.

## 23.12.2026 — enabled demo VM network isolation

- Enabled the firewall on VM 103 and its NIC, with the same ordered outbound
  policy as VM 102 and MAC filtering. Source-IP pinning awaits the stable lease.
- Guest and API container checks deny fresh router and Proxmox management
  connections while preserving DNS and public HTTPS. Local application health
  checks still pass; no public demo endpoint is open. See the
  [rack receipt](../knowledge-base/security/scans/2026-12/rack-network-isolation.md)
  for the test scope and remaining limits.

## 23.12.2026 — matched the web10 guest's resources

- Resized VM 103 to 8 vCPUs, 16 GiB RAM and a 1 TiB thin disk. Expanded
  its Debian root filesystem online, then gracefully power-cycled only VM 103
  to apply CPU and RAM. No storage layout, router, or existing guest changes.
- Proxmox sees four 2 TB SSDs, but `local-lvm` lives on one drive and is
  about 1.67 TiB total. Provisioned thin volumes exceed the pool's physical
  capacity; the two 1 TiB guest disks cannot both fill on this pool as-is.
  Other drives were not reassigned or touched.
- Built and started the six-service demo stack from `0ee68a8db84d` with
  fresh demo-only signing and storage credentials and no published app ports.
  After the power cycle, the guest reported 8 CPUs and a 1008 GiB root
  filesystem. Internal readiness, Social, authenticator and MinIO health
  all returned HTTP 200 after API startup. This is the unbranded base stack,
  not partner/browser acceptance.

## 23.12.2026 — dedicated rack guest provisioned

- Created and started `torah-anytime` (Proxmox VM 103): fresh Debian 13
  cloud image, 4 vCPUs, 8 GiB RAM and a 128 GiB thin disk. Verified Debian
  13.8 and key-only SSH. The guest has a temporary DHCP lease; the proposed
  stable lease still needs a router reservation. No cloned guest, passthrough
  devices or transferred web10/partner data.
- Installed Docker and Compose 2.26.1 on the guest. Independently checked the
  SSH host key via the Proxmox guest agent. Both proposed demo hostnames
  returned NXDOMAIN; no DNS change was made.
- [PR #1789](https://github.com/jacoby149/web10/pull/1789) is an open
  branding-plan PR, not application or deployment source. DEMO1, the theme
  work, DEMO2 and DEMO3 remain open.
- The canonical Compose file does not pass a per-node signing secret to the
  API. Use the API's existing `PRIVATE_KEY` environment override in a
  demo-only overlay with a fresh secret. Verify per-node credentials and gated
  HTTPS for the app, API, authenticator and media before enabling browser
  access or seeding.
- No public DNS, web forwarding, or existing web10 guest changes. Rollback
  for this host-only step is to shut down VM 103, retaining its disk.

## 11.11.2026 — planning kit only

- Operator chose social `torah.web10.app` and API `api.torah.web10.app`.
- Created README, bring-up runbook and bounded content-seeding procedure.
- DNS target/server access, supporting service routes, gate implementation,
  logo assets and exact sample/limits remain pending.
- No live DNS/TLS/proxy/server change, credential provisioning, download,
  upload or deployment was performed. No availability/security acceptance claim.
