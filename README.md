# Wobble Beach

Beach-Volleyball im Browser. Wird schrittweise von einer Einzeldatei (`legacy/Wobble Beach.html`) in eine modulare TypeScript/Vite-Codebasis überführt. Das Original-Script läuft bis zur vollständigen Extraktion unverändert aus `src/legacy/app.js`.

## Befehle

```
pnpm dev          # Vite Dev-Server
pnpm build        # Produktions-Build nach dist/
pnpm test         # Vitest (Unit-Tests)
pnpm test:visual  # Playwright: legacy vs. neu
pnpm typecheck    # tsc --noEmit
pnpm check        # typecheck + test
```

## Ordnerstruktur (Ziel)

```
index.html                 nur <head>, <canvas>, Mount-Punkte, <script type="module">
src/main.ts                Bootstrap in fester Reihenfolge
src/config/                Konstanten, Schwierigkeit, Regeln
src/sim/                   deterministische Simulation (Blob, Ball, Kollision, Regeln, Match, Bot)
src/game/                  AppState, Session, Loop, Effekt-Brücke
src/audio/                 AudioContext, SFX
src/fx/                    Partikel, Konfetti, Wolken, Gimmicks
src/render/                Canvas-Rendering (View, Hintergrund, Netz, Blob, Ball, HUD, Text)
src/input/                 Tastatur, Zeiger, Touch-Sticks, Geräte
src/data/                  Farben, Namen, Sprüche, Länder, Erfolge
src/profile/               Profilmodell, Erfolge, Statistik
src/tournament/            Turniermodell, Bracket, Records
src/storage/               Repository-Interface, localStorage, Memory, Migrationen
src/ui/                    Router, Tastaturnavigation, Komponenten, Screens
src/styles/                CSS (1:1 aus dem Original, nur geschnitten)
tests/unit/                Sim, Regeln, Bot, Bracket, Erfolge, Storage, Migrationen
tests/visual/              Playwright: legacy vs. neu
legacy/Wobble Beach.html   Originaldatei (Referenz)
```

## Doku

- Design-Spec: [docs/superpowers/specs/2026-11-01-modular-refactor-design.md](docs/superpowers/specs/2026-11-01-modular-refactor-design.md)
- Plan: [docs/superpowers/plans/2026-11-01-modular-refactor.md](docs/superpowers/plans/2026-11-01-modular-refactor.md)
- Entscheidungen: [DECISION-LOG.md](DECISION-LOG.md)
