# Wobble Beach

Browser beach volleyball. TypeScript + Vite, pnpm 11. `legacy/` holds the original single-file game: frozen (never edit), it only sources golden fixtures (`pnpm gen:golden`).

## Commands

```
pnpm dev          # Vite dev server
pnpm ui:library   # browse UI cases, Assets and Sounds
pnpm check:ui-library  # check UI mappings, case classifications and sound coverage
pnpm test:ui-library   # exercise the catalog in browsers
pnpm build        # production build to dist/ (no debug hook)
pnpm build:test   # build + `?wbdebug=1` hook for suites (also build:cloud:test); production never sets WB_DEBUG_HOOK
pnpm typecheck    # tsc --noEmit
pnpm test         # Vitest unit tests, incl. architecture test
pnpm test:coverage  # per-dir coverage: storage, net, sim, profile; floor for storage (not in check; server: pnpm -F @wobble/server test:coverage)
pnpm test:visual  # build + Playwright: pixel scenarios incl. `crop-*` small-icon crops vs refs + behaviour specs (counts in tests/visual/README.md)
pnpm test:visual:refs  # regenerate refs (intended look change only, own commit)
pnpm test:engines # sim harness: checksums compared in chromium, webkit, Node; online app specs need `pnpm build:test && pnpm build:cloud:test`
pnpm lint         # ESLint (typescript-eslint): floating promises, `any` without `// legacy:` comment, `.only` in tests; no format rules
pnpm check        # typecheck, lint, licences, generated-file checks, check:ui-library, test, production build with size limit (`check:size`, not in `dist`), server typecheck + test, check:int
pnpm test:assets  # node --test, 4 files at a time: asset scripts and part images (12 ports from `ROTA_PORT_BASE`, default 5199)
pnpm test:deploy  # production Caddyfile vs built `dist` (language paths, redirect, cache headers, preview forwarding; needs Caddy or Docker, `pnpm test:deploy:build` builds first) + broken-Caddyfile counter-check, backup script test, third-party notices, edge redirects
pnpm test:suites  # check:ui-library, test:ui-library, test:accounts, test:assets, test:deploy:build; after test:visual and test:engines, own ports and build dirs
pnpm gate         # full gate: builds dist and dist-cloud once, independent steps parallel (--jobs N, --serial: shortest steps first, --remote: a part on a second machine, see `docs/development.md`, --plan); logs in tests/visual/__out__/gate
pnpm gate:changed # gate, only steps hit by changed paths (rules in scripts/gate-lib.mjs; unknown path: all; --base REF)
pnpm gate:history # report on gate-history.jsonl (one line per gate run, in `$(rota git tmp-dir)`; "drift" section: unrenewed pixel diffs, first..last date): red rate, duration, red steps, failed tests by count, flake signal at same HEAD (--since DATE, --json)
node scripts/affected-specs.mjs [--base REF] [--run] [--json] [files]  # specs the change touches: names (selector, text, key, count), importers of a changed test helper, loaders of a removed file, source folder map (`PATH_RULES`: saving, sync, online, server, part images, deploy); --run runs them in full
pnpm asset:sheet <part-id> [--out f.png]  # contact sheet + fit check of a cosmetic part (skill new-cosmetic)
pnpm gen:golden   # regenerate golden fixtures from instrumented legacy copy
pnpm gen:part-files  # regenerate src/render/skins/part-files.ts (part id -> file) after adding, renaming or removing a skin part
pnpm gen:home-css  # regenerate src/styles/screens/home-gives-way.css after a change of the table in src/ui/home-arrangement.ts (what gives way on the home screen)
```

## Verification

Each change passes `pnpm check && pnpm test:visual && pnpm test:engines && pnpm test:suites`; `pnpm gate` runs the same steps (summary: tests per step). Exception in rota's merge gate (`rota change classify <branch>` shows the tier): docs-only changes run `test.docs`; small changes (under 1000 lines, no `change.riskyPaths` path: `tests/visual/__refs__/**`, `packages/server/migrations/**`, `packages/server/src/**`, `deploy/**`, `src/sim/**`, `src/net/**`, `packages/shared/**`, `pnpm-lock.yaml`, `scripts/gate*`, `scripts/affected-specs*`; every path `scripts/gate-lib.mjs` sends to `engines` or `visual` must be one or its rule must give a `small:` reason, and a small path without a rule must select a spec, checked by `tests/unit/scripts/gate-lib.test.ts`) run `pnpm check && node scripts/affected-specs.mjs --run`: the spec files `affected-specs` selects, in full, no other browser suite. Since 29 December 2026 each reviewed PR merges alone and without the full gate (`rota worker gate <PR> --no-verify`, orchestrator only): the proof is `pnpm check` plus every affected spec file in full in Chromium at the final head, counts in the PR. Only a fault that shows in WebKit alone also gets a targeted WebKit run. In return, `main` is fully gated with WebKit once a day, at every round end and before every release or deployment (`rota round verify-base`); after a red full gate, only the failed tests and the affected spec files run again. A red run on `main` is repaired before the next release. When the tree of `main` equals the tree of the last green full-tier merge gate or train (`rota worker verified` prints that tree), that run is the proof and no extra run is needed. Otherwise the full gate (`pnpm gate`, never `gate:changed`) runs on `main`. Each failure there counts as an escape. A running gate holds port 4173 (`PORT=<free block of 28 ports> pnpm gate` avoids it). Never raise the visual tolerance (0.001). The gate reports drift (clusters over 2 pixels within tolerance) without failing; drift is renewed in one batch at round end (`pnpm visual:drift` lists it). On a scenario diff, the code is wrong, not the test. `compare: 'ref'` scenarios compare against `tests/visual/__refs__`. Never commit review screenshots or proof images; repo images are only refs in `tests/visual/__refs__` and catalog images in `docs/item-images`.

Spec rule: a PR that changes a selector, a visible text or a count runs each spec file that names it, in full, before review (`node scripts/affected-specs.mjs --run`).

Browser load rule: a Playwright run uses 2 parallel tests unless `PW_WORKERS` says otherwise, and all worktrees share a limit of 4 browser workers at once (`WB_BROWSER_WORKERS`; a run over it waits and names the holders on stderr; a train keeps 2 for its whole run). Details: `docs/development.md`.

Bot rule: a change to the game mechanics in `src/sim` or to the bots runs the bot strength tests, which the default run skips: `BOT_STRENGTH=1 pnpm exec vitest run tests/unit/sim/bot-strength` (6,000 seeded matches, each level must win 45 to 55 %; two against two by side and by level).

UI pixel rule: a change that can alter pixels or UI-library output shows in the PR targeted runs of affected visual scenarios and UI-library specs (`--grep`, never the whole suite) with counts. Intended pixel changes get their own images-only commit, one line each under "## Refs renewed" in the PR. New, removed or reclassified catalog cases change their own `<id> <class>` line in `tests/ui-library/catalog-classification.txt` (checked by `pnpm check:ui-library`; no shared total). The orchestrator checks renewed refs in the review; they need no look of the maintainer.

## Module rules

- Import direction (architecture test `tests/unit/architecture/import-direction.test.ts` fails on violation): `config data sim storage tournament profile game i18n` import nothing at runtime from `render ui audio fx input app` (no exceptions). `ui` never imports `game`. `render fx audio input` never import `ui` or `game`. Only `src/main.ts` imports `app/`.
- Layer order (rank table in the same test): `i18n` < `config` < `sim` < `data` < `tournament` < `profile` < `storage` < `net` < `game` < `audio` < `fx` < `render` < `input` < `ui` < `app` < `main.ts`. A layer imports only equal or lower ranks; exceptions with reasons are in the test. `net` imports only `net`, `sim`, `config` and `@wobble/shared`.
- The client imports the wire contract via `@wobble/shared` or a `@wobble/shared/<subpath>` export (`protocol`, `text`, `languages`, `match`), never by relative path into `packages/`.
- `sim/`, `storage/`, `tournament/`, `profile/`, `config/`, `data/`, `game/` are browser-free: no `document`, `window`, `localStorage`. `game/loop.ts` may use `requestAnimationFrame`.
- `Math.random`, `new Date`, `setTimeout` etc. are banned in `src/{config,data,sim,storage,tournament,profile,game}`. Exceptions: `sim/rng.ts` (random source), `storage/local-storage-repository.ts` (localStorage), `game/loop.ts` (rAF, performance). The sim draws randomness only from the injected `Rng`.
- `src/sim` uses engine-dependent `Math` functions (`sin`, `hypot`, `pow` etc.) only via `sim/math.ts`.
- Persistence via `SaveRepository` (`storage/`); replays via the separate `ReplayStore`. Validation and migration live in the codecs.
- `any` only with a `// legacy:` comment and reason.
- Screens in `ui/screens/` are template + handlers + `render()`.
- Shared game/session state lives in `game/state.ts`, read via live getters. Screen-local navigation state (`profileFrom`, `pfTab`, `pfDirty`, `settingsFrom`, onboarding draft) lives in the screen module.
- `app/` wires all layers (host, persistence, profile service, bootstrap).
- Skins and faces are pure render data (`render/skins/`); unknown to `sim/`. Parts may extend past the collision circles.

## UI: Library first

- Run `pnpm ui:library` and show new or changed UI, artwork and audio in the library before game use. Keep existing variants and states current.
- Game and catalog share one canonical implementation: production CSS, templates, component factories, renderers. No copied sample implementation; fixture adapters only supply context and safe action ports.
- Map new screens/components to a runnable case with states: declare case ids and states in `tools/ui-library/cases/<group>.decl.ts`, mappings in that file's `obligations` export. `tools/ui-library/obligations.ts` holds only shared helpers, registry lists, cross-group entries, and justified exceptions (checked by `tests/unit/ui-library/case-declarations.test.ts`). `pnpm check:ui-library` fails on new unmapped modules, controls or states, even text-only components. Non-visual helper modules need a concrete justified exception.
- For artwork, update the production registry and check the matching gallery under **Assets** by stable ID. Items and skins, sets, career outfits, colors and balls populate from live data. Check the owning screen too. Add a runnable case and a registry parity test for a new asset family.
- For audio, keep `tools/ui-library/sound-catalog.ts` in sync with the game. Give every playable sound a stable code, trigger description, covered exports and production playback function. Check **Assets → Sounds and music** and the relevant sequence. Run `pnpm test tests/unit/ui-library/sound-catalog.test.ts` for export and sequence coverage.
- Before handoff, run `pnpm check:ui-library` and `pnpm test:ui-library`. The static check proves neither work order nor full visual parity; browser tests check the examples. Workflow and limits: [docs/ui-library.md](docs/ui-library.md).

## Production domain and Eve

- Public origin (`PUBLIC_ORIGIN`): `https://wobble-beach.gg`. The Eve edge snippet redirects `www.wobble-beach.gg` to it.
- SSH: `eve`. Deployment: `/srv/wobble-beach/repo/deploy/docker-compose.yml`, private env: `deploy/.env` (mode 600).
- Edge Caddy: container `edge-caddy`, Wobble snippet `/etc/caddy/wobble-beach.fun.caddy`; same historic file name for the repo template. The host imports it from a shared Caddyfile owned by another project. Change only the Wobble snippet, validate the full config, reload Caddy. Exceptions outside the snippet: `docs/deploy.md` (#1401).
- Web/API stay on loopback `8092`/`8093`. `/api/*` goes to the API, prefix stripped; WebSocket upgrades use the same proxy.
- Resend sender `Wobble Beach <login@wobble-beach.gg>`. The sending key is limited to `wobble-beach.gg`; a new sending domain needs Resend verification and must be added to the key. SMTP on Eve: port 587, mandatory STARTTLS.
- Never print or commit secrets; never print expanded compose config. Apply env changes by recreating the affected container.
- Never re-initialise the existing deletion journal.
- Operations and checks: `docs/deploy.md`, `docs/accounts.md`, `docs/account-operations.md`.

## Pointers

- Development and folder layout: `docs/development.md`
- Architecture, decisions, intended legacy quirks, test harness: `docs/architecture.md`

## Git

- Imperative subject, max 72 chars; body explains why.
- Stage explicit paths, no `git add .` or `-A`.
- No `Co-Authored-By` trailer.
- No `--force` on shared branches.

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

- Build & Tooling: Generated files and builds
- Build & Tooling: Lint, types and module resolution
- Build & Tooling: Worktrees, ports and environment
- Glossary
- Rounds: Gates & review: Reviews
- Rounds: Gates & review: Landing and PR bodies
- Rounds: Gates & review: Gate runs and proof
- Rounds: Orchestration: Planning and assignment
- Rounds: Orchestration: Worker relays and panes
- Rounds: Orchestration: Landing, wind-down and waits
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
- Storage & Sync: Account sync and identity: Server stores and routes
- Storage & Sync: Account sync and identity: Account tests
- Storage & Sync: Account sync and identity: Client identity and cloud
- Testing: Running the suites: Targeted runs and coverage
- Testing: Running the suites: Ports, builds and leftover processes
- Testing: Running the suites: Test code, databases and flakes
- Testing: Browser spec traps: Timing and load: Boot, clocks and load
- Testing: Browser spec traps: Timing and load: Animations and focus
- Testing: Browser spec traps: Accounts and live harness
- Testing: Browser spec traps: Input and assertions: Pointer and dropdown input
- Testing: Browser spec traps: Input and assertions: Fixtures and assertions
- Testing: Fixtures & catalog cases: Frame and spec harness: Case registration and checks: Static scan and obligations
- Testing: Fixtures & catalog cases: Frame and spec harness: Case registration and checks: Expectations and states
- Testing: Fixtures & catalog cases: Frame and spec harness: Case registration and checks: Case groups and spec lists
- Testing: Fixtures & catalog cases: Frame and spec harness: Frames and measuring
- Testing: Fixtures & catalog cases: Fixture data and content
- Testing: Fixtures & catalog cases: Case setup and DOM doubles: DOM doubles
- Testing: Fixtures & catalog cases: Case setup and DOM doubles: Catalog case mounting
- Testing: Fixtures & catalog cases: Case setup and DOM doubles: Ports and fixture context
- Match verification

<!-- rota-knowledge-end -->

<!-- rota-vision-start -->
## Project Vision

Project milestones are tracker milestones, each with a tracking issue (`rota milestone show MNN`). `.rota/MILESTONES.md` is the index.

_(no active milestones — all shipped or archived; run `/rota-vision` to plan more)_
<!-- rota-vision-end -->

<!-- rota-decisions-start -->
## Project Decisions

Hard boundaries live in `.rota/DECISIONS.md`. Consult them before acting on work that touches these topics:

- UI & CSS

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
