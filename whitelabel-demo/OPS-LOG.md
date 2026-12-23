# White-label demo ops log

Append dated execution entries here. Record revision, exact owned scope,
action, sanitized result, rollback receipt location and remaining gates.
Never include secrets, private addresses, signed URLs or credential screenshots.
Failed/inconclusive checks stay in the record. Host-specific authoritative
ops logs must also be updated when required.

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
