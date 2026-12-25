# Rack hardening — the December 2026 advisory response

**Checkpoint: 24 December 2026.** Production is live on Debian (VM 102); Ubuntu
(VM 100) is powered off and intact. This program is the operator's
23 December 2026 hardening review ("web10 hardening steps", nine steps),
checked against the November and December 2026 security advisories, turned
into a tracked queue. Each step states what to run, what result confirms the
step is done, and which advisory or finding it answers. The steps are ordered
so that the host is patched before the guest is trusted, and the guest is
trusted before the serving stack is standardized.

**Why, in one paragraph.** On 30 November 2026, CISA published an alert on
agentic offensive frameworks (ARTEX, Cairn, PentAGI, HexStrike, Cyber Strike
AI) and stated that these frameworks do not change the vulnerabilities
attackers target; they change the speed and the scale of the attacks. On
16 November 2026, Google's Threat Intelligence Group reported a framework
that compares software before and after a security patch, infers the
vulnerability the patch fixed, drafts an exploit, and runs the exploit
without a human operator. The practical consequence is that an
internet-facing system should be patched within about a day of a fix being
published. These steps are the patching and configuration work that keeps
each layer of the web10 deployment inside that window.

**Status at checkpoint**

| # | Step | State |
|---|---|---|
| 1 | Proxmox host package update | open |
| 2 | Verify the Proxmox firewall rules | verified 23.12 and accepted: sensitive private-network/admin access blocked; ordinary public egress remains allowed by design |
| 3 | Dirty Wrap guest kernel check | open (record kernel + `tls` module state on the live guests) |
| 4 | Debian migration + Ubuntu wipe | in flight — production done; dev + GitHub handoff open; the wipe is gated |
| 5 | Edge proxy version + HTTP/2 status | open — **most urgent of the open items** (internet-facing, unauthenticated) |
| 6 | Standardize the static-file servers | open |
| 7 | ClickHouse password out of the compose file | open (still literal in the file at checkpoint) |
| 8 | Reduce what the CI system can reach | open |
| 9 | Keep the recovery material current | open |

Queue: [the rack-hardening lane](../knowledge-base/strategy/parallel-execution.md#lane-rack-hardening).

## Step 1 — Update the Proxmox host packages

Proxmox published thirteen security advisories on 21 and 22 December 2026.
Four of them matter for this host:

- **PSA-2026-00144-1:** five vulnerabilities in `spiceterm` and `vncterm` let
  an authenticated user who can open a virtual machine console run arbitrary
  code as root on the Proxmox host. Fixed in spiceterm 3.4.3 and vncterm 1.9.3.
- **PSA-2026-00136-1 (CVE-2026-158251):** a user holding the PVESDNAdmin role
  could inject a command through a software-defined networking subnet
  identifier, and every node in the cluster ran the command as root. Fixed in
  libpve-network-api-perl 1.6.16.
- **PSA-2026-00130-1:** a user who could save a QEMU guest's state in a
  snapshot and change the guest's configuration could alter the saved state
  from inside the guest and have the host execute it on rollback. Fixed in
  qemu-server 9.2.25.
- A path-handling flaw in `pve-container` let a container configuration write
  to an arbitrary path on the host. Fixed in pve-container 6.1.30.

**Run on the Proxmox host:**

```
apt update
apt full-upgrade
dpkg-query -W spiceterm vncterm libpve-network-api-perl qemu-server pve-container
```

**Done when:** the version query reports spiceterm at 3.4.3 or later, vncterm
at 1.9.3 or later, libpve-network-api-perl at 1.6.16 or later, qemu-server at
9.2.25 or later, and pve-container at 6.1.30 or later. Jacob is the only
Proxmox user and the web interface is reachable only on the local network, so
no other account currently holds the console, snapshot, or SDN privileges
these flaws require. The update is still first on the list because the console
flaw is a guest-to-host path, and the host is the one layer every virtual
machine shares.

**Two standing checks belong with this step:**

- The Proxmox web interface and API (port 8006) and the iDRAC interface stay
  reachable only from the local network or the VPN. Neither is forwarded to
  the internet.
- The iDRAC password is not the Dell default. This check was opened on
  21 December 2026 and has not been recorded as closed.

**Receipt:** `knowledge-base/security/scans/2026-12/proxmox-host-update.md`.

## Step 2 — Verify the Proxmox firewall rules that are already in place

The Proxmox firewall was configured on 23 December 2026 so that the web10
workloads cannot reach the router. The rules to verify, rather than rebuild,
are:

- The web10 virtual machines and containers have no route to the router's
  administration interface, to the Proxmox host, to iDRAC, or to other
  machines on the local network. A compromised workload can therefore not
  scan the network or attack the router's configuration.
- The workload cannot reach sensitive rack infrastructure or unrelated private
  LAN machines. Public outbound traffic remains allowed, including the
  node-to-node certification and federation traffic web10 requires. If a peer
  node is on a private network, allow that peer explicitly without opening the
  management network generally. Router DNS and DHCP remain reachable as
  required. This is the chosen boundary, not an unfinished public-internet
  allowlist project.
- Administration of Proxmox and of the router is possible only from Jacob's
  own devices or through the VPN.

**Done when:** tests from inside the web10 guest and API container confirm the
router administration, Proxmox, iDRAC and unrelated private-network paths are
blocked, while required DNS/DHCP, ordinary public HTTPS/API traffic, and
web10 node-to-node certification/federation traffic still work. Do not require
arbitrary public internet destinations to fail: public egress is intentionally
permitted.

**State at checkpoint:** this boundary is verified for VM 102 and VM 103
(receipt: `knowledge-base/security/scans/2026-12/rack-network-isolation.md`;
changelog 6.40.6 / 6.40.7). The review PDF proposed denying arbitrary public
egress by default; that stronger policy is **not adopted**. Public egress
remaining ACCEPT is intentional and is not an open finding for this program.
Federation/certification peer reachability remains part of the required
functional check; the management-network deny must not block it.

## Step 3 — Check the guest kernel against the Dirty Wrap container escape

On 16 December 2026, a Linux kernel vulnerability nicknamed **Dirty Wrap**
(CVE-2026-145930) was disclosed with a working proof of concept. The flaw is
in the kernel's TLS implementation (kTLS). A process inside a default Docker
container can use it to gain root on the kernel the container shares. For
web10, the containers share the guest virtual machine's kernel, so the escape
reaches root inside the virtual machine, not root on the Proxmox host. The
exploit requires the `tls` kernel module to be loaded in the guest kernel.

**Run inside each live guest (VM 102, and VM 103):**

```
uname -r
lsmod | grep -w tls
```

**Interpretation:** if `lsmod` prints nothing, the `tls` module is not loaded
and the demonstrated escape path is closed on this guest — record the kernel
version in the baseline table (step 9) and move on. If `lsmod` prints a `tls`
line, the guest is on the vulnerable path until its kernel is patched or the
module is removed; the interim mitigation is to prevent the module from
loading:

```
echo "install tls /bin/false" > /etc/modprobe.d/no-tls.conf
modprobe -r tls
```

Ubuntu 22.04 and 24.04 had no fixed kernel package published as of
21 December 2026, so the mitigation was only ever needed on the old Ubuntu
guest — which is now powered off. Recording its kernel version for the
baseline is a one-command formality when it is next started; the durable fix
is step 4's Debian guest running a fixed kernel.

## Step 4 — Move the web10 node to a fresh Debian virtual machine and wipe the Ubuntu virtual machine

This step was already the plan before the Dirty Wrap disclosure; the
disclosure is a second reason for the same move. Debian published fixed
kernels for the Dirty Wrap flaw in the December security updates (bookworm
kernel 6.1.195-1, trixie kernel 6.12.122-1, and the 16 December 2026 advisory
DSA-6716-1 for the trixie kernel line).

1. Create a new virtual machine on Debian (bookworm or trixie), updated to the
   current security packages before anything is installed on it.
2. Install only what the web10 node needs: Docker and the packages the node's
   own deployment installs. Nothing else is carried over.
3. Copy the web10 node's own material from the old virtual machine: the node
   data (the ClickHouse and MinIO volumes), the node's identity and keys, and
   the deployment environment files.
4. Start the stack from `docker-compose.ecosystem.yml` on the new virtual
   machine and verify the node answers on its API, auth, social, and media
   hostnames.
5. Wipe the old Ubuntu virtual machine, including its disks. This deletes the
   nursing-home job data that the old Ubuntu installation still holds, which
   is the original reason for the rebuild.

**Done when:** the node runs on the Debian virtual machine, the old Ubuntu
virtual machine and its disks are deleted, and `lsmod | grep -w tls` inside
the new guest either prints nothing or the running kernel is a Debian kernel
at or past the fixed versions named above.

**State at checkpoint:** steps 1–4 are done and verified for production
(602 users / 186 posts / 8,687 media objects; all seven public hostnames;
signed video 206; Ubuntu powered off with production and CDN media re-
verified). Dev migration, the hosted `dev` GitHub enrollment, and the
production deploy handoff remain open under
[the Debian cutover plan](DEBIAN-CUTOVER.md) and the `DEBIAN-HOSTED-DEV`
lane item. Step 5 (the wipe) is gated: explicit operator approval, the
authorized data owner's confirmation on retention/incident obligations, and a
live inventory of the old guest disk by serial plus its insurance clone,
snapshots, and backups. Deleting a Proxmox VM definition is not proof that a
disk or backup was sanitized.

## Step 5 — Establish the version of the edge proxy and its HTTP/2 status

Every public web10 hostname (web10.app, social.web10.app, auth.web10.app,
api.web10.app) is fronted by Nginx Proxy Manager, which is built on OpenResty.
A live check on 20 November 2026 confirmed all four hostnames answer with
`Server: openresty`. That check did not establish the OpenResty version, and
the version question is still open.

The reason the version matters: on 18 November 2026, two critical
vulnerabilities in NGINX (**CVE-2026-123633** and **CVE-2026-123007**, both
CVSS 9.2) were disclosed. Both allow unauthenticated remote code execution
when HTTP/2 is enabled, and neither requires a flaw in the application code.
The patched NGINX versions are 1.30.7 (stable) and 1.31.9 (mainline) or
newer.

**Run on the host that runs Nginx Proxy Manager:** `openresty -v` (or
`nginx -v` inside the Nginx Proxy Manager container), and check the proxy
configuration for HTTP/2 on its listen directives.

**Done when:** one of these two results is recorded:

- The OpenResty build is based on NGINX 1.30.7 / 1.31.9 or newer, so the
  November vulnerabilities are patched in the edge proxy; or
- HTTP/2 is disabled at the edge until the proxy is updated to a patched
  build, and the proxy has been reloaded with the old worker processes
  confirmed exited.

This is the most urgent of the open steps: it is internet-facing and
unauthenticated, and the only current evidence is a November check that the
edge answers at all.

## Step 6 — Standardize the static-file servers on one nginx image and one configuration

The frontends are compiled at build time by Bun and Vite into static HTML,
JavaScript, and CSS. Two different servers currently hand those files to the
browser:

- The social app and the marketing site serve their files with nginx
  (`ghcr.io/jacoby149/base-nginx:alpine`, from `marketing/web10-social/Dockerfile`
  and `marketing/marketing-ui/Dockerfile`).
- The auth UI and the SDK serve their files with a different server,
  `ghcr.io/jacoby149/base-static-web-server:latest`, which is the
  `joseluisq/static-web-server` image (from `ui/Dockerfile` and `sdk/Dockerfile`).

Each app keeps its own container and its own copy of the server. What changes
is that every copy is the same server, configured from one template:

1. Change the final stage of `ui/Dockerfile` (and `sdk/Dockerfile`, which
   serves files the same way) from `base-static-web-server` to the mirrored
   nginx image that social and marketing already use.
2. Write one nginx configuration template that all four frontend containers
   include. The template sets:
   - `server_tokens off;` so responses do not announce the nginx version.
   - The single-page-application fallback (`try_files $uri $uri/ /index.html;`),
     which all three apps already need.
   - Cache headers split by file kind: files under the hashed asset paths are
     served with `Cache-Control: public, immutable` and a one-year lifetime,
     because their names change when their contents change; `index.html` is
     served with `Cache-Control: no-cache`, so a new deployment takes effect
     on the next page load.
   - The response headers `X-Content-Type-Options: nosniff` and
     `Referrer-Policy: strict-origin-when-cross-origin` on every response.
     The social app's current nginx configuration sets no security headers at
     all.
   - A `Content-Security-Policy` header per app, written for that app's own
     origins. The auth UI gets the strictest policy of the three because it
     handles credentials.
   - gzip compression for text responses.
3. Keep the social app's link-preview split as an additional block inside the
   social container's copy of the template. The split is a configuration
   block, not a different server: known link-preview crawlers asking for a
   permalink are proxied to the preview server (the small Node process in the
   social container), and every other request receives the static app.
4. Pin the nginx image in `e2e/mirror-images.json` by digest, the way the
   ClickHouse image is already pinned there
   (`clickhouse-server:26.10.4.207@sha256:...`). The current nginx mirror tag
   is the floating tag `alpine`, which names whatever upstream published most
   recently and therefore does not state which nginx version a deployment is
   running. After the pin, bumping nginx is a one-line change in the mirror
   manifest plus a re-run of the mirror workflow, and every frontend picks up
   the same new version on its next build.

**Done when:** all frontend containers run the same pinned nginx image,
`curl -sI https://auth.web10.app` and `curl -sI https://social.web10.app`
show the headers and cache policy from the shared template, and a permalink
fetched with a link-preview crawler's user agent still returns the preview
card.

## Step 7 — Replace the ClickHouse password that is written in the ecosystem compose file

`docker-compose.ecosystem.yml` sets the ClickHouse username and password in
the file itself: `CLICKHOUSE_USER: web10` and `CLICKHOUSE_PASSWORD: web10`.
The MinIO password in the same file is already required from the stack's
environment variables, with the deployment failing if it is unset. The
ClickHouse service sits on the per-stack internal network and publishes no
ports, so the written-in password is currently reachable only from containers
on that internal network.

1. Change the ClickHouse environment entries to take the password from the
   stack environment, the same pattern the MinIO entries use:
   `CLICKHOUSE_PASSWORD: ${CLICKHOUSE_PASSWORD:?set CLICKHOUSE_PASSWORD in the stack env vars}`.
2. Set a generated password in the stack environment and in the API's
   environment, and restart the stack.

**Done when:** the compose file contains no ClickHouse password, the stack
starts with the password supplied from the environment, and the API connects
to ClickHouse with the new password. For the record: the ClickHouse version
itself needs no action. The unauthenticated remote-code-execution
vulnerability CVE-2026-116366 was fixed in ClickHouse 26.10.3.7, and web10
pins 26.10.4.207, which is past the fix.

## Step 8 — Reduce what the CI system can reach

Two December incidents show the current pattern for build-system compromise.
On 5–7 December 2026, attackers used compromised HashiCorp automation accounts
to push GitHub Actions workflows that read the repositories' CI secrets,
including release-signing credentials. On 13–16 December 2026, an attacker
used two Redis engineers' stolen GitHub tokens to push workflows that printed
the CI secrets of nine repositories in encoded form, defeating GitHub's log
masking. In both cases the workflow could read every secret its job was
allowed to see.

For the web10 repository:

1. List the repository's Actions secrets and record, for each secret, which
   workflow can read it and what the secret grants (registry push, deployment
   access, or something else).
2. Remove any secret that grants access to the production node from workflows
   that do not deploy. A workflow that only builds and tests does not need a
   deployment credential in its environment.
3. Pin every third-party action in the workflows to a full commit SHA instead
   of a tag, so a moved tag cannot change the code a workflow runs.
4. Confirm the branch protection on `dev` and `main` requires a pull request
   before a workflow file can change. A new workflow file is the exact change
   both December attacks made first.

**Done when:** the secret inventory exists, each secret is readable only by
the workflows that need it, and the action references in `.github/workflows/`
are commit SHAs.

## Step 9 — Keep the recovery material current

- Export the travel router's configuration (subnet, DHCP reservations, port
  forwards, firewall rules, WireGuard keys and peers) and store the export
  with the credentials. Re-export after any settings change. The router is
  the single gateway for the rack, so its configuration is the one piece of
  the deployment that cannot be rebuilt from the repository.
- Keep Proxmox backups of the web10 virtual machines on storage outside the
  R630, and test one restore before relying on the schedule.

**After steps 1, 3, 5, and 6, record the resulting versions in one place** —
the baseline table below. That record is the starting point for the next
advisory check, because each future advisory names the versions it affects.

## Version baseline (fill as the steps land)

| Component | Version at record | Evidence |
|---|---|---|
| Proxmox packages (step 1) | — | |
| Guest kernel, VM 102 (steps 3/4) | — | |
| OpenResty edge (step 5) | — | |
| nginx mirror digest (step 6) | — | |

## Cadence

Re-scan on the security record's 3–6 month cadence, and on any advisory that
names a version in the baseline table. A new advisory that names a version
already at or past its fix is a no-op to be recorded, not a finding.
