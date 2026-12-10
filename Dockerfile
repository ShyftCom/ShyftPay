# syntax=docker/dockerfile:1.7
# Multi-stage, non-root, read-only-friendly image. NOT built in the authoring environment (no Docker there): CI builds and scans it.
ARG NODE=node:22-bookworm-slim

FROM ${NODE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS build
ENV NEXT_TELEMETRY_DISABLED=1
COPY . .
RUN npm run build

# One-shot job image: applies the schema and (optionally) the least-privilege role grants. Run it before starting a new app version.
FROM deps AS migrate
COPY src ./src
COPY scripts ./scripts
COPY tsconfig.json ./
USER node
CMD ["npx", "tsx", "scripts/migrate.ts"]

FROM ${NODE} AS app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
# Patch OS packages the base tag lags behind on, and drop npm/corepack/yarn: the server only runs `node server.js`.
RUN apt-get update && apt-get upgrade -y && rm -rf /var/lib/apt/lists/* \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
RUN mkdir -p /data/uploads && chown node:node /data/uploads
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
