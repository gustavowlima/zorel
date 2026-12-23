# Zorel on a server (spec 014): the server, its web app, a headless Chromium for the agents' browser, one port and one
# data folder. Run it behind HTTPS (Caddy) or Tailscale; see docs/server.md (the `docker run` there has the options the
# agents' sandbox needs).

# Only the server's dependencies (no desktop or site build tools). All of packages/: the server grows new ones.
FROM oven/bun:1.4.4 AS deps
WORKDIR /app
COPY package.json bun.lock ./
COPY packages packages
COPY apps/server/package.json apps/server/
RUN bun install --production --filter ./apps/server

FROM oven/bun:1.4.4 AS web
WORKDIR /app
COPY package.json bun.lock tsconfig.base.json ./
COPY packages packages
COPY apps/web apps/web
RUN bun install --filter ./apps/web && bun run build:web

FROM oven/bun:1.4.4
WORKDIR /app
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
# git for the projects' history; bubblewrap and socat for the agents' sandbox; iproute2 (ss) to find the port a
# preview or a chat's server listens on; Xvfb, xdotool, and FFmpeg for the manual Meet sign-in.
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates bubblewrap socat iproute2 xvfb xdotool ffmpeg && rm -rf /var/lib/apt/lists/*
COPY --from=deps /app ./
COPY apps/server apps/server
COPY --from=web /app/apps/web/dist web
RUN bun apps/server/node_modules/playwright-core/cli.js install --with-deps chromium && rm -rf /var/lib/apt/lists/* \
  && mkdir -p /data && chown bun:bun /data
USER bun
# The release's version (CI passes it), for the admin's update notice.
ARG VERSION=
ENV ZOREL_VERSION=$VERSION
ENV ZOREL_SERVER=1 ZOREL_HOME=/data ZOREL_LISTEN=0.0.0.0:4317 ZOREL_WEB_DIR=/app/web NODE_ENV=production
VOLUME /data
EXPOSE 4317
# ZOREL_PUBLIC_URL is required: the address people open (https://zorel.example.com).
CMD ["bun", "apps/server/src/main.ts"]
