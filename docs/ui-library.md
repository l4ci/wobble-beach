# Living UI library

The catalog covers every discovered source candidate with a mapped case and state (`pnpm check:ui-library` is strict and exits 0), and each case is rendered and read back in a fresh frame. It preserves the current game appearance and differences. On 2026-11-12 the maintainer inspected the running catalog and accepted it without consistency changes ([review decision](https://github.com/l4ci/wobble-beach/issues/490#issuecomment-6828802839)). The library-first rule below now applies. A separate parity run against the running game is still not reported.

Run from the repository root:

```sh
pnpm ui:library
```

This opens `http://127.0.0.1:57961/tools/ui-library/index.html` (port 57961 by default; `pnpm test:ui-library` takes `PORT` or `ROTA_PORT_BASE` through `tests/support/playwright-ports.ts`). The dedicated Vite server has no production API proxy. Port 4173 remains reserved for the normal project gate. Search by case, source, owner or state; use Tab and Enter/Space on the native catalog buttons. The URL retains case, locale and viewport, for example:

```text
http://127.0.0.1:57961/tools/ui-library/index.html?case=settings-default&locale=en&viewport=390x844
```

Selecting a case keeps its navigation button and keyboard focus; only search rebuilds the list. The current case is bold and marked with `aria-current="page"`. Above 800 px, the navigation scrolls independently and stays visible with the preview toolbar as the document scrolls. On narrower screens, both follow normal document flow. Comparison cells share their row's height while preserving each preview frame's dimensions. Catalog and sound-library controls are at least 40 px tall, and changing coverage counts and volume readouts use tabular figures.

The current cases demonstrate production `chips()` selected/native-disabled/keyboard, locked and registry-backed color/random variants; actual help-tip hover/sticky/Escape/upward behavior; default/tilt-permission/paused-participant Settings compositions; and a settled canvas HUD/set-diamond scene with its accessibility mirror. Settings shows its real title, labels, input controls, buttons and keyboard icons in place. The `foundation-range-number` atom shows the shared volume/tilt slider and numeric entry; Settings cases exercise synchronization and wrapping at desktop, landscape and narrow phone widths. Source links identify their actual implementations. The catalog does not normalize their differences. In particular, `.chips.locked` is a pointer/CSS lock rather than native `disabled`; its keyboard behavior remains visible.

`canvas-beach` shows still shells, sea urchins and sand dollars; the hermit crab's walking, retracting, hidden, peeking and resumed states; the clam's closed, opening, open, pearl and closing states; and the starfish's resting, turning and settled states with the canonical sand renderers. Open `?case=canvas-beach` in the UI library for the look check; `gimmicks-off` shows the same sand with decorations disabled. The placement band is below the court line and player feet. The fx scenery seed keeps the still decorations fixed between frames without consuming the reaction RNG.

Each selection, locale/viewport change and Reset replaces every active iframe with fresh ones (one for a composition, one per declared state for an atom; see Presentation below). It imports production CSS and factories, derives the base body/mounts from the current `index.html` through a Vite virtual module, and strips the app bootstrap script. Existing visual-test font assets supply the same game fonts locally; no Google font request is needed. Compositions use a controlled, frozen noon backdrop from the production background renderer; this is not a complete menu scene. Atoms use no backdrop at all. The shell CSS never enters the preview. Fixed preview dimensions are CSS viewport dimensions; the inspector separately reports actual browser pointer/DPR facts and fixture device capabilities. Viewport presets do not pretend to change physical hardware.

`UiContext`/`SessionView` fixtures and in-memory action ports are typed against production contracts. Supported fixture actions update local view state or emit a visible diagnostic event. Unsupported ports throw visibly; the catalog never constructs an app/account/profile service. Before production factories import, frame adapters deny storage/cookies, IndexedDB, fetch/XHR, WebSocket/RTC, workers, clipboard, beacon, external navigation and downloads. The iframe permissions and a `connect-src 'none'` CSP provide additional containment. These adapters are a development fixture boundary, not a security sandbox for untrusted code. Browser module/style/font resource loading stays enabled. No real backend or saved game is used.

The HUD consumes a real `Scene` and `drawFrame()`/`drawHUD()`/`drawSetDiamonds()`, with seeded decor, no score-shake or transient timers, and native resize repaint. `mountMatchStatus()` provides the real hidden description/live-region sibling. It is a frozen renderer fixture, not an active match or an engine/transport test. Other production CSS motion runs normally. Use browser accessibility tools for live focus and state changes; the inspector's accessible text snapshot is captured at mount.

## Coverage contract

All eight languages are public. The catalog toolbar still lists every complete catalogue (a language that is complete but not yet public would carry a “preview” label). Any case accepts `locale=es` or `locale=it` in its URL. Review `home-unpublished-locale` and `settings-unpublished-locale` at 1280×800 and 390×844 for the canonical menu and Settings translations. The dedicated Settings case passes fixture-only dropdown options so the chosen language has a visible selection without switching the page; regular Settings cases use the real picker.

Coverage connects current source to executable evidence, not files to badges:

1. **Discovered.** `tools/ui-library/discover.ts` requires an explicit module obligation for every TypeScript file under `src/ui/screens/**` and `src/ui/components/**`, including text-only components. `scan.ts` also parses the actual source with the TypeScript AST and lists candidates: screen ids (`ScreenDef`), controls in HTML templates and `createElement` calls, exported string-union members (state types) and exported registry members. Roots: `index.html`, `src/app/boot-error.ts`, `src/input/stick.ts`, `src/ui/**`, `src/data`, `src/config/balls.ts`, `src/profile/input-selection.ts` and `src/storage/replay-codec.ts` (`discover.ts`). Controls are read from template literals and from plain string literals that hold markup (`innerHTML = '<button ...>'`, as the navigation dialog does).
2. **Declared.** `tools/ui-library/obligations.ts` maps each candidate to a family occurrence, the named states it needs and the case ids that show them. `reconcile.ts` fails an obligation when the case is unknown, when a listed case no longer declares a required state, or when the source candidate vanished (stale). A candidate without an obligation is an `unmapped-candidate` gap, even inside an otherwise mapped screen. Narrow `alias` and `exclusion` entries need a specific nonvisual reason; blanket reasons (`n/a`, `default covered`, `todo`, …) are rejected.
3. **Rendered.** The catalog counts a case only after its fresh frame mounted in the current visit.
4. **Behavior verified.** Each case may declare `expectations`: per state a selector plus optional role, text, attribute and an `absent` selector. `verify.ts` reads them from the rendered DOM, so a `loading` case that renders ready fails. A case counts as verified only when every declared state has a passing expectation; states without one are shown as `no-expectation`.
5. **Parity** with the running game is separate and not yet reported.

`caseDecls` in `obligations.ts` is a Node-readable mirror of the manifest's cases (case modules import browser code). The catalog compares both and shows any drift as a gap; update the mirror when you add a case or a state.

```sh
pnpm check:ui-library -- --progress   # counts and remaining gaps; exit 0
pnpm check:ui-library                 # strict; exits 1 while any candidate is unmapped or any mapping is stale
```

The catalog shows the same four counters in "Coverage and known gaps", links every gap to its source, lists each case's mapped variants, the runtime expectation results and the contextual limits of each case (what its fixture shows and what it does not prove). A case with several state frames counts as rendered when every frame rendered and as verified when every declared state passed in its own frame. Foundations (headings, text, links, buttons, tabs, icons, fields, selection, layout, motion) use the production stylesheet, `chips()`/`mkChip()`, the app-controls factory and a live crop of the real Credits screen. Class specimens are not the owning compositions, so each foundation case records where the real compositions show the same class (the screen, chrome, account and online cases). Feedback cases use the real `toast()`, `mountSpinner()` and `setupConfirm()`.

`feedback-toast` shows one compact popup, three stacked popups, a draining queue and dismissal. The production queue has three slots and a four-second reading time per popup; tap, Enter or Space closes a popup early. It retains at most six waiting notices, dropping the oldest waiting notice on overflow without removing visible popups. Each popup has an icon, a title and at most one extra line; messages without a subtitle may wrap across those two lines. Notifications wait while the court is active, and the reading timer restarts on return to a menu, tournament bracket, pause or result screen. A focused popup returns focus to the next popup or the preceding control on dismissal or expiry. `tests/visual/toast-layout.spec.ts` checks court deferral, bracket visibility and clearance from the Lobby top and bottom controls with both text forms at 390×844, 844×390 and 320×568. Match reward blocks use the same production styles in `game-over-awards`.

## Menu, profile, wardrobe and registry cases

`cases/screens.ts` (home incl. the news panel and unread icon, mode select, setup, tournament setup, onboarding, credits, news overlay), `cases/profile.ts` (Profil/Konto tabs, danger-link delete confirmation, wardrobe incl. colour tiers, hidden shop), `cases/stats.ts` (the stats/achievements screen and its two openers) and `cases/registry.ts` mount the real screen factories through `screen-fixture.ts`, a full `UiContext` over the Settings fixture. Its ports mutate the fixture session or emit visible events (`mode.pick`, `match.start`, `profile.equip`, …); screens the catalog does not mount are stub handles that emit `screens.<name>.<call>`.

For phone-fit reviews, compare `home-history-empty` and `home-history-full` at 844×390, 740×360 and 640×360; compare `mode-select` and `mode-select-two-player-locked` at 390×844, 375×667 and 320×568. Set the Viewport selector or pass an exact preset value, such as `viewport=375x667`. Unsupported viewport URL values fall back to Auto.

Compare `wardrobe-owned` and `wardrobe-colors` with the phone (390×844), tablet portrait (768×1024) and desktop landscape (1280×800) viewport presets. The inventory factory measures the free grid area and fits bounded thumbnails or colour cells into it; a native resize observer updates sizes and canvas resolution after rotation. Viewports with either axis below 600 px retain the compact sizes. Category tabs and the surrounding wardrobe controls keep their existing layout.

- **Registries.** `registry-*` cases render one specimen per live member (colours, balls, items, countries, achievements, devices) tagged `data-registry-member`. `ITEMS` is built by `flatMap`, so the AST reports it as a `*computed` candidate and the committed snapshot in `obligations.ts` carries the runtime list. `t3-contract.test.ts` compares every snapshot list with the live registry.
- **State acts.** A `StateExpectation` may carry `act`, a native interaction run in the frame before that state is read (a key press that dismisses the account nudge, the delete countdown, opening the buy bar). Acts change the preview, so add `&verify=off` to the catalog URL to get the pristine interactive case; `t3.spec.ts` does this for its interaction tests.
- **Seasonal wardrobe purchase.** `wardrobe-in-season` and `wardrobe-out-of-season` preview an unowned winter cap through the production wardrobe and purchase-status rules. Use the desktop (1280×800) and phone (390×844) viewport presets. During the sale, the visible price row includes the season; outside the season, the disabled purchase button names it. Browser checks cover both widths and languages, clipping, and clearing the seasonal preview.
- **Present ball.** `canvas-present-ball` draws the round wrapped present at all custom-rule sizes and four spin angles with `drawBall`; only the bow extends past the unchanged collision circle. `registry-balls` uses the same round body and bow in its production thumbnail. `wardrobe-present-in-season`, `wardrobe-present-out-of-season` and `wardrobe-present-owned` show the real winter offer and summer ownership. Their safe fixture ports call the canonical purchase and equipment functions. The seasonal shop cases also show the present in winter and omit it in summer. Review images stay outside the repository; catalog images are generated with `pnpm asset:item ball:present`.
- **Seasonal achievement exclusion.** `stats-seasonal-wardrobe` owns four permanent paid items and the winter present. The canonical achievements screen stays below its first wardrobe tier at `4 / 5`; seasonal ownership contributes no progress. The highest wardrobe threshold also counts only permanent items, so every tier remains reachable without seasonal purchases.
- **Shop (#1061).** `shop-featured-in-season` and `shop-featured-out-of-season` use the production shop with the real catalog and fixed December and July dates; `shop-cat-<category>` opens each of the nine category tabs in December, `shop-cat-<category>-out-of-season` in July. Inspect them at the desktop and phone viewport presets. The catalog browser tests check the seasonal label in German and English.
- **Known inert markup.** `#m-main` and `#m-resume` in match setup are `hidden` and never unhidden by any code path; they are catalogued as exclusions or hidden states, not as visible controls.

- **Card panel (#1112).** Every card screen sits on the shared beach-board panel: sand board, blue ribbon title on the top edge, a close X at the corner and a body that scrolls inside the panel (`#cardwrap` is the frame, the visible `.cv` card scrolls). The X is the screen's own Back button, drawn by `closeButton()`. `panel-short`, `panel-long` and `panel-no-title` show the panel with a short body (404), a long body (Credits; pick the 844×400 viewport to see it scroll) and an empty title (News, no ribbon). `tests/ui-library/panel.spec.ts` reads the computed styles and geometry. The wardrobe keeps its own side panel and has no X.
- **Panel transition (#1116).** `panel-transition` shows the one 200 ms open and close (fade, 14 px lift, 4% scale; fade only with reduced motion). Frames load with `.cardwrap` animations finished so geometry is read settled; the X closes on the real panel (`withPanelClose` in `src/ui/panel-close.ts`, `.cardwrap.is-closing`) and "Open again" replays the opening. The dim behind the panel fades in and out with it (states `dim-in` and `dim-out`); `reduced-motion` only labels the browser mode.
- **Outside tap (#1142).** `panel-outside-tap` binds the production `bindOutsideTap`: a press and click on the dim overlay (not the board) sends the same Back click as the X, so the history step and unsaved-change handling stay the X's. A drag that starts in the board does not close it. Onboarding, the home menu, a running tournament and the news overlay (#1127) have no outside-tap step.

## Account, admin, replay and online cases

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

## Library-first contribution workflow

New UI and changes to existing UI must be represented in `tools/ui-library` before game usage. Start by adding or updating a case under `tools/ui-library/cases/` with its real source, owner, states and typed production mount. For an existing component, extend its case and expectations before changing its game usages. Include relevant locale, viewport and interaction variants.

Implement or change the canonical factory, template, stylesheet or renderer that both the game and its catalog examples consume. The implementation can live in `src/`; library-first describes the contribution workflow, not a requirement for game code to import development tooling. Do not maintain a second appearance or behavior implementation in the catalog. Put service effects behind explicit fixture ports; use a fresh frame for globals/listeners. Prefer the real owning screen for one-off markup.

Map each new module (`<file>#ui-module`) and its discovered controls/states in `obligations.ts` to executable cases and named states. Mirror the case in `caseDecls`, keep it in the browser manifest, and add native interaction/state assertions under `tests/ui-library/`. Nonvisual helpers need a specific exclusion reason; existing documented exclusions stay explicit.

Run `pnpm check:ui-library` and `pnpm test:ui-library` before submitting. Both run in the project gate through `test:suites`. The cheap static check rejects a new screen/component without an entry, even if it only renders text, plus missing controls, states and stale mappings. Browser tests read the real examples and check manifest parity. These checks cannot prove edit order or detect every CSS-only change, visual branch or copied implementation; reviewers still check canonical reuse and whether changed UI is represented. No source fingerprint or passing module entry claims exhaustive visual parity.

## Chrome, pause, tournament, online AFK and canvas cases

`cases/chrome.ts` mounts the real factories for the pause screen, the tournament overlay, game over, the tilt HUD, the root menu button, touch sticks, the control hint, the navigation dialog, the menu brand/logo, the boot error and the level ring. `cases/online.ts` adds the AFK warning and AFK end views. `cases/canvas.ts` adds the live HUD states and the daytime, season and face atoms. `t5-contract.ts` lists every case with its states; `t5-contract.test.ts` fails when a case, a state or an owner mapping is missing.

- **Pause.** `pause-overview` changes the fixture `MatchOverview` per state (bot, 2p, bots, online, custom rules, Bo1/Bo3/Bo5, other set counts); `pause-actions` shows the three `pauseMainLabel` variants (give up, leave, end game) and the resume/settings buttons; `pause-online` shows that giving up an online match first emits `online.leave`.
- **Tournament overlay.** The fixture builds a real bracket with `startRun()` and records results with `recordResult()`, then calls the real `mountTournamentOverlay()`: running (pending, next, done, winner/loser, last result, eliminated), input conflict (Start disabled), finished (podium, stats box, rematch, back to menu) and double elimination.
- **In-match chrome.** Game over uses `awardFor()`/`streakAward()` to build real award views (one or two cards, streak, level-up, progression off, none) and every mode of `gameOverButtons()`/`gameOverVisible()`. The tilt HUD shows the permission prompt, hidden and granted states. `#menubtn`, the touch sticks and the control hint switch the production classes on one real node each, because the production CSS keys them by id or as one fixed layer.
- **Online AFK.** `online-afk-warning` (self, other, both, pause owned by the sooner countdown, hidden) and `online-end-afk` (scored win and loss, unscored untouched and simultaneous).
- **Canvas.** `canvas-hud-live` freezes six real `drawFrame()` HUD states (zoom and set announcement, message, reason, streak line, score pulse). `canvas-daytimes`, `canvas-seasons` and `canvas-faces` replace the earlier canvas-only exclusions: every `Daytime`, `SeasonId` (the real `spawnGimmick()` picks the festive gimmick with the season active) and `ReplayFace.kind` is drawn by its real renderer on a white specimen sheet. `t5.spec.ts` fingerprints each canvas and requires every member to render differently. `canvas-crabs` shows all five crab colours at beach scale and 3× detail, a scared blue crab and the unchanged party crab (`?case=canvas-crabs&view=whole`). `canvas-jellyfish` shows the day and softly glowing night states at the same two scales. `canvas-octopus` covers rising, waving, natural sinking and the quick tapped retreat.

**Verified limitations.** Canvas HUD turbo and streak multiplier are not separate HUD states: turbo only changes the points target, and the streak multiplier appears on the game-over award card. Touch glyphs of the control hint need a coarse pointer, which this desktop frame does not have. The menu button, touch controls and control hint cannot be shown side by side because the production CSS addresses them by id. The animated award bar and the boot-error English fallback (language layer throws) are not exercised. Which navigations raise the leave dialog, and the calendar windows of the seasons, belong to coordinator and unit tests.

## Presentation: atoms on a white sheet, compositions in context

Every case declares `presentation: 'atom' | 'composition'` (default `composition`). The maintainer decision: an atom or component is never shown inside the game canvas or scene.

- **Atom.** It renders alone on a plain white sheet. The frame builds it from the production factories and CSS, but paints no backdrop canvas and shows no menu layer, card chrome or card title. The default view shows every declared state side by side in a labelled grid: one fresh iframe per state (`frame.html?case=X&state=S&sheet=white`), caption = state name, each with the same sandbox, CSP and isolation as any preview. A state frame mounts the case, runs that state's expectation `act`, verifies only that state and then hides everything except the elements the state's expectations match (plus an optional `also` selector, for example a toast trigger). Hidden nodes stay in the DOM, so the verifier reads the same facts. State frames load one after the other, so focus and dialogs in one frame never disturb a sibling. Frames are 360 px wide (`cellHeight` raises the default 160 px) and grow to their content; the viewport selector still applies to them. "Whole case in one frame" in the View selector (`view=whole`) shows all specimens in one white frame, which is the pristine target of the interaction specs.
- **Single-sheet atom** (`atomLayout: 'single-sheet'`). The states are members of one enumerated set or one drawing sheet: the six registries (one labelled specimen per live member, dozens of frames would add nothing) and the canvas daytime, season and face sheets. They render in one white frame. Long sheets can opt into `fitContent: true` (the `icon-set` contact sheet) so the frame grows to show the entire sheet. The viewport selector still sets the width; other cases retain their configured frame size.
- **Composition.** The element cannot exist without its context: full screens, match overlays, the canvas HUD, the settled HUD announcements and the start-of-match control hint. It keeps one frame with the noon backdrop and the production menu or card shell.

Classification (70 atoms, of which 47 have state frames and 23 are single-sheet, and 182 compositions across 252 live manifest cases; `presentation.spec.ts` requires every Foundations, Controls and Feedback case to be an atom):

- **Atoms.** Foundations (headings, text, links, buttons, tabs, icons, fields, range and number, selection, layout, motion); chips (basic, locked, colours); toggle switch and tab row; help tip (two cases); icon tooltip; toast, spinner (boot screen and in-game overlay), destructive confirmation, danger link, navigation-leave dialog, boot-error notice; menu button, touch sticks and jump button, level ring, menu brand (logo), tilt permission button; the six registries; the icon approval contact sheet; canvas daytimes, seasons and faces.
- **Compositions.** All screens (home, mode select, setup, tournament setup, onboarding, credits, Settings, profile, stats, wardrobe, shop, account, admin, replays, online), pause, tournament overlay, game over, control hint, canvas HUD and HUD announcements, online AFK views.

Limits: the boot-error notice and the touch sticks are fixed full-viewport layers in production, so their frames show them at the frame size. A state that is a result of interaction (`stay`, `leave`, `closed`) shows the state after the interaction, which can be an empty sheet.

Not yet reported: a separate parity run against the running game. The maintainer consistency review is complete; the library-first contribution workflow above applies to future UI work.

## Sound library

`tools/ui-library/sounds.html` is the sound library. It replaces the hand-copied soundboard of 2026-11-11. Open it from the same dev server as the catalog: `pnpm ui:library`, then `http://127.0.0.1:57961/tools/ui-library/sounds.html`. For another device, publish that port the way you publish the catalog (for example `tailscale serve`); the page needs no service route.

The page calls the game's own audio code (`gameSounds`, `sfx`) and the game's volume curve (`setVolume`, `volumeGain`), so it holds no synthesis value. Each sound has a stable code and a line on when the game plays it. Rally sequences chain these sounds; `point` and `end` steps follow the chosen point-sound style.

Entries live in `tools/ui-library/sound-catalog.ts`. `tests/unit/ui-library/sound-catalog.test.ts` (part of `pnpm check`) fails when `game-sounds.ts` or `sfx.ts` exports a sound that no entry lists, and when an entry lists an export that is gone. A new building block that is not a sound of its own goes into `INTERNAL` with a reason. `tests/ui-library/sounds.spec.ts` plays every entry in a browser (`pnpm test:ui-library`).

## Main-screen icon tooltips

The `icon-tooltip` atom mounts the production `mountIconTooltip()` with plain specimen triggers on a white sheet. Its states show closed, hover, keyboard focus, locked text, Escape dismissal and touch dismissal. The locale selector changes the real translated labels. Native pointer, keyboard and locked main-screen tap checks live in `tests/ui-library/catalog.spec.ts`.

The main screen uses that same component for its existing dock icons, News and Settings. Labels appear immediately, stay within the viewport above or below their button, and close on activation or navigation. The locked inventory icon uses its existing profile-required explanation. Settings uses the styled label only on the main screen. The hidden Shop button and conditional Admin button keep their existing visibility rules; there is no separate Stats icon. `tests/visual/main-menu-tooltips.spec.ts` checks actual icon labels, placement, keyboard focus, language changes and touch navigation in Chromium and WebKit.


## Quests

`cases/quests.ts` mounts the production component from `src/ui/components/quests.ts` for the desktop card and the shared main/pause screen card. The catalog covers daily/weekly × open/in progress/complete with a pending save/credited × desktop/mobile as 16 explicit combinations. Home-entry cases show the profile-adjacent icon with a remaining-goal badge, no badge when all goals are complete (including save-pending goals), unavailable/no-profile/Purist states, long names and the account nudge. Desktop retains its progress card beside the shared entry. Additional cases show loading, save errors and retry, unreadable data, no profile, a period reset during a match, Purist mode, long Custom restrictions, participant selection and a repaired goal.

These views use local data and safe action ports; they neither activate quests nor write saves. The home and pause compositions mount the real screens and share the same quest screen mounted by `src/ui/screens/quests.ts` inside the production `#cardwrap`, with its shared `#m-title`, segment-pill `tabRow` and the corner close X (`closeButton`, state `corner-close`). Quest CSS styles only the quest content and the inline home panel; the popup atoms inherit the same styles as Stats/Achievements. The pause case maps both controls explicitly. `tests/ui-library/quests.spec.ts` verifies tabs, participant selection, initial focus, button focus return, unmodified Tab/spatial-key propagation, closing without resuming, save retry, German and English copy, reduced motion and clearance from existing controls. It checks the dialog from home and pause at phone and desktop sizes, and compares the computed card, title, tabs and close X styles directly with `stats-achievements` at 390×844 and 1280×800. The card uses the common panel behavior: ribbon title on the top edge, body scrolling inside the panel. Retry uses the shared secondary button, with measured 44px minimum height. Real-game tests exercise shared Escape/spatial navigation and cleanup on hash/history exits; the library does not emulate the game keyboard dispatcher. The loading fixture also checks the separate saving message while the first assignment has no published state. Assignment, payouts and reload persistence are covered separately by the profile/app tests and `tests/visual/quests.spec.ts`.

## Icon approval contact sheet

`icon-set` enumerates the device, rule, cosmetic, mark and reaction drawings through the production `icon(id, registry)` adapter. It also shows the existing achievement wrapper and licensed country flags. Replacement emoji labels belong only to this catalog fixture. The flag adapter isolates each SVG in an image; its full MIT notice remains linked to `docs/licences.md` and `src/ui/components/FLAG-ICONS-LICENSE.txt`.

The comparison columns retain sand, day panel and the backed night proposal at 16/24/32px, including flag previews at 16×12, 24×18 and 32×24. The `night-panel` row retains the dark-ink baseline: #1d2340 on #20324f measures 1.19:1. `night-text` shows the same drawings inheriting light text ink (#fff7e0); `night-chip` shows the catalog-only light backing alternative. The stroke-only comebacks/rematch arrows become light without redrawing. The browser spec asserts the baseline contrast, the inherited ink, the effective 2.2px achievement stroke and the classification counts above. It captures the device/rule screen cases at 320×568 and 844×390. This is not a canvas parity check.

Import only the registry needed by the caller; there is no eager barrel that pulls the flag payload into every screen. A meaningful DOM icon takes the caller's localized label; without one it is decorative. The default DOM adapter inherits `currentColor`, including selected, disabled and dark surfaces; canvas sources resolve an explicit palette. Empty or whitespace-only labels are decorative on both adapters. Registry entry ids and direct adapter calls are checked against each registry’s id union. Existing achievement/stat/quest wrappers use `{ inheritStyle: true }` to retain their established CSS and exact markup.

```ts
import { icon } from '../src/ui/components/icon';
import { registry as deviceIcons } from '../src/render/icons/device-registry';

const markup = icon('device:gamepad', deviceIcons, { label: localizedLabel });
```

For canvas, prepare the image once asynchronously outside the frame loop, then draw the prepared image at explicit coordinates and size. Callers own its cache and lifetime. Both adapters accept an optional resolved palette (`ink`, `sun`, `questRed`); DOM passes it as `options.palette`, canvas as the third preparation argument.

```ts
import { prepareCanvasIcon, drawCanvasIcon } from '../src/render/icons/canvas';

const prepared = await prepareCanvasIcon('device:gamepad', deviceIcons, palette);
// In the existing frame renderer:
drawCanvasIcon(context, prepared, x, y, 24);
```

## Ambient creature spawn pool

The landed sand-creature baseline has 24 weighted spawn slots. Adding jellyfish and octopus raises this to 26: clam, starfish and hermit crab retain zero-based slots 21, 22 and 23; jellyfish and octopus append at 24 and 25. Each existing single-slot creature changes from 1/24 (4.166667%) to 1/26 (3.846154%). Sailboats keep two slots and change from 2/24 (8.333333%) to 2/26 (7.692308%). Every existing positive draw share therefore falls by 7.692308% relative to this baseline. Shells, sea urchins and sand dollars are stationary scenery outside this pool.

Adding each weighted creature changes the mapping from a raw random draw to a type. `gimmicks.test.ts` pins the current 25-slot mapping using fixed draws; it does not claim to preserve the legacy mapping. Night and seasonal swaps continue to map the selected base slots, so their derived shares follow the same denominator change.

## Ambient creature lifetimes and planner occupancy

A jellyfish expires at 720 decor ticks (12 seconds). An octopus arm expires at 300 ticks (5 seconds), or within 24 ticks (0.4 seconds) after a tap. Both are shorter than the existing clam and starfish visits, which expire once their age exceeds 3000 ticks (50 seconds; removal on tick 3001).

Long visits can suppress other planned appearances. `spawnPlanned` places an entry when no creature is present, or when exactly one is present and that entry permits a second creature. With two creatures it places nothing. Skipped entries are consumed rather than deferred. Thus a clam or starfish can hold back ordinary entries during its visit; the new sea creatures use the same rule and cannot occupy a slot as long. Their addition changes neither the planner cap nor its cadence.


Device and rule integration uses `ChipOption.icon` metadata alongside plain, escaped labels. The shared `inline-icon` reserves a 1.25em advance with 1em height (15px chip text: 18.75×15px). This matches Chromium’s old emoji advance; WebKit’s former emoji were 2px wider. Concrete keyboard chips retain the former 8.8px text advance while a readable 15px drawing paints into the adjacent whitespace; the existing multi-input keyboard control retains its 24×20px slot and 6px gap. Pause rows containing icons set their line height and minimum height explicitly to the text size plus 10px (28px normally, 25px in short landscape). The browser comparison records both engines against the former emoji markup; the rule no longer depends on emoji font metrics or browser detection. `registry-devices`, `setup-custom-rules`, `onboarding`, `settings-default`, `settings-paused-participants`, `settings-tilt-permission`, `online-lobby`, `pause-overview` and `control-hint` mount these production implementations. `tournament-setup` includes the selected `turbo` state. The catalog-only `icon-ink-comparison` sheet shows mouse, keyboard, rocket and mini ball in three treatments: inherited ink (A), inherited ink with transparent white fills (B), and dark ink on a light backing (C). Its nine states combine `selected-chip`, `control-hint` and `night-panel` with `a`, `b` and `c`; the alternatives do not change game rendering. Icon group names and aliases come from `src/config/icon-groups.ts`, which both the registries and Node-readable catalog obligations consume.

Flags remain outside the game import graph until slice 4 ships their licence and bundle cost. Canvas readiness/caching belongs to the first canvas consumer; this device/rule slice uses only DOM icons. Wardrobe/award integration, flags/identities and reactions remain slices 3–5.
