# Build context: repo root (docker compose sets context: ..). The server needs the client's src/,
# because @wobble/shared re-exports the codecs from src/storage; esbuild bundles them into dist/.
FROM node:22-alpine@sha256:0e1754758c2df4cfa3e68d59e2e1b7374bb7fd9ea6328eaaacf15cc934af8202 AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/server/package.json packages/server/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter @wobble/server...
COPY src src
COPY packages packages
RUN pnpm --filter @wobble/server build

# Runtime: only production dependencies, the bundled dist/ and the migrations. No client source, no tsx, no test tools.
FROM node:22-alpine@sha256:0e1754758c2df4cfa3e68d59e2e1b7374bb7fd9ea6328eaaacf15cc934af8202
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/server/package.json packages/server/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --prod --filter @wobble/server...
COPY --from=build /app/packages/server/dist packages/server/dist
COPY packages/server/migrations packages/server/migrations
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
RUN mkdir -p /var/lib/wobble-deletions && chown node:node /var/lib/wobble-deletions
EXPOSE 3000
USER node
WORKDIR /app/packages/server
# Release version and commit; Compose passes them through as build arguments (docs/deploy.md). At the end, so they do not invalidate the layer cache.
ARG VERSION=unknown
ARG GIT_SHA=unknown
LABEL org.opencontainers.image.version=$VERSION org.opencontainers.image.revision=$GIT_SHA
# `/healthz` reports the version; the value comes from the same build argument as the label.
ENV APP_VERSION=$VERSION
# Migrations run at startup (main.ts). Run node directly instead of `pnpm start`: before `run`, pnpm 11 checks the
# dependencies and wants to reinstall as soon as a package.json is newer than the (cached) install layer.
# As USER node that fails with EACCES in /app, and the container does not start. Operations scripts: node dist/<name>.mjs.
CMD ["node", "dist/main.mjs"]
