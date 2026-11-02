# Wobble Beach

Beach-Volleyball im Browser. Läuft als TypeScript/Vite-App. Entstanden aus einer Einzeldatei (`legacy/Wobble Beach.html`), die als Referenz für den visuellen Test erhalten bleibt.

Dieses Repo ist die Quelle für **[wobble-beach.fun](https://wobble-beach.fun)**. Gebaut wird es mit [rota](https://github.com/l4ci/rota): Backlog, Planung und Umsetzung laufen über rota-Skills und parallele Worker, der Zustand liegt in `.rota/`.

## Befehle

```
pnpm dev          # Vite Dev-Server
pnpm build        # Produktions-Build nach dist/
pnpm test         # Vitest (Unit-Tests)
pnpm test:visual  # Playwright: 23 Pixel-Szenarien (Legacy oder Referenzbilder) + Smoke-Spec
pnpm test:visual:refs  # Referenzbilder neu erzeugen (eigener Commit)
pnpm typecheck    # tsc --noEmit
pnpm check        # typecheck + test + build
pnpm gen:golden   # Golden-Fixtures neu erzeugen
```

## Ordnerstruktur

```
index.html                 <head>, <canvas>, Mount-Punkte, <script type="module">
src/main.ts                Einstiegspunkt, ruft app/ auf
src/config/                Konstanten, Schwierigkeit, Regeln
src/data/                  Farben, Namen, Sprüche, Länder, Erfolge
src/sim/                   deterministische Simulation (Blob, Ball, Kollision, Regeln, Match, Bot)
src/storage/               SaveRepository, localStorage, Memory, Codecs (Migration und Normalisierung liegen in `*-codec.ts`, es gibt kein eigenes Migrationsmodul)
src/tournament/            Turniermodell, Bracket, Records
src/profile/               Profilmodell, Erfolge, Statistik
src/audio/                 AudioContext, SFX
src/fx/                    Partikel, Konfetti, Wolken, Gimmicks
src/render/                Canvas-Rendering (View, Hintergrund, Netz, Blob, Ball, HUD, Text)
src/input/                 Tastatur, Zeiger, Touch-Sticks, Geräte
src/ui/                    Router, Tastaturnavigation, Komponenten, Screens
src/game/                  App-Zustand, Session, Loop, Effekt-Brücke
src/app/                   Verdrahtung und Bootstrap
src/styles/                CSS, aus dem Original geschnitten
tests/unit/                Vitest: Sim, Regeln, Bot, Storage, UI, Architektur
tests/visual/              Playwright: Pixel-Vergleich legacy vs. build, Smoke-Spec
tests/fixtures/            Golden-Fixtures und Skripte zu ihrer Erzeugung
legacy/                    Originaldatei (eingefroren, Referenz)
```

## Deploy

Client, API und Postgres per Docker Compose. `web` (Caddy) liefert `dist/` und leitet `/api/*` ohne Präfix an `api` (Fastify, `packages/server`), `db` ist Postgres 16. Der Client sichert Profile, Statistik und Streaks nur in die Cloud, wenn er mit `VITE_API_ORIGIN` gebaut wurde (Compose setzt `/api`, Build-Argument `API_ORIGIN`). Migrationen laufen beim Start von `api`. Prüfen: `curl -X POST https://<domain>/api/devices` antwortet mit 201.

Edge-Modus (Host mit eigenem Edge-Caddy, z. B. eve): die server-lokale Compose veröffentlicht `web` und `api` nur auf Loopback (`127.0.0.1:8092`, `127.0.0.1:8093:3000`), der Edge-Caddy leitet `/api/*` ohne Präfix an `8093`; `api` braucht `TRUST_PROXY=1`.

Voraussetzungen auf dem VPS: Docker mit Compose-Plugin, `git`, Ports 80/443 (TCP, 443 auch UDP) frei, DNS-A/AAAA-Eintrag der Domain zeigt auf den VPS.

Ersteinrichtung:

```
git clone <repo-url> wobble-beach && cd wobble-beach
cp deploy/.env.example deploy/.env      # SITE_ADDRESS und POSTGRES_PASSWORD eintragen
docker compose -f deploy/docker-compose.yml up -d --build
```

Ohne `deploy/.env` (oder ohne `SITE_ADDRESS`) läuft der Stack auf `http://localhost` ohne TLS, zum lokalen Testen.

Update:

```
git pull && docker compose -f deploy/docker-compose.yml up -d --build
```

Rollback per Tag: vor dem Update `git tag deploy-<datum>` setzen. Zurück mit `git checkout deploy-<datum>` und erneutem `docker compose -f deploy/docker-compose.yml up -d --build`. Vor dem nächsten Update mit `git checkout main` zurück auf den Branch wechseln, sonst scheitert `git pull` am losgelösten HEAD. Zertifikate liegen im Volume `caddy_data` und überstehen Rebuilds.

## Doku

- Design-Spec: [docs/superpowers/specs/2026-11-01-modular-refactor-design.md](docs/superpowers/specs/2026-11-01-modular-refactor-design.md)
- Plan: [docs/superpowers/plans/2026-11-01-modular-refactor.md](docs/superpowers/plans/2026-11-01-modular-refactor.md)
- Entscheidungen: [DECISION-LOG.md](DECISION-LOG.md)
- Spielmechanik (generiert, `pnpm gen:docs`): [docs/mechanics/](docs/mechanics/)
- Architektur und Eigenheiten: [KNOWLEDGE.md](KNOWLEDGE.md)
- Offene Punkte: [GitHub-Issues](https://github.com/l4ci/wobble-beach/issues)
