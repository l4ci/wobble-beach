# Wobble Beach

Beach-Volleyball im Browser. TypeScript + Vite, pnpm 11. Refactor aus `legacy/Wobble Beach.html` ist abgeschlossen; `legacy/` ist eingefroren (nie ändern) und dient nur noch als Quelle der Golden-Fixtures (`pnpm gen:golden`).

## Befehle

```
pnpm dev          # Vite Dev-Server
pnpm build        # Produktions-Build nach dist/ (ohne Debug-Hook)
pnpm build:test   # wie build, mit `?wbdebug=1`-Hook für die Suites (auch build:cloud:test); Produktion setzt WB_DEBUG_HOOK nie
pnpm typecheck    # tsc --noEmit
pnpm test         # Vitest (Unit-Tests, inkl. Architektur-Test)
pnpm test:coverage  # Coverage je Verzeichnis für storage, net, sim, profile; Untergrenze für storage (nicht in check; Server: pnpm -F @wobble/server test:coverage)
pnpm test:visual  # build + Playwright: 302 Pixel-Szenarien (darunter 16 `crop-*`-Ausschnitte für kleine Icon-Flächen, siehe tests/visual/README.md) gegen gespeicherte Referenzbilder + Verhaltens-Specs
pnpm test:visual:refs  # Referenzbilder neu erzeugen (nur nach gewollter Optik-Änderung, eigener Commit)
pnpm test:engines # Sim-Harness: Prüfsummen in chromium, webkit und Node vergleichen; Online-App-Specs brauchen `pnpm build:test && pnpm build:cloud:test`
pnpm lint         # ESLint (typescript-eslint): floating promises, `any` ohne `// legacy:`-Kommentar, `.only` in Tests; keine Formatregeln
pnpm check        # typecheck + lint + test + build
pnpm test:assets  # node --test: Asset-Skripte und Teilbilder (nacheinander, teilen Port 5199)
pnpm test:deploy  # Produktions-Caddyfile gegen gebautes `dist` (Sprachpfade, Redirect, Cache-Header, Preview-Weiterleitung; braucht Caddy oder Docker, `pnpm test:deploy:build` baut selbst) und Gegenprobe mit beschädigtem Caddyfile
pnpm test:suites  # check:ui-library, test:ui-library, test:accounts, test:assets, test:deploy:build; nach test:visual und test:engines, eigene Ports und Build-Ordner
pnpm gate         # ganzes Gate in einem Lauf: baut dist und dist-cloud einmal, unabhängige Schritte parallel (--jobs N, --serial, --plan); Protokolle in tests/visual/__out__/gate
pnpm gate:changed # wie gate, aber nur die Schritte, die die geänderten Pfade betreffen (Regeln in scripts/gate-lib.mjs; unbekannter Pfad: alles; --base REF)
pnpm gate:history # Auswertung von gate-history.jsonl (jeder Gate-Lauf hängt eine Zeile an, in `$(rota git tmp-dir)`; Abschnitt „drift“: nicht erneuerte Pixel-Abweichungen mit erstem..letztem Datum): rote Quote, Laufzeit, rote Schritte, fehlgeschlagene Tests nach Häufigkeit, Flake-Signal bei gleichem HEAD (--since DATUM, --json)
pnpm asset:sheet <teil-id> [--out f.png]  # Kontaktbogen + Passform-Prüfung eines Cosmetic-Teils (Skill new-cosmetic)
pnpm gen:golden   # Golden-Fixtures aus instrumentierter Legacy-Kopie neu erzeugen
```

## Verifikation

Jede Änderung läuft durch `pnpm check && pnpm test:visual && pnpm test:engines && pnpm test:suites`; `pnpm gate` führt dieselben Schritte aus, mit gemeinsamem Build und parallel (Zahl der Tests je Schritt steht in der Zusammenfassung). Ausnahme im Merge-Gate von rota (Versuch seit 2026-11-20, `rota change classify <branch>` zeigt die Stufe): reine Doku-Änderungen laufen durch `test.docs`; kleine Änderungen (unter 400 Zeilen, kein Pfad aus `change.riskyPaths`: Referenzbilder, Migrationen, `deploy/`, `src/sim/`, `packages/shared/`, Lockfile, Gate-Skripte) laufen durch `pnpm check && pnpm check:ui-library` ohne Browser-Suites. Dafür läuft das ganze Gate (`pnpm gate`, nie `gate:changed`) auf `main` am Ende jeder Runde und vor jedem Release; jeder dort gefundene Fehler wird als durchgerutscht gezählt. Läuft ein Gate, ist Port 4173 belegt (`PORT=<freier Block aus 27 Ports> pnpm gate` weicht aus). Die visuelle Toleranz (0.001) wird nicht erhöht. Das Gate meldet Drift (Cluster über 2 Pixel innerhalb der Toleranz) ohne Fehlschlag; Drift wird gesammelt am Rundenende nach dem Look in einem Rutsch erneuert (`pnpm visual:drift` listet sie). Weicht ein Szenario ab, ist der Code falsch, nicht der Test. Szenarien mit `compare: 'ref'` vergleichen gegen `tests/visual/__refs__`; Referenzen werden nur in einem eigenen Commit erneuert. Review-Screenshots und Belegbilder nie committen; Bilder im Repository sind nur Referenzbilder in `tests/visual/__refs__` und Katalogbilder in `docs/item-images`.

UI-Pixelregel: Eine Änderung, die Pixel oder die Ausgabe der UI-Library ändern kann, zeigt im PR gezielte Läufe der betroffenen Visual-Szenarien und UI-Library-Specs (`--grep`, nie die ganze Suite) mit Zahlen. Gewollte Pixeländerungen werden in einem eigenen Commit nur mit Bildern erneuert und im PR unter „## Refs renewed“ je mit einer Zeile gelistet. Neue, entfernte oder umklassifizierte Katalog-Fälle ändern ihre eigene Zeile `<id> <Klasse>` in `tests/ui-library/catalog-classification.txt` (geprüft von `tests/ui-library/icon-set.spec.ts`; keine gemeinsame Summe). Erneuerte Referenzen brauchen den Blick des Maintainers vor dem Merge.

## Modulregeln

- Import-Richtung (Details im Architektur-Test `tests/unit/architecture/import-direction.test.ts`, er schlägt bei Verstoß fehl): `config data sim storage tournament profile game` importieren zur Laufzeit nichts aus `render ui audio fx input app` (Ausnahmen stehen im Test). `ui` importiert nie `game`. `render fx audio input` importieren nie `ui` oder `game`. Nur `src/main.ts` importiert `app/`.
- Schichtenordnung (Rangtabelle im selben Test): `i18n` < `config` < `sim` < `data` < `tournament` < `profile` < `storage` < `net` < `game` < `audio` < `fx` < `render` < `input` < `ui` < `app` < `main.ts`. Eine Schicht importiert nur Schichten gleichen oder niedrigeren Rangs; Ausnahmen stehen mit Grund im Test. `net` importiert nur `net`, `sim`, `config` und `@wobble/shared`.
- Der Client importiert den Wire-Vertrag über `@wobble/shared`, `@wobble/shared/protocol` oder `@wobble/shared/text`, nie per relativem Pfad nach `packages/`.
- `sim/`, `storage/`, `tournament/`, `profile/`, `config/`, `data/`, `game/` sind browserfrei: kein `document`, `window`, `localStorage`. `game/loop.ts` darf `requestAnimationFrame`.
- `Math.random`, `new Date`, `setTimeout` u. ä. sind verboten in `src/{config,data,sim,storage,tournament,profile,game}`. Ausnahmen: `sim/rng.ts` (Zufallsquelle), `storage/local-storage-repository.ts` (localStorage), `game/loop.ts` (rAF, performance). Erlaubt in `app/`, `ui/`, `audio/`, `render/`, `fx/`, `input/` (z. B. `new Date().getHours()` in `app/profile-service.ts`). Die Sim zieht Zufall nur über den injizierten `Rng`.
- Engine-abhängige `Math`-Funktionen (`sin`, `hypot`, `pow` u. ä.) nutzt `src/sim` nur über `sim/math.ts`.
- Persistenz über `SaveRepository` (`storage/`); Replays über den separaten `ReplayStore`. Validierung und Migration liegen in den Codecs.
- `any` nur mit Kommentar `// legacy:` und Grund.
- Screens in `ui/screens/` bestehen aus Template + Handlern + `render()`. 
- Geteilter Spiel-/Session-Zustand lebt in `game/state.ts` und wird über Live-Getter gelesen. Screen-lokaler Navigationszustand (`profileFrom`, `pfTab`, `pfDirty`, `settingsFrom`, Onboarding-Entwurf) lebt im Screen-Modul.
- `app/` verdrahtet alle Schichten (Host, Persistenz, Profil-Service, Bootstrap).
- Skins und Gesichter sind reine Render-Daten (`render/skins/`); `sim/` kennt sie nicht. Teile dürfen über die Kollisionskreise ragen.

## UI: Library first

- Neue UI und UI-Änderungen zuerst in `tools/ui-library` darstellen und prüfen, bevor sie im Spiel verwendet werden. Bestehende Varianten und Zustände bei Änderungen mitpflegen.
- Spiel und Katalog verwenden dieselbe kanonische Implementierung: Produktions-CSS, Templates, Komponenten-Factories und Renderer. Keine kopierte Beispiel-Implementierung; Fixture-Adapter dürfen nur Kontext und sichere Aktions-Ports bereitstellen.
- Neue Screens/Komponenten auf einen ausführbaren Case mit Zuständen abbilden: Case-Ids und Zustände in `tools/ui-library/cases/<gruppe>.decl.ts` deklarieren, Zuordnungen im `obligations`-Export dieser Datei. `tools/ui-library/obligations.ts` hält nur gemeinsame Helfer, Registry-Listen, Einträge, deren Cases in mehreren Gruppen liegen, und begründete Ausnahmen (geprüft von `tests/unit/ui-library/case-declarations.test.ts`). `pnpm check:ui-library` schlägt bei neuen ungemappten Modulen, Controls oder Zuständen fehl, auch bei reinen Text-Komponenten. Nichtvisuelle Hilfsmodule brauchen eine konkrete begründete Ausnahme.
- Vor Abgabe `pnpm check:ui-library` und `pnpm test:ui-library` ausführen. Der statische Check erkennt fehlende Einträge; die Browser-Tests prüfen die Beispiele. Er beweist weder die zeitliche Reihenfolge der Arbeit noch vollständige visuelle Parität. Ablauf und Grenzen: [docs/ui-library.md](docs/ui-library.md).

## Zeiger

- Entwicklung und Ordnerstruktur: `docs/development.md`
- Verbindliche Import-Regeln: `tests/unit/architecture/import-direction.test.ts` (Modulregeln oben)
- Architektur, bewusste Legacy-Eigenheiten, Test-Harness: `KNOWLEDGE.md`

## Git

- Betreff im Imperativ, höchstens 72 Zeichen; Body erklärt das Warum.
- Pfade explizit stagen, kein `git add .` oder `-A`.
- Kein `Co-Authored-By`-Trailer.
- Kein `--force` auf geteilten Branches.

<!-- rota-skills-start -->
## rota

This project uses rota for backlog tracking, planning, and skill orchestration. State lives in `.rota/` — most content is tracked (backlog, knowledge, decisions, plans, designs, milestones) so it travels with the repo. Only `.rota/status.json`, `.rota/repos.json`, `.rota/config.local.json`, `.rota/handoff/`, `.rota/debug/`, `.rota/review/`, `.rota/qa-runs/`, `.rota/tmp/`, `.rota/verdicts.json`, `.rota/gate-audit.jsonl`, `.rota/ledger.jsonl`, `.rota/flakes.jsonl`, `.rota/bugreports.jsonl`, `.rota/train-cache.json`, `.rota/workers.json`, `.rota/receipts.json`, `.rota/**/knowledge-hits.jsonl*`, `.rota/**/*.proof` (file-mode proof rows), and `.rota/**/*.lock` files are gitignored. Use the skills and `rota` verbs to update tracked content (never edit by hand). Edit canonical sources (`skills/`, `cmd/`, `internal/`, `docs/`, `test/`) for skill changes. Scratch files, extracts and scratch HOMEs go under the project temp root `$(rota git tmp-dir)` (`.rota/tmp/` of the main checkout, gitignored), not `/tmp`.

**Capture & pick** — `/rota-capture` (with `--remove <ID>` to delete items; offers to hand off to `/rota-work`), `/rota-pause`
**Plan & build** — `/rota-brainstorm`, `/rota-plan`, `/rota-spike`, `/rota-work` (no argument reconciles active work and suggests the next item; `--preview` for read-only peek), `/rota-debug`
**Rounds** — `/rota-orchestrate` (run a parallel round as the orchestrator), `/rota-answer` (put pending decisions to the maintainer one by one)
**Review & ship** — `/rota-review`, `/rota-qa` (opt-in gate via `ship.qa`), `/rota-ship` (`--undo` to roll back the last cycle)
**Persist** — `/rota-learn` (durable knowledge; `--term <name>` for glossary), `/rota-decide` (hard boundaries — manual only)
**Vision & maps** — `/rota-vision`, `/rota-refactor`
**Maintenance** — `/rota-release`, `/rota-bugreport` (file rota's own mistakes upstream; nothing is filed without your yes), `/rota-docs` (maintain public docs: scaffold, after-work, restructure), `/rota-init` (suggest config values from the project, confirmed one by one). Setup and upkeep are `rota` verbs: `rota init`, `rota config`, `rota update`, `rota migrate`

Before acting on work that touches a topic listed in `## Project Knowledge`, `## Project Decisions`, or `## Project Vision`, pull only the relevant sections:

- `rota knowledge query <topic>…`
- `rota decisions query <topic>…`
- `rota glossary read <term>…` (terms live as nested-bullet entries under `## Glossary` in `.rota/KNOWLEDGE.md`)
- `rota milestone active` (then `rota backlog ids --milestone <id>` per active milestone)
<!-- rota-skills-end -->

<!-- rota-knowledge-start -->
## Project Knowledge

Durable learnings live in `.rota/KNOWLEDGE.md`. Consult it when work touches these topics:

- Build & Tooling
- Glossary
- Rounds: Gates & review: Reviews
- Rounds: Gates & review: Landing and PR bodies
- Rounds: Gates & review: Gate runs and proof
- Rounds: Orchestration
- UI & CSS: Layout and CSS specificity
- UI & CSS: Text and fonts
- UI & CSS: Help tips, panels and data reads
- Visual Tests: Reference images: Renewing refs
- Visual Tests: Reference images: Tolerance and drift
- Visual Tests: Reference images: Scenario coverage
- Visual Tests: Harness clock & geometry
- Visual Tests: Online & input actions
- Bots and career
- Deploy
- Effects
- Navigation: Focus, keyboard and pad
- Navigation: Screens, Back and history
- Networking: Link and signalling
- Networking: Results and ledger
- Storage & Sync: Quests
- Storage & Sync: Save schema and local writes
- Storage & Sync: Account sync and identity
- Testing: Running the suites
- Testing: Browser spec traps: Timing and load
- Testing: Browser spec traps: Accounts and live harness
- Testing: Browser spec traps: Input and assertions
- Testing: Fixtures & catalog cases: Frame and spec harness: Case registration and checks
- Testing: Fixtures & catalog cases: Frame and spec harness: Frames and measuring
- Testing: Fixtures & catalog cases: Fixture data and content
- Testing: Fixtures & catalog cases: Case setup and DOM doubles
- Match verification

<!-- rota-knowledge-end -->

<!-- rota-vision-start -->
## Project Vision

Active milestones live in `.rota/MILESTONES.md` (detail in the tracking issues (`rota milestone show MNN`)). Tag captured items with their milestone via the `Milestone:` field where applicable.

- **M02** — Leaderboard for ranked online duels (depends: M01)
<!-- rota-vision-end -->

<!-- rota-decisions-start -->
## Project Decisions

Hard boundaries live in `.rota/DECISIONS.md`. Consult them before acting on work that touches these topics:

- _(no decisions yet — run `/rota-decide` to capture a hard boundary)_

<!-- rota-decisions-end -->

<!-- rota-map-start -->
## Project Map

Subsystems live in `.rota/MAP.md` (detail in `.rota/map/<name>.md`). Pull with `rota map query <name>`.

- _(no subsystems yet — write `.rota/map/<name>.md` as you discover subsystems)_
<!-- rota-map-end -->

<!-- rota-qa-start -->
## Project QA

QA strategies live in `.rota/QA.md` (detail in `.rota/qa/<target>.md`). Pull with `rota qa query <target>`. `/rota-qa run` consumes these; the skill never hardcodes runners.

- _(no QA strategy yet — run `/rota-qa first-run` to scaffold)_
<!-- rota-qa-end -->
