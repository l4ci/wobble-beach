# Architecture

How the game is built, and why: detail too deep for `AGENTS.md`. Learnings from work rounds live in `.rota/KNOWLEDGE.md`.

## Architecture

Layer ranks, import direction and browser-free rules: AGENTS.md "Module rules", enforced by `tests/unit/architecture/import-direction.test.ts`. Folder contents: `docs/development.md#ordnerstruktur`. Additions:

- `storage`: `SaveRepository` (`storage/repository.ts`): `save*`/`deleteStats` return `SaveResult`, and `app/persistence.ts#reportSave` shows a toast at most every 10 s.
- `game`: `state.ts` (app state), `session.ts`, `effects-bridge.ts`, `loop.ts`, `settings-store.ts`.
- `ui` gets actions via the `UiContext`.

Sim purity (rules in AGENTS.md): the injected `Rng` is drawn only in `sim/bot.ts` and `sim/match.ts`; `sim/rng.ts` exports `mathRng`. `game/`, `fx/` and `render/` get `rand`/`Rng` from `app/`. `ui/screens/*`, `ui/components/spinner.ts`, `audio/context.ts`, `audio/hit-voice.ts` and `app/` call `Math.random` directly.

Persistence: the codecs (`settings-codec`, `profile-codec`) validate and migrate; callers always get valid data (D10). Profiles are pure identity (`bv.identities`); stats live per profile in `bv.stats.<id>` (`stats-codec`); achievements derive from stats and inventory. `mutateWithUnlocks` wraps tier snapshot, mutation and comparison; it neither saves nor fires toasts. `bv.profiles` and `bv.profile` are frozen migration sources: `KvRepository.loadProfiles` migrates once, `bv.identities` is the commit marker, and the sources are never written (a revert still reads them).

Cloud backup (#10, D18): tournament players and settings stay local. Profiles, stats and streaks go as documents (`profile:<id>`, `stats:<id>`, `streak:<level>`) via `SyncingRepository` to `packages/server` (Fastify + Postgres, last-write-wins on `updatedAt`). The client enables this only with `VITE_API_ORIGIN` (`app/host.ts`, `app/cloud.ts`); without it, `repo` is the plain `LocalStorageRepository` and the pixel build is unchanged. The device secret lives in `bv.sync.token`. Several tabs: `app/tabs.ts` picks one owner per Web Lock; only it talks to the server (create device, seed, pull, push, takeover). The others only mark in `bv.sync` (merged, #104); the owner picks that up via the `storage` event. Without Web Locks the page stays local. If the secret is missing while `bv.sync` exists, the owner resets the sync state (`reset`) and seeds again. On a 401 the session forgets the secret, creates no new device and stops trying; only the next boot registers a device and uploads everything (a device with a clean state needs two boots: the first learns of the 401 on pull). `SyncingRepository.saveProfiles` applies only the changes in the caller's list to the stored list, so a stale live state cannot delete other profiles; the live list is not refreshed after a takeover (remote profiles appear on the next boot). The server limits documents, bytes (per device) and devices (`MAX_DOCS_PER_DEVICE`, `MAX_BYTES_PER_DEVICE`, `MAX_DEVICES`) and answers 507 above them, storing nothing. Restore on a new device and account sync: [Accounts](accounts.md). Clock skew: a device whose clock runs ahead wins permanently. The `offline boot` smoke test runs against `dist-cloud` (`pnpm build:cloud`).

Account storage: `AccountRepository` owns reads and transitions of `bv.accounts.v1`, including the guest cloud hold, device bindings, recovery selection, activation and sign-out. Account sync and identity use its narrow live readers; guest sync uses its static ownership guard and locked deletion transition before an account repository instance exists. Root decoding and transitions are private to the repository; `account-root.ts` contains the storage key and types, and `account-data.ts` contains pure collection helpers. Guest writes and account handover share the browser storage lock. The saved format and codecs stay unchanged.

Settings: `defaultSettings()` (`storage/settings-codec`) is the single source for the field list and defaults. `Session` inherits the fields of `Settings` (except the audio fields `muted`, `volume`, `ambienceVolume`, `uiVolume`, `musicVolume`, and `tourFormat`); `encodeSettings`, `collectSettings` and `applySettings` iterate the field list. A new field needs: type, default, decoder validation. `targetScore` is `config/rules.targetScore(turbo)`, not a field.

UI: screens fully re-render, as in the original (D03).

Screen identity: `config/screens.ts` declares each screen's id, route (static path or dynamic strategy), Back control and primary focus target. `ui/screens/defs.ts` adapts that record with `screenDef(id)`; screen modules keep their existing definition exports, and lazy wiring reads them without loading a screen module. Browser-dependent focus resolvers stay in this UI adapter. Registry and catalog tests catch missing, duplicate or unknown definitions; navigation keeps its existing Back and dismiss transactions.

## Decisions

One line per decision.

- D01 Original lives in `legacy/Wobble Beach.html`, frozen.
- D02 Vite + Vitest + Playwright; import rule as a Vitest test. ESLint added later (`eslint.config.mjs`, `pnpm lint`).
- D03 No UI framework.
- D04 Design document taken as the base without sign-off.
- D05 pnpm 11.
- D06 Playwright runs Chromium and WebKit: the visual suite has `webkit` and `webkit-mobile` projects; `test:engines` compares Chromium, WebKit and Node.
- D07 `strict`, but `noUncheckedIndexedAccess: false`.
- D08 Random draw order versus legacy not preserved; visual tests use constant randomness.
- D09 `stepMatch` contains the frame counter, input consumption and the menu early return.
- D10 Repository returns validated data; codecs live in `storage/`.
- D11 Instrumented legacy copy for golden values (`gen:golden`), not committed.
- D12 Strangler instead of big bang; every task ended with a green comparison.
- D13 Execution by subagent with a review per task.
- D14 Constant randomness and fixed `ballChoice` in the visual test (see below).
- D15 Work on branch `refactor/modular`; merging is the user's call.
- D16 Legacy IIFE ends at line 3166; note only.
- D17 `coopUseProfile: false` has no effect, as in the original.
- D18 Tournament players stay local (#10): `SaveRepository` loads them with `loadTourPlayers`, and `loadSettings(defaults?)` takes defaults; the method list is in `storage/repository.ts`.
- D19 Streak cache in memory; a second tab does not see changes live.
- D20 Auto-restart stays in the sim (`matchRestarted`, `tournamentDue`).
- D21 `BlobState.cos: BlobCosmetic` is render-only cosmetics and not part of the net state; the sim `face` is removed (#2).
- D22 Decor reads `frame + 1`; the `gameOver` event carries a snapshot of the match stats, so a same-tick collision cannot change what profile and tournament record.
- D23 German reason strings in the sim.
- D24 Bots mode has a golden fixture (`tests/fixtures/golden/bots-vs-bots.json`), checked by `tests/unit/sim/bots-golden.test.ts`. Since #770 the bot fixtures (`bot-control.json`, `bots-vs-bots.json`) come from the new sim, no longer from `legacy/`: bots wobble, hop and react to points (extra Rng draws). Re-record with `RECORD_BOT_GOLDEN=1 pnpm vitest run tests/unit/sim/record-bot-golden.test.ts`. `rally-2p` and `rules` stay legacy fixtures. `tests/unit/sim/bot-strength-{easy,medium,hard}.test.ts` measure strength against the pre-#770 bot (45 to 55 %).
- D25 Sandcastle landing reaction enabled (#15); see Intentional deviation.
- D26 CSS animations frozen in the visual harness.
- D27 Intentional deviation, see the section below.
- D28 Screen-local navigation state stays in the screen module, not in `game/state.ts`.
- D29 Draw rate (#827): no cap in play (120 Hz stays); in the menu phase at most ~60 draws/s (`MENU_DRAW_MIN_MS` = 12 ms in `game/loop.ts`: between 8.3 ms at 120 Hz and 16.7 ms at 60 Hz, so jitter never halves 60 Hz). Addendum #1879 (paused and finished matches at 30 Hz, no occlusion detection, ticks and `afterFrame` keep running, frozen test clock draws every tick): [Development](development.md#zeichenrate-und-feste-ticks).

## Legacy quirks, kept on purpose

Original behaviour, not refactor bugs. Change only on explicit request.

- **D17:** `coopUseProfile: false` keeps `['__active', null]`. The flag has no effect.
- **D20:** Auto-restart runs in the sim in the same tick. The host reacts to `matchRestarted`/`tournamentDue` before drawing.
- **D21:** `updateBlob` still updates `cos` in the same physics pass and order. The start values `shrinkT: 0`, `landT: -1`, `atWall: false` are equivalent to the fields legacy omitted.
- **D22:** Decor sees `frame + 1`. In the game-over tick the second blob can still touch the ball; the profile records the stats before, the HUD shows them after.
- **D23:** Reason strings ("Netz", "Aus" …) are German and part of the sim events.
- **Predict duplication:** `sim/predict.ts` recomputes the ball's wall and net bounce instead of reusing the ball physics, as in the original; bot prediction only approximates real physics.
- **`pickPlan` in `resetPositions`** runs without an `isBot` check.
- **`playSeconds`** counts sim time, not wall-clock time.
- **Random draw order** versus legacy is not preserved (D08). Only the constant-random test is comparable.

## Intentional deviation

- **Net squeeze (#2323):** Sim version 7 preserves the incoming side for movement below the net top and resolves net contact again after player contact. When a ball is squeezed against the post, the player yields the minimum horizontal space needed to clear both collision circles and stops moving into it. The net correction adds no ball height or velocity. Ordinary post and round-cap bounces keep their coefficients. Versions 4–6 retain the original collision order and side selection, including the squeeze, so stored replays keep their checksums. The public reproduction and its tick-2517 state are frozen in `tests/fixtures/replays`; the version-4 legacy and bot golden fixtures stay frozen. Re-record current canonical conformance fixtures with `UPDATE_CONFORMANCE=1 pnpm exec vitest run tests/unit/profile/canonical-match.test.ts`, then run it again without the flag. Cross-engine determinism includes the squeeze reproduction under both versions.

- **Bot serves (#2158):** Sim version 6 keeps the server within contact range until its first touch and skips opponent-shot misreads for that toss. Easy lobber's aim-noise factor rises from 0.2 to 0.4 (9.8 to 19.6 px) to keep its point share balanced after serves improve; other levels, shot-plan weights, reactions and movement stay unchanged. Versions 4 and 5 retain their original bot serves and precision for replay compatibility; the version-4 bot golden fixtures stay frozen. `tests/unit/sim/bot-serve.test.ts` reports untouched serve losses for every personality and level and compares rally controls and random draws against version 5. `BOT_BALANCE_REPORT=1 pnpm exec vitest run tests/unit/sim/bot-balance-report.test.ts` reports all personality/level point shares and checks easy classic over 2,000 matches.
- **D25:** Legacy checked `landT === frame` before writing `landT`, so the reaction never fired. Now the sim event `land` feeds the sandcastle via the sink `landNear` → `reactToLanding` (`fx/gimmicks/index.ts`, `fx/gimmicks/castle.ts`) in the same tick (#15). The worm has no landing reaction.
- **D27:** The loop start time is set in `startLoop`. The original caught up to 6 ticks on the first frame (invisible in the menu). To revert: measure the start time at module start and pass it to `startLoop`.

## Skins & faces

- **Anchors:** parts hang on `hair`, `head-top`, `eye-line`, `mouth`, `neck` or `body` (`render/skins/geometry.ts`, `anchorFrames`). The scalar mapping stays √(sx·sy)·shr with head tilt. Lei and both belts also use the optional `PartFrame.bodyScale` axes: `body-transform.ts` applies T(anchor) · S(body axes including shrink) · R(local tilt). Only these three parts use the helper; Goldchain stays scalar. Hand frames without body axes keep the scalar mapping. The contact sheet includes both corner projections, as `neck` carries both draw paths. Parts may extend past the collision circles; the sim knows nothing of them.
- **Checking body-bound parts:** `ROTA_PORT_BASE=<free port> node scripts/check-body-parts.mjs` measures the real canvas output against the body fill without outline, at 4 raster pixels per world pixel. Seven sheet states plus narrow/tall with both tilts and shrink variants run over both facing directions and the whole head-shape registry. Opaque outside pixels (alpha ≥128), alpha fringes and weighted outside area are checked separately. Stored control hashes pin a fixed, named part list (`CONTROL_PARTS`) and the face; new catalogue parts do not break them; after an intended change, `--write-baseline`. The overhang of `leatherbelt`/`piratebelt` is fixed as `KNOWN_OVERHANG` (maintainer decision 2026-11-20: belts may cover the outline); a worse value or overhang of any other part fails. Runs in `pnpm test:assets` (`tests/assets/body-parts.test.mjs`). `--measure` writes measurements without fit assertions. Slot limits and sheet labels are independent of this.
- **Figure painting:** `render/skins/figure.ts` owns the rear parts → body → face → front parts sequence shared by game blobs, item/set thumbnails and contact-sheet tiles. Callers supply geometry, anchor frames and skin; they retain shadows, crops, set balls and sheet diagnostics. Flat previews keep their existing paint style; the Leprechaun, Easter bunny and Gingerbread set thumbnails use the game's patterned body paint (#2251, #2291).
- **Constant outline:** the shared figure painter fills the game body, shadow band and highlight as Path2D, clipped to the body path (one path from `body.ts`, head arc from the `HeadShape`). The game outline (2.6 px) is stroked after the transform's `restore`, so its width stays constant under any squash/stretch. Contact-sheet tiles retain their scaled flat outline. Everything in its own save/restore.
- **Palette:** `data/colors.ts`, `PALETTES` is a literal table. Line = HSL L −20/S +8, shadow = L −12. White is fixed (`#9aa3ad`/`#d6dde4`, no highlight). `paletteFor(fill)`.
- **Face state machine:** `game/faces.ts`, kinds neutral/jump/smash/lost/cheer, priority cheer > lost > smash > jump > neutral. `framesLeft` −1 means "until reset". Ticks run in `tickGame`, except when `phase === 'paused'` (the face freezes during pause). The bridge (`effects-bridge`) sets states on jump, landing, hit (smash 20 ticks), point, set end, game end, serve, next set, restart. Renderer and winner confetti read the host faces; the sim no longer knows `face` (#2).
- **Skin data flow:** `Profile.skin` (`SkinRef`; the codec cleans it on load via `normSkinRef` from `data/items.ts`) → `game/skins.ts` (`assignSkins` in `newGame`, `assignMenuSkins` in `toMainMenu` and `applyProfileToPlayer1`; the menu writers do nothing outside the `menu` phase, so a late purchase answer leaves a match alone; names and devices stay too, `applyProfileToPlayer1` then only stores the colour pick of the profile's own side, and `newGame` reads that pick and the profile names; versus a bot it takes the profile colour itself, because career and weekly event starts skip the setup) → `Session.skins` → host → renderer. `resolveSkin` in `render/skins/registry.ts` calls the same `normSkinRef` (one validity rule: the catalogue) and only looks up drawings; unknown head shape → `bumps`, unknown parts are dropped.
- **Ball contact feedback (#2301/#2303/#2298):** `app/frame.ts` observes confirmed contact events through `game/effects-bridge.ts` and samples the confirmed ball velocity for audio. Replay playback uses the same presentation path; seeks and new matches reset transient motion. `fx/impact-motion.ts` keeps squash and smash shake outside `MatchState`: flattening is capped at 20 %, preserves area, and recovers over 12 match ticks (200 ms); smash shake is capped at 3 CSS pixels horizontally and fades over 10 ticks (167 ms). The renderer deforms the spinning ball artwork while keeping its shadow and trail in world space, and shifts court objects while the background, canvas HUD and HTML controls stay fixed. Reduced motion disables shake. No collision, hit-stop, simulation RNG or checksum fields change.
- **Hit voices:** `audio/hit-voice.ts` maps confirmed outgoing speed from 0 to 24 world units per tick to a 12 dB gain range and a 2-semitone pitch rise. Three envelope/filter recipes exclude the previous recipe across players and smash types, with audio-local randomness adding ±4 % pitch and ±1.5 dB gain. Smash hits retain their lower tone and stronger attack. The [sound library](ui-library.md#sound-library) has soft/fast examples and a six-hit comparison sequence.
- **Recorded sounds (#2877, #2878, #2879):** `audio/recordings.ts` loads the takes in `audio/sounds/` into decoded buffers (about 5.4 MB); `audio/ball-sounds.ts` plays the ball and the players with a small pitch bend and a rubber tone, `audio/match-sounds.ts` the countdown, serve, whistle and end tunes, `audio/menu-sounds.ts` the menu sounds, gold and level-up. `gameSounds`, `ui-sounds.ts` and `reward-sounds.ts` use a recording when all its takes are loaded, else the synthetic voice; quest, item and tournament win are always synthetic; jump, landing and ball in the sand and the crowd have none and stay silent. Boot starts the load last, after the screens, the game view and every skin part, so nothing waits for it. Test builds fetch none; `?wbsounds=1` turns them on. Before the first gesture and in a hidden tab a recorded match sound is dropped. The effects and crowd buses end in one fixed curve that passes everything below 0.9 unchanged and rounds off sums above it, so sounds that fall together do not clip.
- **Crowd (#2878):** `audio/crowd.ts` plays one reaction at a time: a cheer for a point, "ooh" and faster clapping when MATCHPOINT appears, cheers or a sigh at the end. Applause dies down over about two seconds (`fade` in `CROWD_RECIPES`, #2916); after a point it starts to do so before the first touch of the next rally. A new reaction fades the former one out in a quarter of a second. When a smash wins the point a stadium crowd cheers about every second time, never on two points in a row; the draw uses the audio layer's own random source, never the match's. It shares the bus `ambience` (`audio/context.ts`) and its setting "Background and crowd" with the arena background; mute closes it. `app/match-audio.ts` joins it to the match: silent in the attract match, stopped by a pause (also the other side's), a lost link, a hidden tab, a replay jump and on leaving. Loss or win comes from the device's side; a replay uses its stored own side by the same rule, so two players at one device always hear a cheer.
- **Arena background (#2880):** `audio/ambience.ts` lists one looped file and its approved loudness per arena and plays it with the loop player of the menu music (`createMusicPlayer`): one source of 13 or 14 seconds (about 2.9 MB decoded), padding cut, one second of crossfade. `createAmbienceWatch` in `app/match-audio.ts` compares the wanted arena once per tick and calls the player only on a change: the background starts with the match, ends with it (not with the result screen) and is silent in a pause, on a lost link and in replays. A save from before the volume starts it at the effects volume, as loud as its crowd was. The file is fetched at low priority when the match starts, so a match never waits for it; muted or at volume zero nothing is fetched. Test builds play it only with `?wbsounds=1`.
- **Audio buses, unlock, menu sounds and music (#2304/#2299/#2315):** `audio/context.ts` has four output buses (effects, background and crowd, menu sounds, music), each with its own saved volume; mute silences all four. `app/audio-wiring.ts` holds the page-wide audio listeners: the unlock on the first key, pointer or touch anywhere in the page (`audio/unlock.ts`; a pad press reaches it through the pad poll in `input/index.ts`), the press sound for every button, link, switch or tab (one delegated click listener), the open and close sound of modal dialogs (an `open` attribute observer) and the menu music. Routed panels sound in `ui/panel-close.ts`, tab changes in `ui/components/tab-row.ts`, errors in the warning toast, purchase and equip in `app/profile-service.ts`; `audio/ui-sounds.ts` merges the requests of one task, so one action plays one sound; a screen Back holds the queue until its popstate (`holdUiSounds`, at most 250 ms), so it plays the close, not a tap and then a close. The music player (`audio/music.ts`) plays the menu track while `matchLiveness(S).present` is false, after the first gesture, with the tab visible; it fetches and decodes the file on the first wish (not in the first load) and loops it on a crossfade baked into the decoded buffer. It keeps the fetched file (about 3 MB) but frees the decoded samples (about 74 MB) while a match runs, and decodes again in the menus.
- **Debug hook:** `?wbdebug=1` sets `window.__wbDebug` (`DebugApi` in `app/debug-hook.ts`, installed by `createDebugSession` in `app/debug-session.ts`): `setFaces`, `setSkins`, the `online.*` test hooks and more. Without the parameter, or in a build made without `WB_DEBUG_HOOK=1`, nothing is installed. The `wobble-faces` and `wobble-skins` scenarios use it via `Scenario.query` to force fixed faces and skins.
- **Reference harness:** see "Visual test". Refs live in `tests/visual/__refs__/<name>-<project>.png`.

## Sim determinism (`sim/math.ts`, `pnpm test:engines`)

`Math.sin` and `Math.hypot` return values 1 ulp apart in Chromium, WebKit and Node (measured 2026-11-01: WebKit's `hypot` differed from Chromium and Node in 40 % of game coordinate pairs). So `src/sim` uses only `sin` and `hypot` from `sim/math.ts`; the architecture test bans the engine-dependent `Math` functions in `src/sim` and limits `sim/math.ts` itself to `sqrt`, `floor`, `abs`, `imul`.

- `sin` is a port of fdlibm 5.3. It was compared once against the compiled C original: 2.5 million inputs, 0 bit differences. It is deliberately not bit-identical to `Math.sin`; the sim defines its own sine. The 64 reference values in `tests/unit/sim/math.test.ts` come from `tests/unit/sim/gen-sin-reference.mjs` (300-bit BigInt, no transcendental `Math` functions).
- `hypot` is V8's two-argument algorithm. With two addends V8's Kahan compensation never changes the result, so it is a plain sum.
- `rally-2p` is no proof: on native `Math`, none of its 3000 ticks diverge in WebKit, although 2388 of 10724 `hypot` calls differ by 1 ulp. The harness only goes red with the second run (seed and rules of `bots-vs-bots`, idle inputs). That run is not the fixture's tick list: its start bot values and the host's quip draws lie outside an `InputLog`.
- `pnpm test:engines` needs `PORT` if another server runs in parallel (default 4175).
- `stepMatch` reads frozen `InputFrame`s and mutates nothing. `sample()` in `input/` resets the `jumpPressed` edge, so exactly one `sample()` per tick: a second call swallows the jump.
- `snapshotMatch`/`restoreMatch` cover only the `MatchState`. The Rng runs alongside: to resume bit-identically, also save `rng.state()` and call `rng.seek()` after the restore. `rally-2p` draws no randomness between tick 300 and 600 and would not show the gap; the bots run draws 11 times.
- JSON turns `-0` into `0` and `NaN`/`±Infinity` into `null`. The snapshot therefore wraps these values as `{ float: '-0' }`. `-0` never occurs in `rally-2p` or the bots run; only the dedicated test in `snapshot.test.ts` covers it.

## Lockstep (`src/net`)

`src/net` is browser-free like `sim/`; only the adapter `channel-broadcast.ts` touches the browser. The import rules are in the architecture test (section `net layer`).

- The handshake requires equal build IDs. `buildId()` in `vite.config.ts` hashes the paths and contents under `src/` and `packages/shared/src/`, plus the package version, so shared-only changes also separate incompatible builds.
- A frame sampled at tick t runs at t + delay; until then both sides play idle. So the executed log is the input log shifted by the delay. The matching Node replay is built by `delayedLog` in `tests/engines/rally.ts`.
- Both sides need the same Rng seed: `restartMatch` draws at once, so different seeds show at the first checksum.
- Every `checksum` message carries two values: `sum` (`checksumMatch` at that tick) and `inputs` (hash of the frames run since the previous checkpoint). A mismatch in either is a desync. So every forged frame shows at the next checkpoint, even without effect on state or if the state converges again (`sum` alone misses this).
- The input hash treats `-0` and `0` as equal, because a JSON transport loses the sign. This does not hold for `sum`; see the learning on #95 for slice 2.
- A desync shows at the latest after `checksumEvery` + delay + latency in ticks. The 60-tick limit holds while this sum stays below 60.
- In `rally-2p`, side 0 often already sends `jump` in the first 901 ticks. Forging `jump` there changes nothing, so it is no manipulation. The sweep in `runner.test.ts` skips these ticks.
- `BroadcastChannel` does not buffer: anything sent before the other object opened is lost. So the harness tab mode waits for `hello` from both sides before the first tick. The slice 2 handshake must solve this too.

## Visual test (`tests/visual`)

- Compares `dist/index.html` on one origin (port 4173) against stored images in `tests/visual/__refs__` (`compare: 'ref'`, every scenario); the legacy comparison is removed (#365). Inventory (scenario count per project) is in `tests/visual/README.md`. Updating refs (`UPDATE_REFS=1`): `tests/visual/README.md#updating-refs`.
- Same stubs on both sides: constant `Math.random` (0.5), fake clock, preset localStorage, `timezoneId: UTC`.
- CSS animations and transitions are frozen (D26). The test checks end states, not keyframes.
- Fonts must be loaded (`document.fonts.check`), otherwise the scenario aborts.
- Tolerance 0.001 (see `tests/visual/README.md`); measured noise at most 3e-4.
- `ballChoice` is fixed in the presets: with constant randomness and `'random'`, `pickBallStyle` loops forever (`do…while (n === ballStyle)`). The fake clock aborts frames over 2 s (D14).
- Golden fixtures for `tests/unit` come from an instrumented copy of the original: `pnpm gen:golden` (D11).
- Server: `serve.mjs` serves `process.cwd()` on `PORT` (default 4173); Playwright always starts it itself (`reuseExistingServer: false`) and aborts if the port is taken. Two suites in parallel: the second checkout needs its own block of `1 + workers` ports (`PORT` and the ports after it, 2 workers by default), for example `PORT=4183 pnpm test:visual`.
- `tests/visual/smoke.spec.ts` runs with a real clock against the build. Flow: onboarding, bot match, pause, settings, profile stats; plus a touch drag on `#stick` (mobile). Fails on any `pageerror` or `console.error`.
- Physics override (#51/#52): `make-legacy-harness.mjs` sets in the instrumented copy `BALL_R0` 28 (#89), `BLOB_SPEED` 5.46 (`BLOB_JUMP` stays legacy -14.2, #130; +5 % on the impulse gave ~10 % more jump height) (legacy/ stays unchanged); golden fixtures and pixel scenarios with ball/blob movement describe the new physics.
