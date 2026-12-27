# White-label demo ops log

Append dated execution entries here. Record revision, exact owned scope,
action, sanitized result, rollback receipt location and remaining gates.
Never include secrets, private addresses, signed URLs or credential screenshots.
Failed/inconclusive checks stay in the record. Host-specific authoritative
ops logs must also be updated when required.

## 27.12.2026 — backported the API security fixes to VM 103

- The demo API still ran the 6.39.3 versions of all seven affected files. Applied the 6.56.1 revocation fix and 6.63.1–6.63.6 to `/opt/torah-anytime/source` (`0d76562` on `torah-deploy-6.60.0`), after the full API suite passed on that exact source.
- Took a database backup, tagged the old image `web10-torah-demo-api:pre-security-6636`, confirmed no setting would change, and recreated only the API container. Running files match the tested hashes; 2 users, 308 documents and the TorahAnytime theme are unchanged; a `javascript:` preview URL returns 400; the public gate still answers 302/401.
- Rollback: retag `pre-security-6636` as `latest` and recreate `api`.
- Added a nightly database backup (14 days, on the VM). The demo still runs its own branch; its Layer 2 branding is in open PR #1810, not `dev`.

## 27.12.2026 — deployed 6.56.0 + 6.60.0 (`VITE_CONTENT_PROFILE=torah`) and ran Part 1 + Part 3 on VM 103

- Backed up `stack.env` (`stack.env.bak-20261227`), `node_config` (`node_config-bak-20261227.json`), git HEAD (`pre-6.60.0-backup` at `f6939d8`), and prior social image (`web10-torah-demo-social:pre-6.60.0-backup`).
- Preserved all seven live Layer 2 whitelabel commits on VM 103 (`/opt/torah-anytime/source` branch `torah-deploy-6.60.0`) by cherry-picking `d512e9720` (`6.56.0` 500 MB audio limit) and `5e0e30678` (`6.60.0` PR #1832) onto `f6939d8` (one conflict in `Layout.tsx` resolved keeping both `activeBottomNavItems` and `displayNavLabel`), plus adding optional `VITE_CONTENT_PROFILE` / `CONTENT_PROFILE` build-arg wiring and setting `CONTENT_PROFILE=torah` in VM 103 `stack.env`.
- Rebuilt and recreated only `web10-torah-demo-social-1`; restored `ta-logo.svg` and `ta-logo-dark.svg` (`0644`). Verified bundle includes `shiurim-screen`, `content_kind`, `Short videos (under 10 minutes)`, dynamic `Max is ... MB.`, and Layer 2 announcement banner; internal `/`, `/shiurim`, `/ta-logo.svg`, `/ta-logo-dark.svg` return `200`; external gate stays sealed (`torah.web10.app` `302`, `api.torah.web10.app/theme` `401`).
- Updated `node_config` `brand_nav_labels` from `{"video":"Shiurim","shorts":"Clips","music":"Audio"}` to `{"people":"Speakers","posts":"Feed","video":"Video","shorts":"Shorts","music":"Music"}` so the sidebar reads `Speakers · Feed · Video · Shorts · Shiurim · Music` without a duplicate `Shiurim` label (`/theme` etag `"8bcc4cfb5bb6c89d"`).
- Ran `whitelabel-demo/scripts/reclassify_and_backdate_demo.py` (fixed `is_demo_author` slug parse, `media_metadata` lookup, `doc_groups` group-name join, `body.tags` update, and twin/em-dash title matching). Saved reversible export at `/opt/torah-anytime/demo-posts-export-20261227.json`. Applied all **91** landed posts (55 new category/kids rows skipped as not yet landed): `Video = 18`, `Shorts = 30`, `Shiurim = 71`, `Music = 0` (`audio=23, video_full=18, shorts=30, text=20`). Spot-checks verified exact dates/offsets/hashtags for Haber `"Don't Compare Me"`, Sperling `"Shovavim Class One"`, and Sperling `"Daily Dose #2,766"`.
- Verified VM 103 nginx `client_max_body_size`: gate front `550m` on `api.` and `minio.`, edge `0` (unlimited). No production VM 102 changes.

## 24–25.12.2026 — demo is public on its five torah hostnames

- DNS: seven `*.torah.web10.app` A records (DNS-only) point at the public IP
  via a session-scoped zone token per the Cloudflare standard
  (`ubuntu-deployment/CLOUDFLARE.md`); no token was stored on the rack.
- Ingress: the demo front on VM 103 (LAN-only) routes the five hostnames to
  the demo containers and rejects unknown hosts. Public TLS terminates on the
  web10 node's edge with its own Let's Encrypt certificate (HTTP-01,
  auto-renewal hook wired); the edge also fixed an nginx pitfall where a
  server-level `return` runs before location matching (ACME 308 loop).
- Verified end to end from the internet: all five hostnames 200, the social
  app loads with zero failed requests at 1440px and 375px, and the API
  reports the fresh node (`configured:false` — expected pre-seeding).
- Fixed the owner-only static-file mode bug in the demo's social and auth
  images (same class as the marketing 403s): byte-identical images with
  normalized modes; the source fix (chmod in the build stage of the social
  and ui Dockerfiles) is committed alongside this record.
- Rotated the demo's three secrets (signing key, MinIO, DB) after they were
  exposed in a chat transcript; the demo had zero users, docs and objects.

Still open before the partner sees it: DEMO2 password gate (the demo is
currently **publicly reachable and open to signup**), DEMO1 branding/logo,
CONTENT seeding, and browser playback with real seeded media.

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
