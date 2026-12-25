# White-label demo ops log

Append dated execution entries here. Record revision, exact owned scope,
action, sanitized result, rollback receipt location and remaining gates.
Never include secrets, private addresses, signed URLs or credential screenshots.
Failed/inconclusive checks stay in the record. Host-specific authoritative
ops logs must also be updated when required.

## 25.12.2026 — DEMO2 password gate live + DEMO1 theme endpoints deployed on VM 103

- Rebuilt and recreated `api`, `ui`, and `social` on VM 103 from merged
  `dev` (`a12b56fc6f1a`, PR #1808) with `GATE_CREDENTIALS=true` and
  `GATE_MEDIA_ORIGIN=https://minio.torah.web10.app` (no volumes, database, or
  VM 102 prod/dev services touched).
- Backed up prior `stack.env` and `edge/default.conf` on VM 103 before cutover;
  kept the superseded `web10-torah-demo-edge` container stopped for instant
  rollback.
- Provisioned Authelia `v4.39.12` (`web10-torah-demo-authelia`) and gated front
  nginx (`web10-torah-demo-front`) on `web10-torah-demo-proxy` protecting all
  five `*.torah.web10.app` hostnames (plus redirecting `www.torah` and
  `social.torah` aliases to canonical `torah.web10.app`). Fixed two live
  Authelia `v4.39.12` template mismatches (`/gate` alphanumeric subpath instead
  of `/_gate`, and `--password` instead of nonexistent `--stdin`).
- Verified live from the internet:
  - Unauthenticated denials: social `/` + `/feed` + auth UI `302` to `/gate/`,
    `/preview/unfurl` + API `/docs`, `/ready`, `/v3/query`, HLS manifest +
    MinIO `/` + RTC `/` all `401`; wrong password `401`; CORS preflight echoes
    exact allowed `Origin` + `Allow-Credentials: true` and omits disallowed.
  - Authenticated round-trip: login `200`, social `/` + `/feed` + auth `200`,
    API `/ready` + `/theme` + `/theme.css` `200` with exact credentialed CORS
    headers, MinIO `/` passes gate to SigV4 `403`, logout `200`, post-logout
    social `302` and API `401`.
  - Public production `https://web10.app/` and `https://api.web10.app/ready`
    remain `200`.
- Password set per operator instruction (not recorded here); recommend moving
  to a 12+ character password before broader sharing.
- **25.12.2026 — TorahAnytime SVG logo deployed behind the gate:** fetched
  `https://torahanytime.com/logos/Logo.svg` (55×32 crisp vector), stored
  out-of-git on VM 103 at `/opt/torah-anytime/brand/logo.svg` (`0644`), copied
  into `web10-torah-demo-social-1:/usr/share/nginx/html/ta-logo.svg` (behind
  `auth_request`: unauth `302`, authed `200 image/svg+xml`), and set both
  `logo_light` and `logo_dark` to `https://torah.web10.app/ta-logo.svg` via
  `/config/update`. Verified `complete:true, naturalWidth:55` and inspected
  live desktop + 375px Light/Dark screenshots on both `torah.web10.app` and
  `auth.torah.web10.app`. (If `social` is recreated, re-copy from
  `/opt/torah-anytime/brand/logo.svg` or mount it in `compose.private.yml`.)
- **25.12.2026 — TorahAnytime full visual match (`6.49.2`, `68b0252d6`):**
  rebuilt `api`, `ui`, and `social` on VM 103 with generic
  `--color-brand-secondary`/`--color-brand-secondary-muted`/`--color-brand-secondary-text`
  accents, self-hosted `@fontsource-variable/manrope`, and proportional custom
  logo sizing. Restarted `web10-torah-demo-front` so nginx refreshed container
  IPs after rebuild. Added bright dark-mode SVG logo variant (`logo-dark.svg`,
  `#5D9DEE` outline + `#FF9B26` hands) out-of-git behind the gate; updated
  `logo_dark` and `theme_fonts` (`manrope`/`manrope`) via `/config/update`.
  Verified live `Manrope Variable` loaded, `55×32` logo box, `#F48204` /
  `#FEF2E6` light and `#F48204` / `#3A2816` dark secondary accents, and
  inspected desktop + 375px Light/Dark screenshots on both `torah.web10.app` and
  `auth.torah.web10.app`.
- **25.12.2026 — Layer 2 white-label chrome live (`6.50.0`, `f6939d82f`):**
  rebuilt `api`, `ui`, and `social` on VM 103 with validated `brand_favicon`,
  `brand_tagline`, `brand_banner`/`brand_banner_link`/`brand_banner_cta`, and
  `brand_nav_labels` (`Speakers`/`Feed`/`Shiurim`/`Clips`/`Audio`), plus
  branded Authelia gate logo via `server.asset_path: '/config/assets'`
  (`assets/logo.png`, out-of-git). Verified live: branded gate login screen,
  dynamic favicon (`ta-logo.svg`), warm announcement banner, custom tagline,
  and custom nav labels on desktop sidebar + mobile dock + More sheet;
  desktop + 375px Light/Dark screenshots inspected on both `torah.web10.app`
  and `auth.torah.web10.app`.
- Still open: content seeding (`DEMO3`), adding Docker DNS `resolver` +
  variable upstreams to `nginx-demo-front.conf.template` so container rebuilds
  never require restarting the front proxy, and passing opt-in credentials in
  `@web10/telemetry/runtime` if PostHog is later enabled behind the gate.
- **25.12.2026 — live theme applied (`DEMO1`):** created admin `jacoby149`
  (password not recorded here; avoided `/setup/configure`'s dummy MinIO config
  write so container env credentials remain authoritative) and applied
  `presets/torah-anytime.json` via `/config/update`. Verified live
  `https://api.torah.web10.app/ready` (`configured:true`), `/theme`, and
  `/theme.css` (`#1873E7` / `#F48204` / `#FCFDFD` light, `#5D9DEE` / `#0B111A`
  dark). Inspected live Chromium screenshots behind the gate at 1440px and
  375px in Light and Dark (`TorahAnytime` wordmark/title, colors, auth UI).
  Logos remain empty pending asset/rehosting confirmation (default keys mark
  renders cleanly).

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
