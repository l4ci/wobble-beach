# Wobble Beach

Beach-Volleyball im Browser. Läuft als TypeScript/Vite-App. Entstanden aus einer Einzeldatei (`legacy/Wobble Beach.html`), die als Referenz für den visuellen Test erhalten bleibt.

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

## Doku

- Design-Spec: [docs/superpowers/specs/2026-11-01-modular-refactor-design.md](docs/superpowers/specs/2026-11-01-modular-refactor-design.md)
- Plan: [docs/superpowers/plans/2026-11-01-modular-refactor.md](docs/superpowers/plans/2026-11-01-modular-refactor.md)
- Entscheidungen: [DECISION-LOG.md](DECISION-LOG.md)
- Architektur und Eigenheiten: [KNOWLEDGE.md](KNOWLEDGE.md)
- Offene Punkte: [TODO.md](TODO.md)
