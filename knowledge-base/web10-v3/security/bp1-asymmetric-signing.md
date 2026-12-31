# BP-1 — Migrating Node Auth Signing from HS256 to RS256/EdDSA + JWKS

**Status:** Planning document (2026-12-30). No code change yet. Blocks `BP-4` (credential rotation) and `BP-5` (coordinated breaking rollout).

## Why this matters (I1)

Right now, node identity tokens are signed with symmetric `HS256` (`api/app/settings.py:21`, `api/app/services/config.py:211`, `api/app/endpoints/system.py:116`). Anyone who holds the signing secret can both verify **and mint** tokens for every user on that node. Moving to an asymmetric per-node keypair (`RS256` or `EdDSA`, published via a well-known JWKS endpoint) separates signing from verification:

- **Blast radius:** a verifier (peer node, RTC server, edge worker) only holds the public key; it can check signatures without being able to forge identities.
- **Rotation without downtime:** every token carries a `kid` header pointing into the JWKS set, so old and new keys overlap cleanly while sessions drain.
- **Already proven inside this repo:** `media_delivery` and `google_auth` already use `RS256` + JWKS. Reuse the same key-loading and verification conventions rather than inventing a new crypto wrapper.

## How the migration works (four small PRs)

### Phase 1 — Add asymmetric key storage + JWKS endpoint (additive, no break)
- Store the node's asymmetric keypair in the same persistent config seam as the current JWT key (`config.py` / `clickhouse.py`), keeping the private key strictly server-side and never in `/theme`, `/config`, or frontend builds.
- Publish the **public** key set at `/.well-known/jwks.json` (plus cache headers and `kid`). Keep the existing `HS256` signer active so zero clients break.
- Add `alg` and `kid` checks to the JWKS loader: allowlist `["RS256"]` (or `["EdDSA"]` if chosen — pick one and stick to it), reject `none`, and reject unknown `kid`.

### Phase 2 — Dual-verify on every token boundary
- At the **API token-decode boundary** (`api/app/services/auth.py` and `api/app/v3/endpoints/auth_helper.py`): accept valid `RS256`/`EdDSA` tokens verified against the node's active public keys **and** legacy `HS256` tokens during the overlap window. Never mix algorithms across keys (no HMAC verification using a public key).
- At the **peer-node -> home-node certification boundary**: keep `/certify` working for revocation/freshness checks, and verify issuer signatures strictly against the pinned HTTPS host's JWKS (preserving the DNS/private-IP pinning and no-redirect rules already in `auth.py`).
- At the **RTC service -> API boundary** (`api/rtc/index.ts`): move from untrusted `jwt.decode` to verifying the token signature (or consuming one-use tickets from `BP-3`).

### Phase 3 — Flip the default issuer to asymmetric signing
- Sign all **new** login, recovery, and OAuth tokens with the asymmetric key (`kid` set).
- Run one full token lifetime (`TOKEN_EXPIRE_MINUTES`) or a deliberate operator-approved expiry window while legacy `HS256` tokens remain accepted.
- Emit a counter (no token values, no user content) showing remaining `HS256` verifications per day so the drop date is measured, not guessed.

### Phase 4 — Drop `HS256`, rotate secrets (`BP-4`), and roll out (`BP-5`)
- Remove `HS256` from the accepted algorithm list in `decode_token()`.
- Rotate `PRIVATE_KEY` and any long-lived shared secrets (`BP-4`), forcing any straggling legacy sessions to sign back in cleanly.
- Ship as a version-gated breaking release (`BP-5`) with rollback instructions (re-enable dual-verify only via an explicit temporary flag, never silently).

## What each phase must prove before merging

- Each PR stays under 500 code+test lines, updates `knowledge-base/security/security-record.md`, and passes `scripts/security-gate.sh origin/dev`.
- Red -> green repro tests cover: algorithm-confusion (`HS256` signed with the public PEM), `alg: none`, wrong `kid`, expired token, and valid dual-verify overlap.
- Fresh, model-diverse design-intent review confirms existing login, refresh, OAuth, delegated apps, and federated reads continue to work as documented in `knowledge-base/web10-v3/auth/auth.md`.

## Out of scope for BP-1

- **Default E2E content encryption:** explicitly out of scope per D41 (`knowledge-base/strategy/thesis.md`).
- **One-use RTC admission tickets:** tracked separately under `BP-3`.
- **External audit:** tracked under `BP-6`, run after `BP-1..BP-5` land.
