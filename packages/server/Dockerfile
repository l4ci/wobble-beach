# Build-Kontext: Repo-Root (docker compose setzt context: ..). Der Server braucht src/ des Clients,
# weil @wobble/shared die Codecs aus src/storage re-exportiert; esbuild bündelt sie in dist/ ein.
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

# Laufzeit: nur Produktionsabhängigkeiten, das gebündelte dist/ und die Migrationen. Kein Client-Quellcode, kein tsx, keine Testwerkzeuge.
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
# Release-Version und Commit; Compose reicht sie als Build-Argumente durch (docs/deploy.md). Am Ende, damit sie den Layer-Cache nicht entwerten.
ARG VERSION=unknown
ARG GIT_SHA=unknown
LABEL org.opencontainers.image.version=$VERSION org.opencontainers.image.revision=$GIT_SHA
# `/healthz` meldet die Version; der Wert stammt aus demselben Build-Argument wie das Label.
ENV APP_VERSION=$VERSION
# Migrationen laufen beim Start (main.ts). Direkt über node statt `pnpm start`: pnpm 11 prüft vor `run` die
# Abhängigkeiten und will neu installieren, sobald ein package.json jünger ist als die (gecachte) Install-Schicht.
# Als USER node scheitert das mit EACCES in /app, der Container startet nicht. Betriebsskripte: node dist/<name>.mjs.
CMD ["node", "dist/main.mjs"]
