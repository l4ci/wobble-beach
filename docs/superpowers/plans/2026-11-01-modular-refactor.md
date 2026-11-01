# Wobble Beach Modular Refactor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the single-file game `legacy/Wobble Beach.html` into a TypeScript/Vite codebase with a browser-free simulation, a swappable storage repository, and per-screen UI modules, with zero visible or behavioral change.

**Architecture:** Strangler approach. Task 1 serves the untouched legacy script through Vite; Task 2 builds a Playwright harness that pixel-compares the Vite build against the legacy file; Task 3 extracts physics golden data from an instrumented legacy copy. From Task 4 on, each task moves one subsystem out of `src/legacy/app.js` into typed modules, and ends with the full check (`typecheck`, unit tests, build, visual compare) green. The legacy file shrinks until Task 17 deletes it.

**Tech Stack:** TypeScript 5 (`strict`), Vite 6, Vitest 3 (node environment), Playwright 1.5x (Chromium only), `pixelmatch` + `pngjs` for image diff. pnpm. No UI framework, no ESLint.

**Spec:** `docs/superpowers/specs/2026-11-01-modular-refactor-design.md` (read it first; §6 fixes module boundaries, §7 fixes verification).

## Global Constraints

- No visual change. DOM ids, CSS classes, CSS rules, German UI strings stay byte-identical except the dead CSS selectors `#ui`, `#ui.hidden`, `#ui>*`, `.gear` (may be removed in Task 17).
- No behavior change: physics constants, update order, timer values (60 Hz, turbo factor 1.25, hit-stop 3 frames, 100 ms accumulator cap), bot parameters, random draw sites inside the sim.
- localStorage keys and JSON shapes unchanged: `bv.settings`, `bv.tourPlayers`, `bv.profiles`, `bv.activeProfile`, `bv.streak.<level>`; read-only legacy key `bv.profile`; migrations `bv.profile → bv.profiles` and `coopUseProfile → coopProf` preserved.
- `src/sim/**`, `src/storage/**`, `src/data/**`, `src/config/**`, `src/tournament/bracket.ts`, `src/profile/model.ts`, `src/profile/achievements.ts` import nothing from `src/render`, `src/ui`, `src/audio`, `src/fx`, `src/input`, `src/game` and reference no DOM/Canvas/Audio/localStorage/`Math.random`/`Date`/`setTimeout` (Task 16 adds the test that enforces this).
- TypeScript `strict: true`. `any` only with a `// legacy:` comment and never in `src/sim` or `src/storage`. `src/legacy/app.js` is the only file allowed `// @ts-nocheck`, and it is deleted in Task 17.
- Identifiers in English, comments in English, UI strings German and unchanged.
- Git: commit after each task with imperative subject ≤72 chars; stage explicit paths; no `Co-Authored-By`.
- Every task ends with `pnpm check && pnpm test:visual` green (from Task 2 on). A task whose visual diff fails is not done.
- Decisions the implementer would have asked the user about go into `DECISION-LOG.md` as a new `D<nn> ☐` entry in the existing format.

## Review Focus

Inputs the spec implies but no test exercised before this plan pinned them:

1. A returning player with `bv.profile` (old single profile) and no `bv.profiles` must see their profile after the update → Task 5 fixture test `migrates bv.profile into bv.profiles`.
2. `bv.settings` without `coopProf` (pre-coopProf era) must yield `coopProf = ['__active', null]` regardless of `coopUseProfile` (legacy line 2552 assigns only when the flag is not `false`, and the initial value is already `['__active', null]`; corrected during execution, see ledger) → Task 5.
3. Corrupt JSON in any key must fall back to defaults without throwing and without wiping the other keys → Task 5 `corrupt settings JSON yields defaults and leaves profiles intact`.
4. A buffered jump (`jumpPressed`) pressed in the menu must not fire when the match starts → Task 6 `jumpPressed is consumed every tick even in menu phase`.
5. Hit-stop must freeze blobs and ball but keep `frame` counting → Task 6 `hitStop decrements and skips physics but frame advances`.

---

### Task 1: Serve the legacy game unchanged through Vite

**Files:**
- Create: `index.html`, `src/main.ts`, `src/legacy/app.js`, `src/styles/legacy.css`, `README.md`
- Modify: `package.json` (add `pixelmatch`, `pngjs`, `@types/pngjs`), `DECISION-LOG.md`

**Interfaces:**
- Produces: `src/legacy/app.js` exports nothing; it is the IIFE body from `legacy/Wobble Beach.html` lines 458–3167 with the outer `(() => {` / `})();` removed, headed by `// @ts-nocheck`. `src/main.ts` is `import './styles/legacy.css'; import './legacy/app.js';`.

- [ ] **Step 1: Build `index.html`**

Copy `legacy/Wobble Beach.html` lines 1–9 (`<!DOCTYPE>` through the Google Fonts `<link>`), drop the `<style>` block (lines 10–248), keep body markup lines 250–456 verbatim, replace the `<script>` block with `<script type="module" src="/src/main.ts"></script>`.

- [ ] **Step 2: Extract CSS and JS**

`src/styles/legacy.css` = lines 11–247 verbatim (inside `<style>`). `src/legacy/app.js` = lines 459–3166 verbatim (inside the IIFE), prefixed with `// @ts-nocheck\n`. Verify with `wc -l` that the line counts match (237 and 2708 ±1).

- [ ] **Step 3: Install image-diff deps**

Run: `pnpm add -D pixelmatch pngjs @types/pngjs @types/pixelmatch`

- [ ] **Step 4: Verify dev server and build**

Run: `pnpm typecheck && pnpm build`
Expected: no errors; `dist/index.html` exists.
Run: `pnpm dev &` then `curl -s localhost:5173 | grep -c 'id="m-step1"'` → `1`. Kill the server.

- [ ] **Step 5: Smoke test in a real browser**

Write a throwaway Playwright script (not committed) that opens the dev server, waits for `#m-step1` visible, clicks `#m-play`, waits 500 ms, asserts no `pageerror` events. Run it.

- [ ] **Step 6: README and log**

`README.md`: project name, `pnpm dev / build / test / test:visual`, folder map from spec §6.2, link to spec and plan. Add `D12 ☐ Strangler approach instead of big-bang` to `DECISION-LOG.md` (decision: legacy script first served unchanged, modules extracted one by one against a running visual compare).

- [ ] **Step 7: Commit**

```bash
git add index.html src/main.ts src/legacy/app.js src/styles/legacy.css README.md package.json pnpm-lock.yaml tsconfig.json vite.config.ts .gitignore legacy/ docs/ DECISION-LOG.md
git commit -m "Serve legacy game unchanged through Vite"
```

---

### Task 2: Visual regression harness (legacy vs. build)

**Files:**
- Create: `playwright.config.ts`, `tests/visual/serve.mjs`, `tests/visual/determinism.js`, `tests/visual/scenarios.ts`, `tests/visual/compare.ts`, `tests/visual/compare.spec.ts`, `tests/visual/presets.ts`
- Modify: `package.json` (`test:visual` runs `pnpm build && playwright test`), `.gitignore` (`tests/visual/__out__/`)

**Interfaces:**
- Produces:
  - `tests/visual/serve.mjs`: static HTTP server over the project root on port 4173 (serves `legacy/Wobble Beach.html` at `/legacy/Wobble%20Beach.html` and the build at `/dist/index.html`). No deps, `node:http` + `node:fs`.
  - `tests/visual/determinism.js`: plain script injected via `page.addInitScript({ path })` before any page script. Replaces `Math.random = () => 0.5`; installs a fake clock: `performance.now()` and `Date.now()` return `__clock.t`; `requestAnimationFrame(cb)` queues; `window.__tick(n: number)` advances `t` by `1000/60` per frame and runs queued callbacks once per frame; `setTimeout`/`setInterval` run on the same clock. Also writes `localStorage` from `window.__preset` (set by a second init script) before the game script runs.
  - `tests/visual/presets.ts`: `export const PRESETS: Record<string, Record<string, string>>` with at least `empty` (no keys → onboarding), `player` (one profile, `bv.settings` with `ballChoice: 2`, all `fx` false, `mode: 'bot'`), `twoPlayers` (`mode: '2p'`), `tournament` (four `bv.tourPlayers`, `mode: 'tournament'`). Values are JSON strings exactly as the legacy writes them.
  - `tests/visual/scenarios.ts`: `export interface Scenario { name: string; preset: keyof typeof PRESETS; viewport: 'desktop' | 'mobile'; run(page: Page): Promise<void>; }` and `export const SCENARIOS: Scenario[]`. `run` navigates via clicks on ids and `await page.evaluate(() => window.__tick(n))`, then waits for `document.fonts.ready`.
  - `tests/visual/compare.ts`: `export async function diffPng(a: Buffer, b: Buffer): Promise<{ ratio: number; diff: Buffer }>` using pixelmatch (threshold 0.1).
  - `tests/visual/compare.spec.ts`: one `test` per scenario; opens two contexts (same preset, same viewport), runs the scenario against `/legacy/Wobble%20Beach.html` and `/dist/index.html`, screenshots full page, asserts `ratio <= 0.005`, writes the three PNGs to `tests/visual/__out__/<name>/` on failure.

- [ ] **Step 1: Write `serve.mjs` and `playwright.config.ts`**

Config: `testDir: 'tests/visual'`, `webServer: { command: 'node tests/visual/serve.mjs', port: 4173, reuseExistingServer: true }`, projects `desktop` (1280×800, `hasTouch: false`) and `mobile` (`devices['Pixel 5']`), `use.deviceScaleFactor: 1`, `timeout: 60_000`. Set `fullyParallel: false`.

- [ ] **Step 2: Write `determinism.js`**

Fake clock as in Interfaces. Guard: `__tick` throws if a single frame's callbacks take >2 s wall time (infinite-loop detector; `pickBallStyle` loops forever when `Math.random` is constant and `ballChoice === 'random'`, which is why presets fix `ballChoice`).

- [ ] **Step 3: Write presets and scenarios**

Scenarios (desktop unless noted): `onboarding` (preset empty, 0 clicks), `main-menu`, `mode-select` (`#m-play`), `setup-bot` (`#m-play` → `.modebtn[data-mode=bot]`), `setup-2p`, `setup-bots`, `setup-tournament`, `settings` (`#m-settings1`), `profile-settings`/`profile-stats`/`profile-ach` (`#m-profile1` then tab buttons), `credits` (`#m-credits1`), `pause` (start a bot match via setup `#m-game`, `__tick(30)`, press `Escape`), `tournament-overlay` (preset tournament, start, `__tick(10)`), `canvas-menu-idle` (main menu, `__tick(120)`), `canvas-countdown` (start bot match, `__tick(20)`), `canvas-play-2p` (preset twoPlayers, start, `__tick(200)`, hold `ArrowRight` 30 frames mid-way via `page.keyboard.down/up` interleaved with ticks), `main-menu-mobile` and `setup-bot-mobile` (mobile project). Read the legacy ids for tab buttons from `legacy/Wobble Beach.html` lines 373–395.

- [ ] **Step 4: Run it**

Run: `pnpm test:visual`
Expected: all scenarios PASS with ratio reported ≤ 0.005 (same code on both sides; failures here mean the harness itself is non-deterministic—fix before continuing: common causes are fonts not ready, cursor blink in focused inputs (blur active element before screenshot), `Date` used for the owl achievement at 2445).

- [ ] **Step 5: Commit**

```bash
git add playwright.config.ts tests/visual package.json pnpm-lock.yaml .gitignore
git commit -m "Add legacy-vs-build visual regression harness"
```

---

### Task 3: Legacy sim harness and golden fixtures

**Files:**
- Create: `tests/fixtures/make-legacy-harness.mjs`, `tests/fixtures/gen-golden.mjs`, `tests/fixtures/golden/rally-2p.json`, `tests/fixtures/golden/bot-control.json`, `tests/fixtures/golden/rules.json`, `tests/fixtures/golden/README.md`
- Modify: `.gitignore` (`tests/fixtures/legacy-harness.html`), `package.json` (`gen:golden` script)

**Interfaces:**
- Produces: `tests/fixtures/legacy-harness.html` (generated, untracked) = legacy file with a block inserted before the final `})();` that assigns `window.__wb = { step, botControl, predict, pointFor, updateBall, updateBlob, blobBallCollision, resetPositions, newGame, pickPlan, get/set for: state, mode, level, score, sets, touches, server, hitStop, frame, timer, countdownN, stats, autoRestart, ball, blobs, bots, input, input2, custom, setsMode, turbo, targetScore, maxDeficit, playSeconds }` and sets `fx.particles = fx.gimmicks = fx.clouds = false`. Insertion by string replacement of the last `})();`.
- Golden JSON shapes:
  - `rally-2p.json`: `{ config: { mode:'2p', level, setsMode, turbo, custom }, inputs: Array<[PlayerInputJSON, PlayerInputJSON]>  // per frame, snapshots: Array<{ frame, state, score, sets, touches, server, hitStop, timer, countdownN, ball:{x,y,vx,vy,ang,lastHitBy,grounded}, blobs:[{x,y,vx,vy,onGround,cd,wob,wobV,sway,swayV,wobT,face,shrinkT,landT,atWall}×2], stats, maxDeficit, playSeconds }> }` with a snapshot every 10 frames for 3000 frames, starting right after `newGame()`. Inputs are produced by a scripted policy in `gen-golden.mjs` (P1 follows `ball.x` clamped to left half and jumps when `|ball.x - blob.x| < 40 && ball.y < 420`; P2 mirrors) and recorded per frame.
  - `bot-control.json`: `Array<{ level, randoms: number[], state: {ball, blobs, bots, score, frame}, out: {left,right,jump,jumpHold,speed}, botsAfter }>` for 60 cases: levels 0..2 × 20 hand-varied states, with `Math.random` stubbed to pop from `randoms` (length 4, values 0.1, 0.5, 0.9, 0.3).
  - `rules.json`: `Array<{ before: {score, sets, setsMode, turbo, targetScore, custom, server, touches}, idx, after: {score, sets, state, server, winner?} }>` for every reachable score transition: 14-x, deuce at 14-14 → 16-14, 15-14 continue, set win in bo3, match win, custom `points: 7, deuce: false`, custom `sets: 3`.

- [ ] **Step 1: Write `make-legacy-harness.mjs`**

Reads `legacy/Wobble Beach.html`, asserts it contains exactly one trailing `})();\n</script>`, inserts the `window.__wb` block, writes `tests/fixtures/legacy-harness.html`. Fail loudly if the marker is missing.

- [ ] **Step 2: Write `gen-golden.mjs`**

Uses `playwright` (already installed) to open the harness via `file://` with `Math.random` stubbed as described per fixture, calls `__wb` functions through `page.evaluate`, writes the three JSON files. For `rally-2p`, set `devs = ['wasd','arrows']` so no mouse/touch code path alters inputs, and write inputs directly into `__wb.input`/`__wb.input2` each frame before `__wb.step()`.

- [ ] **Step 3: Generate and inspect**

Run: `pnpm gen:golden`
Expected: three files; `rally-2p.json` snapshots show `score` changing at least 4 times over 3000 frames (if not, tune the policy and regenerate). Record the policy in `golden/README.md`.

- [ ] **Step 4: Commit**

```bash
git add tests/fixtures .gitignore package.json
git commit -m "Add instrumented legacy harness and golden sim fixtures"
```

---

### Task 4: Extract `config/` and `data/`

**Files:**
- Create: `src/config/constants.ts`, `src/config/difficulty.ts`, `src/config/rules.ts`, `src/data/colors.ts`, `src/data/names.ts`, `src/data/quips.ts`, `src/data/countries.ts`, `src/data/achievements.ts`
- Modify: `src/legacy/app.js` (delete moved declarations, add imports at top)
- Test: `tests/unit/config/rules.test.ts`, `tests/unit/data/achievements.test.ts`

**Interfaces:**
- Produces:
  - `constants.ts`: `export const W = 800, H = 600, GROUND = 500, INK = '#1d2340', NET_X = 400, NET_W = 14, NET_TOP = 318, BALL_R0 = 24, BALL_G0 = 0.28, HIT_SPEED = 13.2, MAX_FALL = 18, BLOB_R_LOW = 31, BLOB_R_UP = 23, BLOB_LOW_Y = 31, BLOB_UP_Y = 70, BLOB_SPEED = 5.2, BLOB_JUMP = -14.2, BLOB_G0 = 0.62, BLOB_G_HOLD0 = 0.42, DEFAULT_MAX_TOUCHES = 3, BALL_STYLE_COUNT = <length of BALL_STYLES at legacy line 1735ff>`.
  - `difficulty.ts`: `export interface Difficulty { react: number; err: number; jumpP: number; speed: number; name: string }`, `export const DIFF: readonly Difficulty[]` (copy values from legacy 480–484).
  - `rules.ts`: `export interface CustomRules { on: boolean; speed: number; sets: number; points: number; deuce: boolean; gravity: number; ball: number; touches: number }`, `export const CUSTOM_DEFAULT: CustomRules`, `export type GameMode = 'bot' | '2p' | 'bots' | 'tournament'`, `export interface RuleInputs { mode: GameMode; custom: CustomRules; turbo: boolean; targetScore: number; setsMode: 1 | 3 }`, pure functions `customOn(r): boolean`, `speedFactor(r): number`, `effTarget(r): number`, `effSets(r): number`, `effDeuce(r): boolean`, `gravK(r): number`, `ballG(r): number`, `blobG(r, hold: boolean): number`, `effBallR(r): number`, `effMaxTouches(r): number` (the last two replace `applyCustomRules`' writes to `BALL_R`/`MAX_TOUCHES`).
  - `colors.ts`: `export type ColorName = keyof typeof COLORS`, `export const COLORS` (legacy 665ff, `{ [name]: { c: string; l: string } }`-shaped as in legacy), `export const COLOR_NAMES: ColorName[]`.
  - `names.ts`: `NAME_*` arrays and `export function randomName(rand: () => number): string` (legacy 619–633; the `rand` parameter replaces `Math.random`).
  - `quips.ts`: `export const QUIPS` (legacy 655ff) and `export function quip(list: readonly string[], rand: () => number): string`.
  - `countries.ts`: `export const COUNTRIES` (legacy 2296).
  - `achievements.ts`: `export interface AchievementDef { id: string; icon: string; title: string; hidden?: boolean; tiers: [number, string][]; val(st: ProfileStats): number }` with `export const ACH: readonly AchievementDef[]` (legacy 2336–2362). `ProfileStats` type is declared here as an interface listing every field `newProfileStats()` (legacy 2301) creates (read the full line; it is long) and re-exported by Task 8.

- [ ] **Step 1: Write failing tests**

`rules.test.ts`: `speedFactor returns 1.25 when turbo and custom off`, `speedFactor returns custom.speed when mode 2p and custom.on`, `effTarget returns 10 when turbo` (via `targetScore` passed as 10), `effBallR scales BALL_R0 by custom.ball only in 2p`, `blobG uses hold gravity`. `achievements.test.ts`: `ACH ids are unique`, `every tier list is ascending`, `hidden count is 8`.

- [ ] **Step 2: Run tests, expect failure (modules missing)**

Run: `pnpm test`

- [ ] **Step 3: Create the modules, then rewire `app.js`**

In `app.js`: delete the moved constants/arrays/functions; add `import { ... } from '../config/constants'` etc.; keep `let BALL_R`, `let MAX_TOUCHES` in app.js but set them via `applyCustomRules()` → `BALL_R = effBallR(rules()); MAX_TOUCHES = effMaxTouches(rules())` where `rules()` is a local helper returning `{ mode, custom, turbo, targetScore, setsMode }` from the app.js globals. Replace `randomName()` with `randomName(Math.random)`, `quip(l)` with `quip(l, Math.random)`.

- [ ] **Step 4: Run full check**

Run: `pnpm check && pnpm test:visual`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/config src/data src/legacy/app.js tests/unit
git commit -m "Extract constants, rules and static data into config/ and data/"
```

---

### Task 5: `storage/` repository, codecs, migrations

**Files:**
- Create: `src/storage/keys.ts`, `src/storage/types.ts`, `src/storage/settings-codec.ts`, `src/storage/profile-codec.ts`, `src/storage/repository.ts`, `src/storage/local-storage-repository.ts`, `src/storage/memory-repository.ts`
- Modify: `src/legacy/app.js` (replace `loadSettings/saveSettings/loadProfile/saveProfile/loadStreak/saveStreak` bodies with repository calls; bootstrap becomes `async function boot()`)
- Test: `tests/unit/storage/settings-codec.test.ts`, `tests/unit/storage/profile-codec.test.ts`, `tests/unit/storage/local-storage-repository.test.ts`, `tests/unit/storage/fixtures/*.json`

**Interfaces:**
- Produces:
  - `keys.ts`: `export const KEYS = { settings: 'bv.settings', tourPlayers: 'bv.tourPlayers', profiles: 'bv.profiles', activeProfile: 'bv.activeProfile', legacyProfile: 'bv.profile', streak: (level: number) => \`bv.streak.${level}\` } as const`.
  - `types.ts`: `export interface Settings { level: number; setsMode: 1 | 3; turbo: boolean; targetScore: number; devs: [Device, Device]; playerColor: ColorName | 'random'; botColorChoice: ColorName | 'random'; muted: boolean; vibration: boolean; fx: FxFlags; mode: GameMode; playerNames: [string, string]; tourFormat: 'single' | 'double'; ballChoice: number | 'random'; coopProf: [ProfileRef, ProfileRef]; custom: CustomRules }`, `export type Device = 'auto' | 'mouse' | 'wasd' | 'arrows' | 'touch'`, `export type ProfileRef = string | '__active' | null`, `export interface FxFlags { gimmicks: boolean; clouds: boolean; sun: boolean; sea: boolean; shadows: boolean; particles: boolean; fps: boolean }`, `export interface TourPlayerSeed { name: string; color: ColorName; device: Device; profileId: ProfileRef }`, `export interface Streak { cur: number; best: number }`, `export interface Profile { id: string; name: string; color: ColorName; device: Device; ball: number | 'random'; country: string; stats: ProfileStats; ach: Record<string, number> }` (verify fields against legacy `normProfile`, line 2300, and add any missing).
  - `settings-codec.ts`: `export function defaultSettings(): Settings`, `export function decodeSettings(raw: string | null, defaults: Settings): Settings` (field-by-field validation exactly as legacy 2541–2558, including `coopUseProfile` migration and 18-char name cut; invalid JSON → `defaults`), `export function encodeSettings(s: Settings): string`, `export function decodeTourPlayers(raw: string | null): TourPlayerSeed[]` (legacy 2559; `color` fallback `'Orange'`, `device` fallback `'wasd'`, `profileId` fallback from old `profile` flag → `'__active'`), `export function encodeTourPlayers(p: TourPlayerSeed[]): string`.
  - `profile-codec.ts`: `export function newProfileStats(): ProfileStats`, `export function normProfile(p: unknown): Profile | null`, `export function decodeProfiles(rawProfiles: string | null, rawLegacyProfile: string | null, rawActiveId: string | null): { profiles: Profile[]; activeId: string | null }` (migration from single profile as legacy 2319–2323), `export function encodeProfiles(p: Profile[]): string`.
  - `repository.ts`: the `SaveRepository` interface from spec §6.5 verbatim.
  - `local-storage-repository.ts`: `export class LocalStorageRepository implements SaveRepository { constructor(private readonly storage: Storage = globalThis.localStorage) }`; every method wraps in try/catch and never throws.
  - `memory-repository.ts`: `export class MemoryRepository implements SaveRepository` backed by a `Map<string, string>` and the same codecs (so codec coverage is identical); exposes `dump(): Record<string, string>` for tests.

- [ ] **Step 1: Write fixtures and failing tests**

Fixtures (JSON strings as legacy writes them): `settings-v1-coopUseProfile-false.json`, `settings-current.json`, `legacy-single-profile.json` (`bv.profile` only), `profiles-two.json`, `tourPlayers-old-profile-flag.json`. Tests: `decodes current settings unchanged (round-trip equals input)`, `coopUseProfile:false → coopProf [null,null]`, `missing coopUseProfile → ['__active', null]`, `invalid level keeps default`, `names cut to 18 chars`, `targetScore derives from turbo`, `invalid JSON returns defaults`, `migrates bv.profile into bv.profiles` (active id = migrated id), `normProfile fills missing stats fields and fixes bad color`, `corrupt settings JSON yields defaults and leaves profiles intact` (repository level, both keys set), `saveStreak/loadStreak round-trip per level`, `MemoryRepository and LocalStorageRepository produce identical dumps for same inputs`.

- [ ] **Step 2: Run tests, expect failure**

- [ ] **Step 3: Implement storage modules**

- [ ] **Step 4: Rewire `app.js`**

Create `const repo = new LocalStorageRepository()` at top of app.js. `saveSettings()` → `repo.saveSettings(collectSettings(), tour.players.map(seed))` (fire-and-forget, `void`). `loadSettings()` → becomes part of `async function boot()` which awaits `repo.loadSettings()` and `repo.loadProfiles()` and then assigns the globals exactly as before (`applyBallChoice(s.ballChoice)` still called), then runs the rest of the legacy bootstrap (lines 3137–3166) in the original order. Streak: add `let streakCache: Streak = { cur: 0, best: 0 }` refreshed via `repo.loadStreak(level)` in `newGame()` and after `saveStreak` in `gameOver`; `drawHUD` reads `streakCache`. `main.ts` stays as is; `app.js` ends with `boot();`.

- [ ] **Step 5: Run full check**

Run: `pnpm check && pnpm test:visual`
Expected: PASS. If `canvas-menu-idle` differs, the streak cache is populated later than the first frame—load it in `boot()` before the first `requestAnimationFrame`.

- [ ] **Step 6: Commit**

```bash
git add src/storage src/legacy/app.js tests/unit/storage
git commit -m "Put persistence behind SaveRepository with codecs and migrations"
```

---

### Task 6: `sim/` core with events and injected RNG

**Files:**
- Create: `src/sim/types.ts`, `src/sim/rng.ts`, `src/sim/events.ts`, `src/sim/blob.ts`, `src/sim/ball.ts`, `src/sim/collision.ts`, `src/sim/rules.ts`, `src/sim/bot.ts`, `src/sim/predict.ts`, `src/sim/match.ts`
- Modify: `src/legacy/app.js` (delete `updateBlob`, `circleHit`, `blobBallCollision`, `updateBall`, `pointFor`, `predict`, `botControl`, `pickPlan`, `rubber`, `mkBlob`, `resetPositions`'s sim part, the sim part of `step`; replace with `const events = stepMatch(match, cfg, [input, input2], rng)` followed by an inline `handleEvents(events)` switch that performs the exact side effects the deleted code did, in the same order)
- Test: `tests/unit/sim/rally-golden.test.ts`, `tests/unit/sim/bot-golden.test.ts`, `tests/unit/sim/rules-golden.test.ts`, `tests/unit/sim/match.test.ts`

**Interfaces:**
- Produces:
  - `rng.ts`: `export interface Rng { next(): number }`, `export const mathRng: Rng`, `export function seededRng(seed: number): Rng` (mulberry32), `export function sequenceRng(values: number[]): Rng` (pops in order, throws when exhausted).
  - `types.ts`: `export type Phase = 'menu' | 'countdown' | 'serve' | 'play' | 'point' | 'setend' | 'over' | 'paused' | 'tourney'`, `export interface PlayerInput { left: boolean; right: boolean; axis: number; jump: boolean; jumpPressed: boolean; dragX: number | null }`, `export interface BlobCosmetic { wob: number; wobV: number; sway: number; swayV: number; wobT: number; face: string; shrinkT: number; landT: number; atWall: boolean }` (check legacy `mkBlob` 702ff for exact field list and initial values), `export interface BlobState extends BlobCosmetic { x: number; y: number; vx: number; vy: number; onGround: boolean; cd: number; color: ColorName; light: string; name: string }`, `export interface BallState { x; y; vx; vy; ang; lastHitBy: number; grounded: boolean }`, `export interface BotState { target: number; noise: number; hitCd: number; plan: 'flat' | 'lob' | 'wall' }`, `export interface MatchStats { longest: number; rally: number; smashes: [number, number]; faults: [number, number]; touches: [number, number] }` (verify against legacy 615), `export interface MatchState { phase: Phase; frame: number; timer: number; countdownN: number; score: [number, number]; sets: [number, number]; touches: [number, number]; server: 0 | 1; hitStop: number; blobs: [BlobState, BlobState]; ball: BallState; bots: [BotState, BotState]; stats: MatchStats; maxDeficit: [number, number]; playSeconds: number; autoRestart: number; trail: {x:number;y:number}[] }`, `export interface MatchConfig { level: number; targetScore: number; sets: number; deuce: boolean; gravityK: number; ballR: number; maxTouches: number; isBot: [boolean, boolean]; difficulty: readonly Difficulty[] }`, `export interface Control { axis: number; jump: boolean; jumpHold: boolean; speed: number }`.
  - `events.ts`: `export type SimEvent = | { kind: 'wall' } | { kind: 'net' } | { kind: 'jump'; idx: 0|1 } | { kind: 'land'; idx: 0|1; hard: boolean } | { kind: 'hit'; idx: 0|1; smash: boolean; x: number; y: number } | { kind: 'fault'; idx: 0|1; reason: string } | { kind: 'point'; winner: 0|1; reason: string } | { kind: 'setEnd'; winner: 0|1 } | { kind: 'gameOver'; winner: 0|1 } | { kind: 'countdownTick'; n: number } | { kind: 'serveStart' } | { kind: 'autoRestartDue' }`. Implementer: read legacy `updateBlob`, `blobBallCollision`, `updateBall`, `pointFor`, `gameOver`, `step` and add an event variant for every side effect call found (beep/thump/noiseBurst/buzz/spawnParticles/sandSpray/burstConfetti/jingle/quip/zoomFx/reason/showMsg/face changes that depend on random/profile+tour+streak bookkeeping). Any payload the side effect needs (positions, speeds, idx) goes in the event. Log the final variant list in the task report.
  - `blob.ts`: `export function mkBlob(x: number, color: ColorName, light: string, name: string): BlobState`, `export function updateBlob(b: BlobState, ctl: Control, cfg: MatchConfig, rules: { blobG(hold: boolean): number }, frame: number, out: SimEvent[]): void`.
  - `ball.ts`: `export function updateBall(m: MatchState, cfg: MatchConfig, out: SimEvent[]): void` (calls `pointFor` from `rules.ts` on ground touch, as legacy).
  - `collision.ts`: `export function circleHit(...)` (same params as legacy 774), `export function blobBallCollision(m: MatchState, idx: 0|1, cfg: MatchConfig, rng: Rng, out: SimEvent[]): void`.
  - `rules.ts`: `export function pointFor(m: MatchState, idx: 0|1, cfg: MatchConfig, out: SimEvent[]): void`, `export function gameOverSim(m: MatchState, winner: 0|1, out: SimEvent[]): void` (only the state part of legacy `gameOver`: phase, `autoRestart`, emits `gameOver`).
  - `bot.ts`: `export function rubber(m: MatchState, idx: 0|1): number`, `export function pickPlan(m: MatchState, idx: 0|1, rng: Rng): void`, `export function botControl(m: MatchState, idx: 0|1, cfg: MatchConfig, rng: Rng): Control`.
  - `predict.ts`: `export function predict(m: MatchState, cfg: MatchConfig, ...)` same params as legacy 890.
  - `match.ts`: `export function newMatchState(colors: [[ColorName,string],[ColorName,string]], names: [string,string]): MatchState`, `export function resetPositions(m: MatchState, cfg: MatchConfig, rng: Rng): void`, `export function controlFrom(inp: PlayerInput, b: BlobState): Control` (legacy `ctlFrom`; mutates `inp.jumpPressed = false`), `export function stepMatch(m: MatchState, cfg: MatchConfig, inputs: [PlayerInput, PlayerInput], rng: Rng): SimEvent[]` — order: `frame++`, `controlFrom` both, early return for menu/paused/tourney (returns `[]`), hit-stop gate, then the legacy state machine from line 1060 on. Decor updates (`updateClouds`, `updateGimmicks`, `updateParticles`, `updateConfetti`, `scoreFx/msgTimer/reasonTimer/zoomFx` ticks) are **not** in `stepMatch`; app.js keeps them, called before `stepMatch` each tick.

- [ ] **Step 1: Write golden tests (failing)**

`rally-golden.test.ts`: builds `MatchConfig` from fixture `config`, `newMatchState`, `resetPositions` with `sequenceRng` fed from values the generator recorded (if the generator recorded none for 2p, use `mathRng`—the two bot draws in `resetPositions` do not affect 2p physics), then replays `inputs` through `stepMatch`, and at each recorded frame asserts `toEqual` on every snapshot field. `bot-golden.test.ts`: for each case, load `state` into a `MatchState`, run `botControl(m, idx, cfg, sequenceRng(randoms))`, assert `out` and `botsAfter`. `rules-golden.test.ts`: for each case set the score fields, call `pointFor`, assert `after`. `match.test.ts`: `jumpPressed is consumed every tick even in menu phase` (phase menu, `jumpPressed: true` → after `stepMatch` it is false), `hitStop decrements and skips physics but frame advances` (set `hitStop: 2`, ball `vy: 5`; after one step `frame` +1, `hitStop` 1, `ball.y` unchanged), `stepMatch emits autoRestartDue once when autoRestart reaches 0`.

- [ ] **Step 2: Run tests, expect failure**

- [ ] **Step 3: Port the sim 1:1**

Copy each legacy function body, replace globals with `m.`/`cfg.` accesses, replace every side-effect call with `out.push({...})`, replace `Math.random()` with `rng.next()` at the three sites. Keep statement order. Where legacy read `BALL_R`/`MAX_TOUCHES`/`ballG()`/`blobG()`, read `cfg.ballR`/`cfg.maxTouches`/`BALL_G0 * cfg.gravityK`/`(hold ? BLOB_G_HOLD0 : BLOB_G0) * cfg.gravityK`.

- [ ] **Step 4: Run sim tests until green**

Run: `pnpm test tests/unit/sim`
Expected: PASS with exact float equality. A mismatch pinpoints a reordered statement; fix the port, not the fixture.

- [ ] **Step 5: Rewire `app.js`**

Introduce `const match = newMatchState(...)` replacing `blobs`, `ball`, `bots`, `score`, `sets`, `touches`, `server`, `hitStop`, `frame`, `timer`, `countdownN`, `stats`, `maxDeficit`, `playSeconds`, `autoRestart`, `trail`, and `state` (now `match.phase`; keep a getter/setter pair `state` in app.js that proxies to `match.phase` to limit churn). Build `cfg` via `function matchConfig(): MatchConfig` from the rules helpers. In `step()`: decor updates, then `const ev = stepMatch(match, matchConfig(), [input, input2], mathRng); handleEvents(ev);`. `handleEvents` performs, per event kind, exactly the calls the deleted code performed (audio, buzz, particles, quip, zoomFx, reason, confetti, tourRecord, recordProfileGame, streak, showMsg, pickBallStyle on `setEnd`, `newGame()`/`showTournament()` on `autoRestartDue`).

- [ ] **Step 6: Run full check**

Run: `pnpm check && pnpm test:visual`
Expected: PASS. `canvas-play-2p` is the sensitive one.

- [ ] **Step 7: Commit**

```bash
git add src/sim src/legacy/app.js tests/unit/sim
git commit -m "Extract deterministic match simulation with events and injected RNG"
```

---

### Task 7: `tournament/` bracket logic

**Files:**
- Create: `src/tournament/model.ts`, `src/tournament/bracket.ts`, `src/tournament/record.ts`
- Modify: `src/legacy/app.js`
- Test: `tests/unit/tournament/bracket.test.ts`

**Interfaces:**
- Produces:
  - `model.ts`: `export interface TourPlayer extends TourPlayerSeed { stats: TourPlayerStats }`, `export interface TourPlayerStats` (fields from legacy `newPlayerStats()`), `export function newPlayerStats(): TourPlayerStats`, `export interface Match { a: number | null; b: number | null; winner: number | null; score?: [number, number]; sets?: [number, number]; ... }` (read legacy `buildBracket` 2618ff for exact shape), `export interface Tournament { players: TourPlayer[]; rounds: Match[][]; lb: Match[][]; gf: Match[]; third: Match | null; order: number[]; format: 'single' | 'double'; stage: string; cur: Match | null; lastResult: unknown }`, `export function newTournament(format): Tournament`.
  - `bracket.ts` (pure): `buildBracket(t: Tournament, rng: Rng): void`, `resolveBracket(t): void`, `nextMatch(t): Match | null`, `podium(t): number[]`, `isEliminated(t, playerIdx): boolean`, `roundName(t, roundIdx, bracket: 'wb' | 'lb' | 'gf'): string` (exact German strings from legacy), `dedupeTourColors(players, rng)`, `tourRandomColors(...)`.
  - `record.ts`: `export function tourRecord(t: Tournament, result: { winner: 0|1; score; sets; stats }): void` (legacy 2650ff minus `saveProfile`/`checkAchievementsFor`, which app.js keeps calling after).

- [ ] **Step 1: Tests (failing)**

`buildBracket single: 4 players → 2 rounds, 3 matches`, `buildBracket single: 5 players → byes in round 1`, `buildBracket double: 4 players has lb and gf`, `resolveBracket advances winners`, `nextMatch returns null when finished`, `podium orders winner, finalist, third`, `isEliminated true after two double-elim losses`, `roundName returns 'Finale' for last wb round` (confirm string in legacy).

- [ ] **Step 2–5:** run → implement (1:1 port, `Math.random` → `rng.next()`) → rewire app.js (`tour` becomes a `Tournament`) → `pnpm check && pnpm test:visual` → commit `"Extract tournament bracket logic"`.

---

### Task 8: `profile/` model, achievements, stats

**Files:**
- Create: `src/profile/model.ts`, `src/profile/achievements.ts`, `src/profile/stats.ts`
- Modify: `src/legacy/app.js`, `src/storage/profile-codec.ts` (import `newProfileStats` from `profile/model.ts`—move it there)
- Test: `tests/unit/profile/achievements.test.ts`, `tests/unit/profile/stats.test.ts`

**Interfaces:**
- Produces:
  - `model.ts`: re-exports `Profile`, `ProfileStats`; `newProfileStats()`, `newId(rng: Rng): string`, `freeColor(exclude: ColorName[], rng: Rng): ColorName`.
  - `achievements.ts`: `export function achTier(def: AchievementDef, st: ProfileStats): number`, `export interface AchievementUnlock { id: string; tier: number; title: string; icon: string; profileName?: string }`, `export function checkAchievements(p: Profile, withName: boolean): AchievementUnlock[]` (mutates `p.ach`, returns new unlocks in legacy order; no toast, no save—callers do that).
  - `stats.ts`: `export function recordProfileSide(p: Profile, side: 0|1, result: MatchResult): void`, `export interface MatchResult { winner: 0|1; score; sets; stats: MatchStats; maxDeficit; playSeconds; level; mode: GameMode; turbo; setsMode; hour: number }` (`hour` replaces `new Date().getHours()` for the owl achievement).

- [ ] **Step 1: Tests (failing)**

`achTier returns highest reached tier`, `checkAchievements returns only newly unlocked`, `recordProfileSide increments wins and botWins[level] on bot win`, `recordProfileSide sets owl secret at hour 23` (check legacy for the exact hour rule), `comeback counted when maxDeficit >= threshold` (read threshold from legacy).

- [ ] **Step 2–5:** run → implement → rewire app.js (`checkAchievementsFor` becomes `for (const u of checkAchievements(p, withName)) setTimeout(() => toast(...))` + `repo.saveProfiles`) → full check → commit `"Extract profile model, stats and achievements"`.

---

### Task 9: `audio/`

**Files:**
- Create: `src/audio/context.ts`, `src/audio/sfx.ts`
- Modify: `src/legacy/app.js`

**Interfaces:**
- Produces: `context.ts`: `export const audio = { muted: boolean }`, `export function audioCtx(): AudioContext | null`, `export function beep(freq, dur?, type?, vol?)`, `noiseBurst`, `tone` (same params as legacy). `sfx.ts`: every named sound (`thump`, `sandCrunch`, `splash`, `sunDing`, `postKnock`, `flagFlap`, `gullCry`, `tweet`, `heronCroak`, `crabClack`, `bellDing`, `shipHorn`, `whistle`, `sealSnort`, `whaleBlow`, `dolphinSplash`, `refWhistle`, `jingle`, and any others found in 491–600 and 1152) as named exports with identical signatures.

- [ ] Steps: move code → app.js imports; `muted` global becomes `audio.muted` (settings load/save and the settings chip write to it) → `pnpm check && pnpm test:visual` → commit `"Extract Web Audio synthesis into audio/"`. No unit tests (browser-only); covered by the smoke flow in Task 17.

---

### Task 10: `fx/` particles, confetti, clouds, gimmicks, scene hit-test

**Files:**
- Create: `src/fx/particles.ts`, `src/fx/confetti.ts`, `src/fx/clouds.ts`, `src/fx/gimmicks.ts`, `src/fx/scene.ts`
- Modify: `src/legacy/app.js`
- Test: `tests/unit/fx/scene.test.ts`

**Interfaces:**
- Produces:
  - `particles.ts`: `export class ParticleSystem { list: Particle[]; spawn(x, y, color, n, enabled: boolean): void; sandSpray(...); puffs/ripples state; update(): void }` or module-level functions mirroring legacy 938–1036—implementer's choice, but `fx.particles` gating stays where legacy has it.
  - `confetti.ts`: `burstConfetti(win: {color; light}, enabled)`, `updateConfetti()`, exported `confetti` array.
  - `clouds.ts`: `makeCloud(rand)`, `createClouds(rand): Cloud[]`, `updateClouds(clouds, frame)`, `pokeCloud(...)`.
  - `gimmicks.ts`: `createGimmickState()`, `spawnGimmick(st, rand, force?)`, `updateGimmicks(st, ctx: { frame; landedThisTick: boolean[]; ... })` where the `landT` read is replaced by data passed from the `land` events of the same tick (app.js collects them from `stepMatch`'s result; since decor runs before `stepMatch` in a tick, pass last tick's land events—this equals legacy timing because legacy read `landT === frame - 1`? **Verify** in legacy 1207ff which frame comparison is used and match it exactly; log the finding).
  - `scene.ts`: `export type SceneTarget = 'sun' | 'post' | 'ball' | 'turtle' | 'fish' | 'cloud' | ...`, `export function hitTestScene(x: number, y: number, env: { ball; gimmicks; clouds; view; phase }): { target: SceneTarget; ref?: unknown } | null` unifying legacy `sceneFx` (963) and `sceneClick` (2362) hit regions. Both callers in app.js use it.

- [ ] **Step 1: Test (failing)** `scene.test.ts`: `hitTestScene finds sun at its center`, `returns null far from everything`, `prefers ball over sand targets when overlapping` (take priority order from legacy `sceneFx`).
- [ ] **Steps 2–5:** implement → rewire → full check → commit `"Extract decor effects and unify scene hit-testing"`.

---

### Task 11: `render/`

**Files:**
- Create: `src/render/view.ts`, `src/render/background.ts`, `src/render/net.ts`, `src/render/blob.ts`, `src/render/ball-styles.ts`, `src/render/ball.ts`, `src/render/hud.ts`, `src/render/text.ts`, `src/render/gimmicks.ts`, `src/render/clouds.ts`, `src/render/draw.ts`
- Modify: `src/legacy/app.js`
- Test: `tests/unit/render/ball-styles.test.ts` (node: `BALL_STYLES.length === BALL_STYLE_COUNT`; `BALL_STYLES` must therefore be importable without DOM—keep `draw(ctx, R)` closures, no canvas creation at module scope)

**Interfaces:**
- Produces: every draw function takes `ctx: CanvasRenderingContext2D` first. `view.ts`: `export const view = { s, ox, oy, x0, y0, x1, y1, dpr }`, `export function resize(canvas: HTMLCanvasElement): void`. `ball-styles.ts`: `export interface BallStyle { name: string; draw(ctx, R: number): void }`, `export const BALL_STYLES: readonly BallStyle[]`, `export function ballThumb(style: BallStyle, size: number): string` (own offscreen canvas; no global `ctx` swap). `draw.ts`: `export function drawFrame(ctx, scene: Scene): void` where `export interface Scene { match: MatchState; cfg: MatchConfig; hud: HudState; fx: FxFlags; decor: {...}; ballStyle: BallStyle; lookX; lookY; streak: Streak; names: [string,string]; ... }`—implementer assembles from what `draw()`/`drawHUD()` read. `hud.ts`: `export interface HudState { message; msgTimer; reason; reasonTimer; scoreFx; zoomFx }`.

- [ ] Steps: move → rewire (`app.js` builds a `Scene` object each frame) → `pnpm check && pnpm test:visual` → commit `"Extract canvas rendering with explicit context parameter"`.

---

### Task 12: `input/`

**Files:**
- Create: `src/input/types.ts`, `src/input/devices.ts`, `src/input/keyboard.ts`, `src/input/pointer.ts`, `src/input/stick.ts`
- Modify: `src/legacy/app.js`
- Test: `tests/unit/input/devices.test.ts`

**Interfaces:**
- Produces: `types.ts`: `export function newPlayerInput(): PlayerInput`, `export interface InputHost { inputs: [PlayerInput, PlayerInput]; blobs(): [BlobState, BlobState]; phase(): Phase; onJumpFx(idx): void; onSceneTap(x, y): void; onStartOrRestart(): void; onPointerLockLost(): void; onAudioUnlock(): void }`. `devices.ts` (pure): `devOf(devs, mode, i): Device`, `usesKeys(...)`, `usesTouch(...)`, `mousePlayer(...)` with the exact legacy params. `keyboard.ts`: `export function attachKeyboard(host: InputHost, keymap): () => void` (returns detach). `pointer.ts`: `attachPointer(canvas, host): () => void` (mouse, pointer-lock, `lookX/lookY` exposed via `export const look = { x, y }`). `stick.ts`: `attachSticks(host, els: { sticks: [HTMLElement, HTMLElement]; knobs: [...] }): () => void`.
- Menu keyboard navigation (`menuKey`, `menuFocusables`, `visibleView`, `menuBack`, `primaryOf`, `kbRefocus`) stays in app.js for Task 13.

- [ ] **Step 1: Test** `devices.test.ts`: `devOf resolves 'auto' to mouse on fine pointer for player 0 in bot mode` (read the legacy rule), `usesTouch true when any dev is touch`.
- [ ] Steps: implement → rewire (the big `pointerdown` handler at 2249 is split into the ordered pieces listed in spec §6.8) → full check → commit `"Extract keyboard, pointer and touch-stick input"`.

---

### Task 13: `ui/` foundation: dom helpers, router, keyboard nav, components

**Files:**
- Create: `src/ui/dom.ts`, `src/ui/router.ts`, `src/ui/keyboard-nav.ts`, `src/ui/context.ts`, `src/ui/components/chips.ts`, `src/ui/components/slot.ts`, `src/ui/components/toast.ts`, `src/ui/components/confirm.ts`, `src/ui/components/device-options.ts`, `src/ui/components/ball-options.ts`, `src/ui/components/color-options.ts`
- Modify: `src/legacy/app.js`
- Test: `tests/unit/ui/router.test.ts` (uses a minimal fake `{ hidden: boolean }` element record; no jsdom)

**Interfaces:**
- Produces:
  - `dom.ts`: `$ (id): HTMLElement`, `esc(s): string`, `replay(el): void`.
  - `router.ts`: `export interface ScreenDef { id: string; back?: string | (() => string | null); primary?: string; group: 'menu' | 'card' | 'overlay' }`, `export class ScreenRouter { register(def: ScreenDef, el: { hidden: boolean }): void; show(id: string): void; hideAll(group?): void; visible(): string | null; backOf(id): string | null; primaryOf(id): string | null }`. The legacy `visibleView` order (2127) becomes the registration order.
  - `keyboard-nav.ts`: `attachMenuKeyboard(menuEl, router, onBack: () => void): () => void` containing `menuKey`, `menuFocusables`, `kbRefocus` logic verbatim.
  - `context.ts`: `export interface UiContext { settings: Settings; repo: SaveRepository; router: ScreenRouter; audio: { beep: typeof beep }; actions: { newGame(): void; pauseGame(): void; resumeGame(): void; openMenu(kind): void; saveSettings(): void; rerender(): void }; session: SessionView }` where `SessionView` is a read interface over the app.js globals the screens read (`profile`, `profiles`, `tour`, `match.phase`, `resolvedColor`, `ballStyle`). App.js constructs it once; later tasks fill in.
  - `components/chips.ts`: `chips(el, options: ChipOption[], value, onPick: (v) => void, locked?: boolean): void` with the post-pick `saveSettings()` + rerender call moved to the caller via `onPick` (behavior identical: callers wrap). `mkChip` exported.
  - `toast.ts`: `toast(title: string, sub?: string, cls?: string): void` with queue (legacy 2379–2392).
  - `confirm.ts`: `setupConfirm(btn, onConfirm, opts)` as legacy 3070ff.
  - `slot.ts`, `device-options.ts`, `ball-options.ts` (uses `ballThumb` + cache), `color-options.ts`: same signatures as legacy `renderSlot`, `deviceOptions`, `ballOptions`, `colorOptions` plus a `ctx: UiContext` first parameter.

- [ ] **Step 1: Test** `router.test.ts`: `show hides siblings in same group`, `visible returns the registered order's first non-hidden`, `backOf resolves function targets`.
- [ ] Steps: implement → rewire (`openMenu`, `showProfile`, `showSettings`, `settingsBack`, `menuBack` call the router; the ~40 `$('x').hidden = ...` lines are replaced) → full check (every screen scenario) → commit `"Add screen router, menu keyboard nav and UI components"`.

---

### Task 14: `ui/screens/` part 1: main menu, mode select, match setup, tournament setup, pause

**Files:**
- Create: `src/ui/screens/main-menu.ts`, `src/ui/screens/mode-select.ts`, `src/ui/screens/match-setup.ts`, `src/ui/screens/tournament-setup.ts`, `src/ui/screens/pause.ts`, `src/ui/screens/types.ts`
- Modify: `index.html` (remove the markup of these five screens, leave `<div id="menu"></div>` as mount), `src/legacy/app.js`

**Interfaces:**
- Produces: `types.ts`: `export interface ScreenHandle { el: HTMLElement; render(): void }`, `export type ScreenFactory = (root: HTMLElement, ctx: UiContext) => ScreenHandle`. Each screen file exports `mount<Name>(root, ctx): ScreenHandle`; `mount` appends its markup (template literal, byte-identical to the legacy HTML for that screen including comments-free whitespace that affects rendering—`white-space` matters only inside `<pre>`, but keep inner text identical), registers with `ctx.router`, binds its handlers (moved from legacy 3000–3140), and `render()` holds the legacy `renderStep2`/`renderTourSetup` logic.

- [ ] Steps: one screen at a time, each followed by `pnpm test:visual` for its scenarios; commit once all five pass: `"Move main, mode, setup, tournament-setup and pause screens into modules"`.

---

### Task 15: `ui/screens/` part 2: onboarding, profile, credits, settings, tournament overlay, touch sticks, control hint

**Files:**
- Create: `src/ui/screens/onboarding.ts`, `src/ui/screens/profile.ts`, `src/ui/screens/credits.ts`, `src/ui/screens/settings.ts`, `src/ui/screens/tournament-overlay.ts`, `src/ui/screens/touch-sticks.ts`, `src/ui/screens/control-hint.ts`
- Modify: `index.html` (body reduced to `#wrap/#c`, `#menubtn`, `#menu`, `#cardwrap`, `#tour`, `#stick`, `#stick2`, `#toast`, `#ctrlhint`, `#help`, `#version` mount points—keep whichever of these legacy has as plain containers), `src/legacy/app.js`

**Interfaces:** same `ScreenFactory` contract. `profile.ts` owns `renderProfile`, `setProfileTab`, `showProfile`, `updateProfileButton` (writes `--p/--pl`), `renderCountrySelect`, `fmtTime`. `onboarding.ts` owns `renderOnboard` and the draft state (replaces `window.__obDraft` with module state). `tournament-overlay.ts` owns `showTournament`, `renderTournament`, `matchHtml`.

- [ ] Steps: as Task 14 → commit `"Move onboarding, profile, credits, settings and tournament overlay into modules"`.

---

### Task 16: `game/` state, session, effects bridge, loop; import-direction test

**Files:**
- Create: `src/game/state.ts`, `src/game/session.ts`, `src/game/effects-bridge.ts`, `src/game/loop.ts`, `src/game/settings-store.ts`
- Modify: `src/legacy/app.js` (should now contain only glue: globals, `newGame`, `gameOver` orchestration, `handleEvents`, `step`, `loop`, `boot`)
- Test: `tests/unit/architecture/import-direction.test.ts`, `tests/unit/game/effects-bridge.test.ts`

**Interfaces:**
- Produces:
  - `state.ts`: `export interface Session { match: MatchState; hud: HudState; resolvedColor: [ColorName, ColorName]; ballStyle: number; pausedFrom: Phase | null; streak: Streak; tour: Tournament; profile: Profile | null; profiles: Profile[] }`, `export interface UiState { menuMode; profileFrom; settingsFrom; pfTab; pfDirty }`, `export interface AppState { settings: Settings; session: Session; ui: UiState }`, `export function createAppState(settings: Settings): AppState`.
  - `settings-store.ts`: `export function collectSettings(app: AppState): Settings` and `export function applySettings(app: AppState, s: Settings): void` (the assignment block from Task 5's boot).
  - `effects-bridge.ts`: `export interface EffectSinks { audio: typeof import('../audio/sfx'); beep; buzz(ms): void; particles; confetti; hud: HudState; onPoint(ev): void; onGameOver(ev): void; onSetEnd(): void; onAutoRestart(): void; rand: () => number }`, `export function handleSimEvents(events: SimEvent[], sinks: EffectSinks, fx: FxFlags): void` — the switch from Task 6 moved here verbatim.
  - `session.ts`: `newGame(app, deps)`, `pauseGame`, `resumeGame`, `gameOver(app, winner, deps)` (streak + profile + tournament bookkeeping order as legacy 870–887), `matchConfig(app): MatchConfig`.
  - `loop.ts`: `export function startLoop(tick: () => void, draw: (frameMs: number) => void, speedFactor: () => number): void` with the accumulator (`DT = 1000/60/speedFactor()`, `acc += min(100, now-last)`), FPS bookkeeping passed to `draw`.
  - `import-direction.test.ts`: reads all `src/**/*.ts` with `node:fs`, for the browser-free set in Global Constraints asserts no import path contains `/render/`, `/ui/`, `/audio/`, `/fx/`, `/input/`, `/game/` and no source text matches `/\b(document|window|localStorage|Math\.random|new Date|setTimeout|requestAnimationFrame|CanvasRenderingContext2D)\b/` outside type positions (allow `import type`).
  - `effects-bridge.test.ts`: with fake sinks recording calls, `hit smash → thump then noiseBurst then buzz(25) in that order`, `point → jingle, buzz, particles, quip picked with rand`, `autoRestartDue → onAutoRestart`.

- [ ] Steps: tests → implement → rewire → `pnpm check && pnpm test:visual` → commit `"Add game session, effects bridge and fixed-step loop"`.

---

### Task 17: Retire `legacy/app.js`, split CSS, finalize

**Files:**
- Delete: `src/legacy/app.js`
- Create: `src/styles/base.css`, `src/styles/typography.css`, `src/styles/controls.css`, `src/styles/screens/*.css` (one per screen group), `src/styles/tournament.css`, `src/styles/touch.css`, `src/styles/index.css` (imports in original order), `CLAUDE.md`, `TODO.md`, `KNOWLEDGE.md`
- Modify: `src/main.ts` (bootstrap per spec §6.9), `README.md`, `tsconfig.json` (remove any `allowJs` added earlier)

- [ ] **Step 1: Move remaining glue into `src/main.ts`**

`main.ts`: `import './styles/index.css'`, create repo, `await` loads, `applySettings`, mount screens, `applyColors(true)`, `openMenu('start')`, `resize`, `resetPositions`, `document.fonts.load`, `startLoop`. Order exactly as spec §6.9 with a numbered comment per step. Delete `src/legacy/`.

- [ ] **Step 2: Split CSS**

Cut `legacy.css` into the listed files at rule boundaries, no rule edited except deleting `#ui-unused`, `#ui.hidden`, `#ui>*`, `.gear`. `index.css` imports them in the original order so cascade is unchanged. Delete `legacy.css`.

- [ ] **Step 3: Strictness sweep**

Run: `grep -rn "ts-nocheck\|: any\b\|as any" src` → only `// legacy:`-commented `any` outside sim/storage; zero `ts-nocheck`.

- [ ] **Step 4: Full check**

Run: `pnpm check && pnpm test:visual`
Expected: PASS, all scenarios.

- [ ] **Step 5: Manual smoke flow (Playwright script, committed as `tests/visual/smoke.spec.ts`)**

Real clock (no determinism script): onboarding → create profile → bot match → let it run 5 s → Escape → resume → menu → settings toggle sound → profile stats tab shows 0 games (not yet finished) → no `pageerror`. Mobile project: touch `#stick` drag moves blob 0 (`__wb` is gone; assert via screenshot diff between before/after instead, ratio > 0).

- [ ] **Step 6: Project docs**

`CLAUDE.md` (project): stack, commands, module rules (import direction, sim purity, storage via repository), pointer to `TODO.md` and `KNOWLEDGE.md`, pointer to spec/plan. `KNOWLEDGE.md`: decisions D01–D12 summarized + the legacy quirks preserved on purpose (predict duplication, `pickPlan` in `resetPositions` without isBot check, `playSeconds` counts sim time, random order not preserved). `TODO.md`: follow-ups (noUncheckedIndexedAccess for sim, WebKit visual project, CloudRepository, split `BlobCosmetic` out of sim state). Update `README.md` folder map.

- [ ] **Step 7: Commit**

```bash
git add -u src/legacy
git add src/main.ts src/styles tests/visual/smoke.spec.ts CLAUDE.md TODO.md KNOWLEDGE.md README.md tsconfig.json
git commit -m "Retire legacy monolith; split styles and document module rules"
```

---

## Self-Review Notes

- Spec coverage: §6.2 folders → Tasks 4–17; §6.3 sim → 6; §6.4 state → 16; §6.5 storage → 5; §6.6 UI → 13–15; §6.7 render → 11; §6.8 input → 12; §6.9 bootstrap → 17; §7.1–7.3 → Tasks 1–3, 16, 17; §7.4 manual touch run → Task 17 step 5 (automated stand-in; the real-device check is left for the user, noted in TODO.md).
- Type names used across tasks: `MatchState`, `MatchConfig`, `PlayerInput`, `Control`, `SimEvent`, `Settings`, `Profile`, `ProfileStats`, `Streak`, `Tournament`, `TourPlayerSeed`, `SaveRepository`, `ScreenRouter`, `UiContext`, `ScreenHandle`, `HudState`, `FxFlags`, `ColorName`, `GameMode`, `Device`, `Rng`.
- Known open point for implementers: Task 10 `landT` timing must be verified against legacy before choosing same-tick vs previous-tick land events; log it.
