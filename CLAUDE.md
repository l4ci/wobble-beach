# Wobble Beach

Beach-Volleyball im Browser. TypeScript + Vite, pnpm 11. Refactor aus `legacy/Wobble Beach.html` ist abgeschlossen; `legacy/` ist eingefroren (nie ändern) und dient als Referenz des visuellen Tests.

## Befehle

```
pnpm dev          # Vite Dev-Server
pnpm build        # Produktions-Build nach dist/
pnpm typecheck    # tsc --noEmit
pnpm test         # Vitest (Unit-Tests, inkl. Architektur-Test)
pnpm test:visual  # build + Playwright: 28 Pixel-Szenarien (je Szenario gegen Legacy oder gespeicherte Referenzbilder) + Smoke-Spec
pnpm test:visual:refs  # Referenzbilder neu erzeugen (nur nach gewollter Optik-Änderung, eigener Commit)
pnpm test:engines # Sim-Harness: Prüfsummen in chromium, webkit und Node vergleichen
pnpm check        # typecheck + test + build
pnpm gen:golden   # Golden-Fixtures aus instrumentierter Legacy-Kopie neu erzeugen
```

## Verifikation

Jede Änderung läuft durch `pnpm check && pnpm test:visual && pnpm test:engines`. Die visuelle Toleranz (0.001) wird nicht erhöht. Weicht ein Szenario ab, ist der Code falsch, nicht der Test. Szenarien mit `compare: 'ref'` vergleichen gegen `tests/visual/__refs__`; Referenzen werden nur in einem eigenen Commit erneuert.

## Modulregeln

- Import-Richtung (Details im Architektur-Test `tests/unit/architecture/import-direction.test.ts`, er schlägt bei Verstoß fehl): `config data sim storage tournament profile game` importieren zur Laufzeit nichts aus `render ui audio fx input app` (Ausnahmen stehen im Test). `ui` importiert nie `game`. `render fx audio input` importieren nie `ui` oder `game`. Nur `src/main.ts` importiert `app/`.
- `sim/`, `storage/`, `tournament/`, `profile/`, `config/`, `data/`, `game/` sind browserfrei: kein `document`, `window`, `localStorage`. `game/loop.ts` darf `requestAnimationFrame`.
- `Math.random`, `new Date`, `setTimeout` u. ä. sind verboten in `src/{config,data,sim,storage,tournament,profile,game}`. Ausnahmen: `sim/rng.ts` (Zufallsquelle), `storage/local-storage-repository.ts` (localStorage), `game/loop.ts` (rAF, performance). Erlaubt in `app/`, `ui/`, `audio/`, `render/`, `fx/`, `input/` (z. B. `new Date().getHours()` in `app/profile-service.ts`). Die Sim zieht Zufall nur über den injizierten `Rng`.
- Engine-abhängige `Math`-Funktionen (`sin`, `hypot`, `pow` u. ä.) nutzt `src/sim` nur über `sim/math.ts`.
- Persistenz nur über `SaveRepository` (`storage/`); Validierung und Migration liegen in den Codecs.
- `any` nur mit Kommentar `// legacy:` und Grund.
- Screens in `ui/screens/` bestehen aus Template + Handlern + `render()`. 
- Geteilter Spiel-/Session-Zustand lebt in `game/state.ts` und wird über Live-Getter gelesen. Screen-lokaler Navigationszustand (`profileFrom`, `pfTab`, `pfDirty`, `settingsFrom`, Onboarding-Entwurf) lebt im Screen-Modul (D28 in `DECISION-LOG.md`).
- `app/` verdrahtet alle Schichten (Host, Persistenz, Profil-Service, Bootstrap).
- Skins und Gesichter sind reine Render-Daten (`render/skins/`); `sim/` kennt sie nicht. Teile dürfen über die Kollisionskreise ragen.

## Zeiger

- Spec: `docs/superpowers/specs/2026-11-01-modular-refactor-design.md`
- Plan: `docs/superpowers/plans/2026-11-01-modular-refactor.md`
- Entscheidungen (D01–D32, noch nicht vom User bestätigt): `DECISION-LOG.md`
- Architektur, bewusste Legacy-Eigenheiten, Test-Harness: `KNOWLEDGE.md`
- Offene Punkte: `TODO.md`

## Git

- Betreff im Imperativ, höchstens 72 Zeichen; Body erklärt das Warum.
- Pfade explizit stagen, kein `git add .` oder `-A`.
- Kein `Co-Authored-By`-Trailer.
- Kein `--force` auf geteilten Branches.

@AGENTS.md
