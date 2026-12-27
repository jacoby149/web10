# Per-deployment password gate (DEMO2 / concurrent R630 demos)

Edge-level password protection covering **all five** hostnames of any isolated
web10 demo deployment (`<domain>`, `auth.<domain>`, `api.<domain>`,
`minio.<domain>`, `rtc.<domain>`) using [Authelia](https://www.authelia.com/)
`v4.39.12` and nginx `auth_request` — zero custom password protocol, zero secrets
in frontend bundles, and zero changes to public production `web10.app`.

## Multiple concurrent business demos (e.g. 5 on the R630)

Each deployment gets its **own** isolated gate instance under `instances/<stack>/`
(gitignored):

- Its **own** Authelia container (`${STACK}-authelia`) and front proxy (`${STACK}-front`)
- Its **own** password hash (`users_database.yml`), session/storage/JWT secrets, and SQLite DB
- Its **own** cookie domain (`<domain>`, never bare `web10.app` — enforced by `init-demo-gate.sh`)
- Its **own** cookie name (`web10_gate_<stack>`)
- Its **own** exact CORS origin allowlist (`https://<domain>` and `https://auth.<domain>`)

Result: unlocking `torah.web10.app` with Business A's password **never** unlocks
`acme.web10.app` (Business B). All 5 can run side by side with different passwords.

Note: a password gate limits public visibility of a private preview deployment;
it is not permission to rehost third-party copyrighted videos (`../CONTENT.md`).

## Files

| File | Purpose |
|---|---|
| `init-demo-gate.sh` | Generates an isolated `instances/<stack>/` directory (secrets, Argon2id hash, rendered configs, `.env`) |
| `docker-compose.gate.yml` | Runs `${STACK}-authelia` and `${STACK}-front` for one deployment on its `proxy` network |
| `authelia-configuration.yml.example` | Parameterized Authelia v4.39.12 template (subpath `/_gate`, fail-closed `default_policy: deny`) |
| `nginx-demo-front.conf.template` | Parameterized nginx template protecting all 5 hosts behind `auth_request` with exact-origin credentialed CORS |
| `users_database.yml.example` | Reference format if creating a user file manually |
| `verify-gate.sh` | Read-only smoke check for denials, CORS allowlist, portal reachability, and wrong-password rejection |
| `test-gate-render.py` | Offline isolation test verifying two concurrent instances never share cookies, secrets, CORS origins, or upstreams |

## Deploy args in `ubuntu-deployment/docker-compose.ecosystem.yml`

The canonical ecosystem compose passes optional build args (default empty = off,
so prod/dev are untouched). Set these in each gated demo's `.env` before building:

```dotenv
GATE_CREDENTIALS=true
GATE_MEDIA_ORIGIN=https://minio.torah.web10.app
```

Credentials are sent **only** to that deployment's exact configured home origins
(`API_ORIGIN`, `AUTH_ORIGIN`, and `GATE_MEDIA_ORIGIN`), never to foreign federated
nodes or other demos.

## Add a password-gated demo (repeat per business)

1. Generate the isolated gate instance (password is prompted hidden — never pass
   it as a CLI flag):

   ```sh
   cd whitelabel-demo/gate
   ./init-demo-gate.sh \
     --stack web10-torah-demo \
     --domain torah.web10.app \
     --lan-ip <VM_LAN_IP>
   ```

   For a second concurrent business demo on the same rack:

   ```sh
   ./init-demo-gate.sh \
     --stack web10-acme-demo \
     --domain acme.web10.app \
     --lan-ip <VM2_LAN_IP>
   ```

2. Build/start the deployment with `GATE_CREDENTIALS=true` and
   `GATE_MEDIA_ORIGIN=https://minio.<domain>` in its `.env`, then start its gate:

   ```sh
   docker compose -p web10-torah-demo-gate \
     --env-file instances/web10-torah-demo/.env \
     -f docker-compose.gate.yml up -d
   ```

3. Verify denial, CORS, and wrong-password rejection:

   ```sh
   BASE_DOMAIN=torah.web10.app ./verify-gate.sh
   ```

   Then verify in a fresh browser:
   - Opening `https://<domain>/feed` redirects to `/_gate/`
   - Wrong password is denied
   - Correct password returns to `/feed`, loads posts/images/HLS video, completes
     auth popup login on `auth.<domain>`, uploads media to `minio.<domain>`, and
     connects RTC on `rtc.<domain>`
   - Visiting `https://<domain>/_gate/logout` destroys the session and re-denies
     all five hosts
   - If another demo is running, verify this session does **not** unlock the other
     demo's domain

## Rollback

Stop only that deployment's gate project:

```sh
docker compose -p <stack>-gate --env-file instances/<stack>/.env -f docker-compose.gate.yml down
```

Do not run `down -v` on the main demo stack. Record sanitized receipts in
`whitelabel-demo/OPS-LOG.md`.
