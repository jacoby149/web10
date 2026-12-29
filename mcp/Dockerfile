# Built from the repo root: the tools reuse Drive's, Ink's and the SDK's source.
FROM ghcr.io/jacoby149/base-bun:1-alpine
WORKDIR /web10/mcp
COPY mcp/package.json mcp/bun.lock ./
RUN bun install --frozen-lockfile --production
COPY sdk/src ../sdk/src
COPY appathon/drive/src ../appathon/drive/src
COPY appathon/ink/src ../appathon/ink/src
COPY mcp/src ./src
RUN chmod -R a+rX /web10/sdk/src /web10/appathon/drive/src /web10/appathon/ink/src /web10/mcp/src
USER bun
EXPOSE 8090
CMD ["bun", "run", "src/server.ts"]
