# Living UI library

The catalog is incomplete by design: T1 is the runnable tracer, T2 adds the source/family/state coverage contract and the foundation and feedback families. Screens, accounts, replays and online (T3–T4) and the in-match chrome, pause, tournament overlay, online AFK and canvas catalogs (T5) are cataloged below. It preserves the current game appearance and differences. The remaining source/family/state coverage, exhaustive screen and asset cases, final-main reconciliation, and joint consistency review remain pending. The library-first rule is also pending that joint review.

Run from the repository root:

```sh
pnpm ui:library
```

This opens `http://127.0.0.1:57961/tools/ui-library/index.html`. The dedicated Vite server has no production API proxy. Port 4173 remains reserved for the normal project gate. Search by case, source, owner or state; use Tab and Enter/Space on the native catalog buttons. The URL retains case, locale and viewport, for example:

```text
http://127.0.0.1:57961/tools/ui-library/index.html?case=settings-default&locale=en&viewport=390x844
```

The current cases demonstrate production `chips()` selected/native-disabled/keyboard, locked and registry-backed color/random variants; actual help-tip hover/sticky/Escape/upward behavior; default/tilt-permission/paused-participant Settings compositions; and a settled canvas HUD/set-diamond scene with its accessibility mirror. Settings shows its real title, labels, input controls, buttons and keyboard icons in place. Source links identify their actual implementations. The catalog does not normalize their differences. In particular, `.chips.locked` is a pointer/CSS lock rather than native `disabled`; its keyboard behavior remains visible.

Each selection, locale/viewport change and Reset replaces the only active iframe. It imports production CSS and factories, derives the base body/mounts from the current `index.html` through a Vite virtual module, and strips the app bootstrap script. Existing visual-test font assets supply the same game fonts locally; no Google font request is needed. DOM cases use a controlled, frozen noon backdrop from the production background renderer; this is not a complete menu scene. The shell CSS never enters the preview. Fixed preview dimensions are CSS viewport dimensions; the inspector separately reports actual browser pointer/DPR facts and fixture device capabilities. Viewport presets do not pretend to change physical hardware.

`UiContext`/`SessionView` fixtures and in-memory action ports are typed against production contracts. Supported fixture actions update local view state or emit a visible diagnostic event. Unsupported ports throw visibly; the catalog never constructs an app/account/profile service. Before production factories import, frame adapters deny storage/cookies, IndexedDB, fetch/XHR, WebSocket/RTC, workers, clipboard, beacon, external navigation and downloads. The iframe permissions and a `connect-src 'none'` CSP provide additional containment. These adapters are a development fixture boundary, not a security sandbox for untrusted code. Browser module/style/font resource loading stays enabled. No real backend or saved game is used.

The HUD consumes a real `Scene` and `drawFrame()`/`drawHUD()`/`drawSetDiamonds()`, with seeded decor, no score-shake or transient timers, and native resize repaint. `mountMatchStatus()` provides the real hidden description/live-region sibling. It is a frozen renderer fixture, not an active match or an engine/transport test. Other production CSS motion runs normally. Use browser accessibility tools for live focus and state changes; the inspector's accessible text snapshot is captured at mount.

## Coverage contract

Coverage connects current source to executable evidence, not files to badges:

1. **Discovered.** `tools/ui-library/scan.ts` parses the actual source with the TypeScript AST and lists candidates: screen ids (`ScreenDef`), controls in HTML templates and `createElement` calls, exported string-union members (state types) and exported registry members. Roots: `index.html`, `src/app/boot-error.ts`, `src/input/stick.ts`, `src/ui/**`, `src/data`, `src/config/balls.ts`, `src/profile/input-selection.ts` and `src/storage/replay-codec.ts` (`discover.ts`). Controls are read from template literals and from plain string literals that hold markup (`innerHTML = '<button ...>'`, as the navigation dialog does).
2. **Declared.** `tools/ui-library/obligations.ts` maps each candidate to a family occurrence, the named states it needs and the case ids that show them. `reconcile.ts` fails an obligation when the case is unknown, when a listed case no longer declares a required state, or when the source candidate vanished (stale). A candidate without an obligation is an `unmapped-candidate` gap, even inside an otherwise mapped screen. Narrow `alias` and `exclusion` entries need a specific nonvisual reason; blanket reasons (`n/a`, `default covered`, `todo`, …) are rejected.
3. **Rendered.** The catalog counts a case only after its fresh frame mounted in the current visit.
4. **Behavior verified.** Each case may declare `expectations`: per state a selector plus optional role, text, attribute and an `absent` selector. `verify.ts` reads them from the rendered DOM, so a `loading` case that renders ready fails. A case counts as verified only when every declared state has a passing expectation; states without one are shown as `no-expectation`.
5. **Parity** with the running game is separate and not yet reported.

`caseDecls` in `obligations.ts` is a Node-readable mirror of the manifest's cases (case modules import browser code). The catalog compares both and shows any drift as a gap; update the mirror when you add a case or a state.

```sh
pnpm check:ui-library -- --progress   # counts and remaining gaps; exit 0
pnpm check:ui-library                 # strict; exits 1 while any candidate is unmapped or any mapping is stale
```

The catalog shows the same four counters in "Coverage and known gaps", links every gap to its source, lists each case's mapped variants, the runtime expectation results and the contextual obligations that belong to later tasks. Foundations (headings, text, links, buttons, tabs, icons, fields, selection, layout, motion) use the production stylesheet, `chips()`/`mkChip()`, the app-controls factory and a live crop of the real Credits screen. Class specimens are not the owning compositions, so each foundation case records what T3–T5 must still show in context. Feedback cases use the real `toast()` and `setupConfirm()`.

## Menu, profile, wardrobe and registry cases (T3)

`cases/screens.ts` (home, mode select, setup, tournament setup, onboarding, credits), `cases/profile.ts` (Profil/Konto tabs, danger-link delete confirmation, wardrobe incl. colour tiers, hidden shop), `cases/stats.ts` (the stats/achievements screen and its two openers) and `cases/registry.ts` mount the real screen factories through `screen-fixture.ts`, a full `UiContext` over the Settings fixture. Its ports mutate the fixture session or emit visible events (`mode.pick`, `match.start`, `profile.equip`, …); screens the catalog does not mount are stub handles that emit `screens.<name>.<call>`.

- **Registries.** `registry-*` cases render one specimen per live member (colours, balls, items, countries, achievements, devices) tagged `data-registry-member`. `ITEMS` is built by `flatMap`, so the AST reports it as a `*computed` candidate and the committed snapshot in `obligations.ts` carries the runtime list. `t3-contract.test.ts` compares every snapshot list with the live registry.
- **State acts.** A `StateExpectation` may carry `act`, a native interaction run in the frame before that state is read (a key press that dismisses the account nudge, the delete countdown, opening the buy bar). Acts change the preview, so add `&verify=off` to the catalog URL to get the pristine interactive case; `t3.spec.ts` does this for its interaction tests.
- **Known inert markup.** `#m-main` and `#m-resume` in match setup, and the `#m-shop1` dock button, are `hidden` and never unhidden by any code path; they are catalogued as exclusions or hidden states, not as visible controls.

## Account, admin, replay and online cases (T4)

`cases/account.ts` (the Konto tab inside the real profile card, cloud saves, deletion box, admin), `cases/replays.ts` (list, verdicts, share outcomes, viewer) and `cases/online.ts` (lobby, status phases and failures, match phases, pause, end, quick bar) mount the real screen factories through `net-fixture.ts`. That fixture adds controllable `AccountView`, `AccountSaveView`, `AdminView`, replay store, replay viewer and `OnlineView` ports on top of the menu fixture. Every operation resolves immediately, emits an event (`account.requestLink`, `saves.select`, `replays.share`, `online.rematch`, …) and changes only the fixture view.

**Evidence label.** These are view fixtures: they prove that the production templates render each status text, notice, busy/disabled control and action emission. They do not prove the transition that produces the status (a magic link, a cloud migration, signaling, reconnect, re-simulation). Each case lists this as an obligation.

- **Status domains.** The scanner reads string-union properties of exported interfaces (`AccountView.status`, `OnlineView.phase`, …) as well as type aliases; every member maps to the same-named state of its case, so a new status fails `pnpm check:ui-library` and `t4-contract.test.ts` until a case shows it.
- **Side effects.** Clipboard writes stay denied: the share cases therefore show the production failure, 413 and 429 toasts, never a success toast. `allow-forms` is added to the preview sandbox so production submit handlers run; the frame CSP (`form-action 'none'`) still blocks real form navigation, asserted in `t4.spec.ts`.
- **Overlays.** Online pause, end and quick bar sit over the canvas; the cases give `#menu` the `hidden` class that the game applies during a match, otherwise the menu layer would cover the buttons.

Checks and isolated output:

```sh
pnpm exec tsc -p tools/ui-library/tsconfig.json --noEmit
pnpm test:ui-library --project=chromium --grep tracer
pnpm build:ui-library
```

Playwright starts the dedicated server without opening a desktop browser. Results and representative screenshots are ignored under `tests/visual/__out__/ui-library/`; catalog build output is below that directory too, leaving normal `dist/` intact. Catalog files live outside `src/`, so they do not enter the production multiplayer build hash (the package version remains unchanged). Run `pnpm check` and the project's visual/engine gates serially with other repository verification. This tracer does not regenerate production references.

To add a subsequent case, declare it under `tools/ui-library/cases/` with its real source/owner/state and a typed production mount. Put service effects behind explicit fixture ports; use a fresh frame for globals/listeners. Prefer the real owning screen for one-off markup. Add native interaction/state assertions in `tests/ui-library/catalog.spec.ts`. Then map the new source candidates in `obligations.ts` and mirror the case in `caseDecls`; `pnpm check:ui-library` names whatever is still unmapped.

## Chrome, pause, tournament, online AFK and canvas cases (T5)

`cases/chrome.ts` mounts the real factories for the pause screen, the tournament overlay, game over, the tilt HUD, the root menu button, touch sticks, the control hint, the navigation dialog, the menu brand/logo, the boot error and the level ring. `cases/online.ts` adds the AFK warning and AFK end views. `cases/canvas.ts` adds the live HUD states and the daytime, season and face atoms. `t5-contract.ts` lists every case with its states; `t5-contract.test.ts` fails when a case, a state or an owner mapping is missing.

- **Pause.** `pause-overview` changes the fixture `MatchOverview` per state (bot, 2p, bots, online, custom rules, Bo1/Bo3/Bo5, other set counts); `pause-actions` shows the three `pauseMainLabel` variants (give up, leave, end game) and the resume/settings buttons; `pause-online` shows that giving up an online match first emits `online.leave`.
- **Tournament overlay.** The fixture builds a real bracket with `startRun()` and records results with `recordResult()`, then calls the real `mountTournamentOverlay()`: running (pending, next, done, winner/loser, last result, eliminated), input conflict (Start disabled), finished (podium, stats box, rematch, back to menu) and double elimination.
- **In-match chrome.** Game over uses `awardFor()`/`streakAward()` to build real award views (one or two cards, streak, level-up, progression off, none) and every mode of `gameOverButtons()`/`gameOverVisible()`. The tilt HUD shows the permission prompt, hidden and granted states. `#menubtn`, the touch sticks and the control hint switch the production classes on one real node each, because the production CSS keys them by id or as one fixed layer.
- **Online AFK.** `online-afk-warning` (self, other, both, pause owned by the sooner countdown, hidden) and `online-end-afk` (scored win and loss, unscored untouched and simultaneous).
- **Canvas.** `canvas-hud-live` freezes six real `drawFrame()` HUD states (zoom and set announcement, message, reason, streak line, score pulse). `canvas-daytimes`, `canvas-seasons` and `canvas-faces` replace the earlier canvas-only exclusions: every `Daytime`, `SeasonId` (the real `spawnGimmick()` picks the festive gimmick with the season active) and `ReplayFace.kind` is drawn by its real renderer on a white specimen sheet. `t5.spec.ts` fingerprints each canvas and requires every member to render differently.

**Verified limitations.** Canvas HUD turbo and streak multiplier are not separate HUD states: turbo only changes the points target, and the streak multiplier appears on the game-over award card. Touch glyphs of the control hint need a coarse pointer, which this desktop frame does not have. The menu button, touch controls and control hint cannot be shown side by side because the production CSS addresses them by id. The animated award bar and the boot-error English fallback (language layer throws) are not exercised. Which navigations raise the leave dialog, and the calendar windows of the seasons, belong to coordinator and unit tests.

Still pending, unchanged: the AC-8 parity run against the live game, the consistency review of families across screens, and the library-first rule for new UI.
