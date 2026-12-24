# Mirrored to our GHCR namespace (ghcr-mirror.yml) — see e2e/mirror-images.json.
FROM ghcr.io/jacoby149/base-bun:1-alpine AS build

# git is needed so build-status.sh can read the live commit SHA + date at
# build time (a fallback for redeploys that don't surface GIT_COMMIT — e.g.
# Portainer's GitOps poll). Alpine's git is ~5MB; it stays in the build
# stage only and never reaches the runtime image.
RUN apk add --no-cache git

# Repo-root context: source lives under marketing/marketing-ui/, but
# CHANGELOG.md + .git sit at the context root so build-status.sh can read
# them (bind-mounted at the status-bake step below — NOT COPYed, because
# Portainer's GitOps checkout strips .git and a hard COPY fails the whole
# stack redeploy).
WORKDIR /app

# Install deps first for cache reuse on a code-only change.
COPY marketing/marketing-ui/package.json marketing/marketing-ui/bun.lock* ./marketing/marketing-ui/
# D74: the shared discover card is a local `file:../shared/discover` dep —
# bun install needs marketing/shared/ in the context (same pattern as the
# sdk/ COPY below). Resolves to /app/marketing/shared/discover.
COPY marketing/shared/ ./marketing/shared/
WORKDIR /app/marketing/marketing-ui
RUN bun install --frozen-lockfile

# Backend origins are baked at build time (vite). Passed per env by
# ubuntu-deployment/docker-compose.ecosystem.yml; empty args fall
# back to the in-code localhost defaults.
ARG VITE_API_URL
ARG VITE_GIT_COMMIT
ARG VITE_AUTH_URL
ARG VITE_SOCIAL_URL
ARG VITE_MARKETING_URL
ARG STATUS_VERSION
ENV VITE_API_URL=$VITE_API_URL \
    VITE_GIT_COMMIT=$VITE_GIT_COMMIT \
    VITE_AUTH_URL=$VITE_AUTH_URL \
    VITE_SOCIAL_URL=$VITE_SOCIAL_URL \
    VITE_MARKETING_URL=$VITE_MARKETING_URL \
    STATUS_VERSION=$STATUS_VERSION

# Copy the marketing-ui source (only) so the build context — now the
# whole repo — does not leak e2e/api/knowledge-base/... into /app.
COPY marketing/marketing-ui/ ./

# Build SDK assets from source, including the demos' optional RTC wrapper.
COPY sdk/package.json sdk/bun.lock sdk/tsconfig.json sdk/vitest.config.ts /app/sdk/
WORKDIR /app/sdk
RUN bun install --frozen-lockfile
COPY sdk/src/ /app/sdk/src/
COPY sdk/*.json sdk/*.ts ./
RUN bun run build:browser
# The mirrored base floats; use the SDK's pinned producer for byte parity.
RUN bunx bun@1.3.14 run build:rtc:browser
WORKDIR /app/marketing/marketing-ui
RUN mkdir -p ./public/docs && cp /app/sdk/dist/browser.js ./public/docs/wapi.js

RUN bun run build

# Baked deployment status page — generated from git info + CHANGELOG at
# build time, so every redeploy refreshes it. STATUS_VERSION is passed as
# a build ARG but build-status.sh also falls back to reading the
# top-of-CHANGELOG line when it's absent (e.g. a GitOps poll). The build
# context is bind-mounted (BuildKit) instead of COPYed so a context
# without .git — Portainer's GitOps checkout deletes it — still builds:
# the script then bakes the version from CHANGELOG.md and leaves the
# commit unknown. safe.directory covers bind-mount ownership mismatches.
COPY marketing/marketing-ui/build-status.sh /usr/local/bin/build-status.sh
RUN --mount=type=bind,source=.,target=/repo \
    chmod +x /usr/local/bin/build-status.sh && \
    git config --global --add safe.directory '*' && \
    STATUS_REPO_ROOT=/repo /usr/local/bin/build-status.sh

# Vite copies public asset modes from the build checkout. A private umask
# can leave those files readable only by root after COPY into nginx.
RUN find dist -type d -exec chmod 0755 {} + && \
    find dist -type f -exec chmod 0644 {} +

FROM ghcr.io/jacoby149/base-nginx:alpine
COPY --from=build /app/marketing/marketing-ui/dist /usr/share/nginx/html
COPY marketing/marketing-ui/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
