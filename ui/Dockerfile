# Mirrored to our GHCR namespace (ghcr-mirror.yml) — see e2e/mirror-images.json.
FROM ghcr.io/jacoby149/base-bun:1-alpine AS dev

WORKDIR /ui

COPY ui/package.json ui/bun.lock ./
COPY sdk/package.json /sdk/package.json
COPY sdk/dist/ /sdk/dist/
COPY marketing/shared/telemetry/ /marketing/shared/telemetry/
COPY marketing/shared/appearance/ /marketing/shared/appearance/
RUN bun install --frozen-lockfile

COPY ui/index.html ui/tsconfig.json ui/vite.config.js ./
COPY ui/public/ public/
COPY ui/src/ src/

EXPOSE 80

FROM dev AS build

# Backend origins baked into the bundle at build time (fixes the
# staging-ships-wrong-API bug — see ubuntu-deployment/AGENT-OPS.md §4.1
# and .context/laneE-ui-build-args.md). Unset ARGs become empty strings,
# which config.ts/env.ts treat as falsy and fall back to the
# api.web10.app/auth.web10.app/rtc.web10.app production defaults, so
# omitting them is safe for a prod build. VITE_* aliases are accepted
# too (vite.config.js envPrefix allows both).
ARG REACT_APP_AUTH_ORIGIN
ARG REACT_APP_API_ORIGIN
ARG REACT_APP_RTC_ORIGIN
ARG REACT_APP_DEFAULT_API
ARG REACT_APP_GATE_CREDENTIALS
ENV REACT_APP_AUTH_ORIGIN=${REACT_APP_AUTH_ORIGIN} \
    REACT_APP_API_ORIGIN=${REACT_APP_API_ORIGIN} \
    REACT_APP_RTC_ORIGIN=${REACT_APP_RTC_ORIGIN} \
    REACT_APP_DEFAULT_API=${REACT_APP_DEFAULT_API} \
    REACT_APP_GATE_CREDENTIALS=${REACT_APP_GATE_CREDENTIALS}

RUN bun run build

# Normalize dist file modes in the BUILD stage (the final stage is
# distroless — no shell — so this must happen before the COPY, which
# preserves modes). A private build umask would otherwise leave static
# files owner-only and the server 403s them.
RUN find dist -type d -exec chmod 0755 {} + && \
    find dist -type f -exec chmod 0644 {} +

FROM ghcr.io/jacoby149/base-static-web-server:latest

WORKDIR /ui

ENV SERVER_DIRECTORY_LISTING false

COPY --from=build /ui/dist /ui/public

EXPOSE 80
