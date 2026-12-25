# CLOUDFLARE.md — how web10 does Cloudflare (the standard)

**The rule:** the rack does **not** persist Cloudflare control-plane credentials.
Cloudflare is operated from the operator's workstation, using a browser SSO
session and/or a freshly issued **least-privilege, session-scoped API token**.

Every DNS record, certificate issuance, and worker change in this repo flows
through this document. If a step here says "use the token from `.env`", that is
the old model and should be treated as a bug to fix, not a recipe to follow.

## Why this standard exists

- A Cloudflare DNS-edit credential can re-point the entire `web10.app` zone.
  A long-lived one sitting on an internet-facing box is a crown-jewel secret:
  whoever compromises the rack owns the DNS for every domain we serve.
- On 24.12.2026 the old rack (VM 100) was wiped and the `CF_API_TOKEN` that
  lived in `ubuntu-deployment/.env` was lost with it. That is the exact
  failure this standard removes: a control-plane credential with no
  independent recovery path, welded to a single disposable box.
- The rack should hold only what it needs to **serve**: app secrets
  (MinIO / ClickHouse / PostHog) in the private `.env`. Cloudflare
  *control-plane* access is a different trust domain and lives elsewhere.

## Two kinds of access, two different tools

| Need | Tool | Where the credential lives | Scope |
|---|---|---|---|
| "Who am I", read-only inspection, read zone + existing records, workers/pages state | `wrangler login` (OAuth) | Operator workstation only | `zone (read)`, `user (read)`, `account (read)` + workers/pages/etc. **No DNS write.** |
| Create / update / delete DNS records (A, TXT, CNAME) | Scoped API token — **Edit zone DNS** quick template | The session only (workstation clipboard or `/tmp`, 0600). **Never the rack, never git, never chat.** | DNS edit, one zone. |
| DNS-01 certificate issuance (dev vhosts) | The same scoped token, used for **one issuance** | See "Certificates". | DNS edit, one zone, session-scoped. |

**Key fact:** the `wrangler login` OAuth token cannot write DNS. The moment a
task needs to *create or change a record*, you switch to the scoped API token.
Don't waste time trying to push a record through wrangler's read-only session.

## Getting a scoped token (one session)

1. On the workstation, in a browser signed into Cloudflare (SSO), open
   **My profile → API tokens → Create token**.
2. Pick the **Edit zone DNS** quick template.
3. Zone resources: **Include** → `web10.app` (that zone only — nothing wider).
4. Save. Copy the token.
5. Keep it in the session: clipboard, or a `0600` file on the workstation
   (canonical location: `~/.config/web10/cf-dns-token`). Do **not** paste it
   into chat, commit it, or ship it to the rack.

The token is valid the instant it is created. Set a short expiry in the wizard
when one is offered.

**A token pasted into chat, a log, or a ticket is a leak.** Chat and ticket
systems retain and sync text; treat it as exposed. Rotate it (revoke the old
token and mint a fresh one) rather than assuming the channel is private.
Applied to the 24.12.2026 `web10-token`: it crossed the chat channel, so per
this rule it should be re-minted (revoke it on the API tokens page, create a
fresh zone-scoped one) — outstanding until the operator does so.

## Using it (create an A record)

```bash
# Workstation. Token in $CF, never printed.
ZONE=<zone id from `wrangler whoami` / the dashboard>
curl -sS -H "Authorization: Bearer $CF" \
  -X POST "https://api.cloudflare.com/client/v4/zones/$ZONE/dns_records" \
  -H "Content-Type: application/json" \
  -d '{"type":"A","name":"api.torah.web10.app","content":"184.174.17.178","proxied":false,"ttl":300}'
```

All web10 records are **DNS-only** (`proxied: false`) — WebRTC and auth need
direct connections, and the proxy is not useful for backend services. Confirm
with `dig` against the zone's authoritative NS before declaring a record live.

## Certificates

- **Public vhosts** → prefer **HTTP-01** (Let's Encrypt). The rack serves the
  ACME challenge; **no Cloudflare credential is involved at all**. This is the
  path for `web10.app` and `torah.web10.app`.
- **Dev vhosts** (VPN-only, not internet-reachable) must use **DNS-01**, which
  creates a TXT record via the Cloudflare API. Under this standard the token is
  **not** left on the rack:
  - orchestrate the issuance from the workstation (workstation holds the token,
    drives the DNS-01 challenge), **or**
  - place the scoped token in the rack's private `.env` (0600) *only for the
    duration of that issuance*, then **remove it**.
  - Each renewal is a fresh session-scoped token. Never a standing one.

## Revocation

- Revoke any scoped token from **My profile → API tokens** the moment the job
  is done, or let its short TTL expire.
- Log out of `wrangler` from the workstation when the session is over.
- A token that has passed through a chat transcript should be treated as
  burned: re-mint it and revoke the old one.

## Current workstation state (24.12.2026)

- `wrangler` OAuth session: present (zone-read + platform scopes).
- Scoped "Edit zone DNS" token (`web10-token`): `~/.config/web10/cf-dns-token`
  on the operator workstation, mode 0600. Used for the `torah.*` records and
  future workstation-side DNS work. Not on the rack, not in git.

## What this standard is **not**

- It does not replace the private app `.env` (MinIO / ClickHouse / PostHog
  secrets). Those remain on the rack, mode 0600.
- It does not grant the rack any standing Cloudflare write capability.

## Open items (do not treat as done)

- `scripts/sync-dns.py` and `sync-npm.py` still read `CF_API_TOKEN` from
  `.env`. Until they are reworked to take the token from the session, run them
  from the workstation with the scoped token exported for that invocation —
  and do not leave it in the file afterward.
- The live `web10.app` certificate was originally issued against the now-wiped
  rack. Until it is re-issued under this standard, its renewal is an open,
  date-tracked gate, not a silent background job.
