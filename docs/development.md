# Development and structure

[Documentation](README.md) · [Setup and commands](../README.md)

<a id="ordnerstruktur"></a>
## Structure

```
index.html                 <head>, <canvas>, mounts, <script type="module">
src/main.ts                entry, calls app/
src/config/                constants, difficulty, rules, shared state types
src/data/                  colors, names, quips, countries, achievements, items
src/i18n/                  language tables and lookup
src/sim/                   deterministic simulation: blob, ball, collision, rules, match, bot
src/storage/               SaveRepository, localStorage, Memory, codecs, pure upgrades
src/tournament/            model, bracket, records
src/profile/               model, achievements, stats, quests, shop, economy rules
src/net/                   lockstep, signalling and WebRTC client, handshake
src/game/                  app state, session, loop, effect bridge
src/audio/                 AudioContext, buses, SFX, menu sounds, menu music (music/: the track and its licence), recordings of the ball, the players, the whistle, the crowd, the arena backgrounds, the menus, gold and level-up (sounds/: files and their licences)
src/fx/                    particles, confetti, clouds, gimmicks
src/render/                Canvas: view, background, net, blob, ball, HUD, text, skins
src/input/                 keyboard, pointer, touch sticks, devices
src/ui/                    router, keyboard navigation, components, screens
src/app/                   wiring and bootstrap
src/styles/                CSS
packages/server/           API, signalling, match verification, migrations (Fastify + PostgreSQL)
packages/shared/           wire contract shared by client and server (`@wobble/shared`)
tools/ui-library/          interactive UI, asset and sound catalog (see ui-library.md)
build/                     Vite build helpers: first-load budget, SEO files, language entries
scripts/                   gate, asset, docs and check scripts
deploy/                    production compose, Caddyfile, env template
tests/unit/                Vitest: sim, rules, bot, storage, UI, architecture (`tests/unit/deploy/` runs after all others, see `vite.config.ts`)
tests/visual/              Playwright: pixel comparisons and smoke specs
tests/engines/             cross-engine sim and WebRTC harness
tests/accounts/            Playwright specs for accounts against a live server
tests/assets/ tests/deploy/ tests/ui-library/ tests/turn-local/   further suites
tests/fixtures/            golden fixtures and generation scripts
legacy/                    frozen original, reference source
```

`storage/profile-codec.ts` delegates equipment normalization and old-profile upgrade selection to `storage/profile-upgrades.ts`. It resolves old-skin ownership, historical balls and color unlocks without writes. Repositories retain write/retry logic; sync persists upgrades through its guarded outbox. Device mapping remains in `storage/input-migration.ts`.

[Stats sync](stats-sync.md) defines declarative field rules and separate gold settlement for merged guest achievement claims. Accounts use the server ledger.

`createAppState` receives `rng` and `createFxState`. `src/app/host.ts` supplies the factory from `src/fx/state.ts`; `game/` imports no effect logic. Shared contracts live in `src/config/fx-state.ts` and `src/config/gimmick-state.ts`; re-exports preserve existing type imports from `fx/`.

`src/config/online-result.ts` classifies online endings for both results and reward streaks. Departure, AFK and pause forfeits take precedence. The court winner counts only for end reason `over`; only this played-out result repeats sets and stats on the board. Every new `OnlineEndReason` needs an exhaustive classification or typecheck fails.

## UI, artwork and audio

Run `pnpm ui:library` to browse screens and components. Use **Assets** for artwork and **Sounds** for audio. Follow the [library contribution workflow](ui-library.md#library-first-contribution-workflow) when adding a screen, asset family, sound or variation. The catalog reads production registries and uses the same renderers and audio as the game.

## First-load budget

`node scripts/check-size-budget.mjs` checks an existing production build in `dist-cloud/` (`pnpm build:cloud`); `--dist <folder>` selects another build. It measures the form players download: the build with `VITE_API_ORIGIN=/api`, as the deployed image has it. The account code makes its first load about 20 KB larger than a plain `pnpm build`, so the check rejects a build without that address, and test builds with `WB_DEBUG_HOOK=1`. `pnpm check:size` is the one command for the production build and this limit: it builds that form into `tests/visual/__out__/prod-dist/` and checks it, leaving `dist/` and `dist-cloud/` as they are. `pnpm check` runs it, and the gate runs `pnpm check`.

The build writes `.vite/first-load.json` from the import graph. The check splits what a visitor loads into six stages. Each stage has one limit in `build/first-load-budget.json` (`stages.<stage>.gzipBytes`, bytes, not KiB), and every row of the stage must stay under it:

| Stage | One row per | Counts |
| --- | --- | --- |
| `menu` (S1) | document and browser language: every root visit and every language URL in every browser language | HTML, entry, bootstrap, wiring and their static imports, startup language tables and fallbacks, chunk CSS, HTML preloads, fonts the page draws |
| `game-view` (S2) | chunk of match-only code (`GAME_VIEW_MODULES` in `vite.config.ts`): `src/app/game-view.ts` loads behind the wait of every match start (#2088); `src/app/online-match-code.ts` and `src/app/online-connection.ts` load before an online attempt opens its connection (#2980) | the chunk, its static imports and CSS, minus the menu's entry and boot chunks |
| `screen` (S3) | lazy screen (`src/ui/screens/<name>.ts` behind a dynamic import) | same, per screen; a chunk two screens share counts in both |
| `language` (S4) | start part and late part of each language's texts, and the small parts of the playtest and of a team match | the part's chunk and its imports outside the menu's entry and boot chunks |
| `admin-texts` | the admin texts of each language (#3129) | the part's chunk, as for `language` |
| `parts` (S5) | skin part file (`src/render/skins/parts/<name>.ts`, loaded on demand since #2091) | the part chunk and the helper chunks it imports, minus the menu's entry and boot chunks |

Texts come in parts per language (#2951). `src/i18n/lang/<code>/start.ts` is in the first load. `late.ts` holds what only the late screens show (`achievements`, `board`, `bonus-run`, `cosmetics`, `cup`, `late-screens`, `quests-late`, `ranked`, `referral`, `watch`); it loads with the first late screen or while the menu is idle, and a late screen waits for it. Put a new text of a late screen in one of those files. `tests/unit/i18n/late-texts.test.ts` fails when code of the start uses a late key. The toast of an unlocked achievement can come on the home screen, so it waits for the late texts (`withLateTexts`, #3122).

A part of its own holds texts that few players see: `playtest.ts`, `team.ts` and `admin.ts` (#3129). It loads with its screen (`loadAdminTexts` in `src/app/wire/screens.ts`), and every language chosen later brings it along. New admin texts go in `src/i18n/lang/<code>/admin.ts`, with their context in `src/i18n/context/admin.ts`. Only `src/ui/screens/admin*.ts` and the components they alone use may show them, which `late-texts.test.ts` checks. The name of the admin row in the settings (`admin.title`) is a late text and stays in `late-screens.ts`.

Styles come in two parts as well (#3046). `src/styles/index.css` is in the first load. `src/styles/late.css` holds the styles that only late screens use, and `src/styles/late-collection.css` those of Goals and the wardrobe (a second file for the size limit). It loads as one file, so its order stays fixed, and every late screen waits for it (`src/app/late-styles.ts`). Put the styles of a new late screen there. The same test fails when a rule of it matches something the start can show.

Each file is gzipped separately at level 9 and counted once per row. Fonts: a font the HTML preloads always counts. A face that only CSS names with a `unicode-range` counts when the table of the language the page shows has a character that face draws. Faces of one family are tried last-declared first, so `ı` and `œ` go to the latin face and fetch no latin-ext. Today only `pl` and `tr` pull latin-ext. Other local CSS resources always count.

Reading a failure: `OVER BUDGET: <stage> <row> by <n> gzip bytes` names the stage and row, then lists each file with its size. `NO STAGE: <file>` means a chunk loads after the menu but `stageOf` in `vite.config.ts` places it in no stage; add the module to a stage there instead of loading it unbudgeted. Changing a limit requires a reviewed `gzipBytes` change for that stage and a commit, without renewing image references. Limits start at the worst measured row plus a stated margin (menu: 5,000 bytes; screen, language, admin-texts, parts: 10%, rounded up to 1,000 bytes; admin-texts counts the texts of #3096 in). The menu limit is 576,600 bytes for the deployed form, set in #3247. The gzip size depends on the zlib version: a build is about 2,400 bytes larger on Linux than on macOS. The limit is the size of the largest row on Linux, about 571,500 bytes with the movable touch controls, plus the 5,000 bytes, rounded up. Current limits: `build/first-load-budget.json`.

<a id="zeichenrate-und-feste-ticks"></a>
## Drawing and fixed ticks

`src/game/loop.ts` separates Canvas paints from fixed ticks. Bootstrap chooses using post-tick state. Decision: [#1879](https://github.com/l4ci/wobble-beach/issues/1879).

| State | Draw rate | Reason |
| --- | --- | --- |
| Paused match, including local/remote online pauses | 30 Hz | Clouds and beach decorations keep moving without full display rate. |
| Game over, including ended online sessions | 30 Hz | Confetti and decorations remain animated. |
| Canvas fully hidden by an opaque screen | Keep scene rate; no extra occlusion detection | No current screen qualifies: menu cards and game/tournament boards have translucent scrims. |
| Idle menu | Keep #827 cap | Character/decorations remain smooth: minimum 12 ms gap, about 60 Hz on 60/120-Hz displays, 72 Hz at 144 Hz. |
| Playing, reconnecting, replay | Keep existing rate | Only idle match states draw less often. |

The 30-Hz scheduler carries paint remainders to average 30 Hz even at 144 Hz. Rate changes paint immediately without resetting tick accumulation/interpolation. Ticks (60 Hz times speed), other frame work and `afterFrame` continue. The frozen test clock bypasses paint caps, drawing every tick with alpha 1. Pixel references stay unchanged. Real-device battery life has not been measured.

## Parallel browser tests

Each Playwright run uses 2 parallel tests unless `PW_WORKERS` (1 to 4) says otherwise. All runs of the checkout, in every worktree, share a limit of 4 browser workers at once (`WB_BROWSER_WORKERS`, `0` turns it off; pool in `.rota/tmp/browser-slots` of the main checkout). A run over the limit waits in `globalSetup`, first come, first served, and names the holders on stderr. While a train keeps its workers, a waiting run that fits the free workers starts before a larger one that cannot: a run with `PW_WORKERS=3` or `4` waits until the train ends without holding back the 2-worker runs behind it. `pnpm gate`, and `affected-specs --run` inside a merge train (or with `WB_BROWSER_RESERVE=1`), keep 2 workers (`PW_WORKERS`) for their whole run, also between suites, and their suites draw on them. A killed run's slots free themselves: an entry counts only while its pid runs with the start time it recorded.

## A red step in the gate

`pnpm gate` runs every step whose needs passed, also after a red one, and ends red. A need is a build: when it fails, the steps that load it do not run. `deploy` only starts after `accounts` because both use the same port; a red `accounts` does not hold it back. Inside one step the commands still stop at the first failure. The summary names each step that did not run and why (`visual: not run (needs build-cloud, which failed)`), the history keeps the same in `notRun`, and `pnpm gate:history` counts them. Ctrl-C stops the whole run at once.

## A second machine

`pnpm gate --remote` runs a part of the browser tests on a second machine while this one runs the rest. Without the flag nothing changes.

The second machine gets the Chromium tests of the visual, UI library and engine suites and the whole accounts suite. Safari, the picture comparisons, `check`, assets and deploy stay here. Some Chromium tests also stay, because they compare with the reference pictures or measure letters and emoji that Linux draws differently. `LOCAL_ONLY` in `scripts/gate-split.mjs` lists them with the reason, and a unit test fails when a spec with a picture comparison is not in it. Reference pictures and tolerance are the same as without the flag.

Before it starts, the gate asks Playwright for the full list of each suite and gives every test to one machine. Afterwards it compares the tests that ran with that list. A test that did not run, or ran twice, makes the gate red and is named in the summary. So does a test that was skipped on the second machine only: add it to `LOCAL_ONLY`, or to `REMOTE_SKIPS` when it skips here too.

The second machine tests the same commit, sent as a git bundle over the connection. It checks the tree before the first step and after each one. Uncommitted files keep the whole gate on this machine. If the tree here is another one at the end, the gate is red. The summary and the history (`tree`, `machine` per step) say what ran where.

When the second machine does not wake up, cannot install, is silent for 90 seconds or ends a step without a complete record, its unfinished steps run here, also after a red step, and the output gives the reason (`! visual-away did not finish on ...`). A failed test there is red, like a failed test here.

### Setup

The second machine needs Linux with git, Node, pnpm, `flock` and Playwright's Chromium, and a clone of the repository that only the gate uses. Its settings are in `~/.config/wobble-beach/gate-remote.json`, or in the file `WB_GATE_REMOTE` names. Never commit that file.

```json
{
  "name": "box",
  "run": "ssh -o BatchMode=yes user@host \"bash -s\"",
  "directory": "~/gate-remote",
  "wake": "sh ~/.config/wobble-beach/wake.sh",
  "pause": "sh ~/.config/wobble-beach/pause.sh",
  "resume": "sh ~/.config/wobble-beach/resume.sh"
}
```

`run` must start a bash there that reads its script from stdin. `wake`, `pause` and `resume` are optional and run here: `wake` ends with 0 once the machine answers, `pause` stops its idle sleep and should end by itself after a few hours, and `resume` takes the pause back after the run. More optional keys: `port` (24300, first of 40), `lockWaitSeconds` (600), `silenceSeconds` (90) and `maxMinutes` (90).

Runs that use the second machine at the same time wait for each other on the lock `.git/gate-remote/lock` in that clone (`flock`). Other scripts that load the machine should take it too.

`pnpm gate --remote --plan` prints the split without starting anything. For the merge gate and the train, add `--remote` to the `pnpm gate` command of `test.full` in the local rota settings.

## Memory server fixtures

Use `memoryWorld()` from `packages/server/src/memory-world.ts` for paired in-memory auth and document stores:

```ts
const { store, auth } = memoryWorld(() => now);
```

The pair shares live-session checks, deletion fencing and linked-device counts at construction. Direct store tests need no route registration. The first four arguments match `memoryStore` (clock, ledger, referral options, economy config); an optional fifth argument supplies the account-number draw. Standalone `memoryStore` and `memoryAuthStore` remain available for guest-only and auth-only tests.

## Room and signalling soak test

`pnpm -F @wobble/server soak` starts a local server on a free loopback port, never a deployed server. Real WebSocket clients exercise clean/abrupt disconnects, seat-token reconnects, Quick Match, abandoned rooms and an unresponsive ping peer. A fake server clock (`signal: { now, idleMs, pingMs }`) compresses expiry and 60 s seat reservations into seconds. It runs outside `pnpm check` and the default gate. Environment: `SOAK_SECONDS` (120), `SOAK_SLOTS` (100 concurrent slots; far more exhaust local ports), `SOAK_HEAP_MB` (64).

After load ends, passing requires: no issued code remains joinable (no room/seat-reservation leaks); 0 connections; all app intervals cleared after `app.close()`; heap growth since the first round ends at most `SOAK_HEAP_MB` (requires `--expose-gc`, set by the script); no unhandled errors or failed scenarios. Otherwise exit 1.

The normal server suite runs `packages/server/test/signal-soak.test.ts`, a short deterministic variant without heap checks.

<a id="webrtc-engine-test"></a>
## WebRTC engine test

`pnpm test:engines` compares two browser contexts over WebRTC with a Node replay. Both peers must complete every tick without desync and exactly match Node's checksum. Only ICE pair types `host` and `srflx` pass; failures name the detected type, including TURN (`relay`).

The harness and the app get their STUN server from the signalling server (`stun`, [deploy.md](deploy.md#stun-for-direct-connections-2935)). The test server names one that never answers, so these specs also show that players in one network connect without it. When the server issues TURN credentials: [Online](online.md#turn-relay-und-gemeinsame-adressen). Initial connections and reconnects with under 150 seconds remaining wait at most 2000 ms within their connection deadline for the correlated `turn` response, buffering signals meanwhile. An empty credential pool, exhausted address budget or browser TURN quota error 486 shows a notice and continues over STUN. Only the server creates TURN credentials; never use client constants. See [TURN relay](deploy.md#turn-relay) for local setup/external reachability tests.

The [local TURN browser proof](../tests/turn-local/README.md) uses isolated Docker coturn with the real signalling/WebRTC modules. It forces relay ICE, checks credentials only after pairing, and exchanges DataChannel ping/pong. It is separate from the normal cross-engine run.
