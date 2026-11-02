# Build-Kontext: Repo-Root (docker compose setzt context: ..). Der Server braucht src/ des Clients,
# weil @wobble/shared die Codecs aus src/storage re-exportiert.
FROM node:22-alpine
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/server/package.json packages/server/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter @wobble/server...
COPY src src
COPY packages packages
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
RUN mkdir -p /var/lib/wobble-deletions && chown node:node /var/lib/wobble-deletions
EXPOSE 3000
USER node
WORKDIR /app/packages/server
# Migrationen laufen beim Start (main.ts).
CMD ["pnpm", "start"]
