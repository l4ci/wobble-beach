# Visual regression harness

348 pixel scenarios (232 desktop, 116 mobile), all compared against stored refs, plus browser behavior specs in four Playwright projects (see Projects).
The scenario matrix runs 693 comparisons (232 in desktop, 230 in webkit, 116 in mobile, 115 in webkit-mobile; the two streak crops and `main-menu-duo-browser-landscape` skip webkit). `__refs__/` also holds the references of focused specs: 797 PNGs in all (265 desktop, 263 webkit, 135 mobile, 134 webkit-mobile).
Inventory: 2026-12-30. Recount with `pnpm exec playwright test tests/visual/compare.spec.ts --list` (comparisons) and `find tests/visual/__refs__ -name '*.png' | wc -l` (references).

Loads the built app (`dist/index.html`) in the project's browser with deterministic stubs
(fake clock, constant `Math.random`, preset localStorage) and pixel-compares each screenshot
against its stored reference (pixelmatch threshold 0.1). Two levels, numbers and history in `compare.ts`:

- **Fail:** differing ratio above 0.001 (`THRESHOLD`) or a connected group of more than `MAX_CLUSTER` = 300 pixels.
- **Drift:** a group of more than `DRIFT_CLUSTER` = 2 pixels inside the fail limits. The compare passes and prints
  `DRIFT <scenario> @<project> ratio R cluster N at X,Y`, adds a `drift` annotation to the Playwright report, and the
  gate lists it in its summary and in the gate history (`pnpm gate:history`, section "drift"). Without a gate:
  `pnpm exec playwright test tests/visual/compare.spec.ts | pnpm visual:drift -` or `pnpm visual:drift` (visual log of the last gate).

All compares are exactly zero on a clean build, so every drift line is a real visible change whose reference
was not renewed (or a new noise source).
The frozen `legacy/` source is used by the golden-fixture generator, not by visual comparisons.

The seven `impact-*` scenarios capture real fixed-tick player, ground, wall and net contacts, plus smash shake on desktop/mobile and with reduced motion (14 comparisons across Chromium and WebKit). They check unchanged HTML toolbar bounds, the existing three-tick smash hit-stop and identical contact pixels on repeated paints. The ground fixture clears the separate score pulse and random point quip to isolate contact motion.

`loose-parts-mid-jump` dresses both players with loose parts (hair, scarf, capes, pendant, hat tip) and ticks them 12 fixed ticks into a jump toward each other, so the render-side swing (#2302) is caught mid-motion.

`set-card-leprechaun`, `set-card-easterbunny`, `set-card-gingerbread`, `set-card-frog` and `set-card-giraffe` crop the real wardrobe set thumbnails with the sets owned, so their availability is independent of the sale calendar. They cover the patterned body previews (#2251, #2291, #2398), in Chromium and WebKit. The UI-library case `canvas-set-thumbnails` shows each at card and detail size.

The `wobble-hair-a` through `wobble-hair-h` scenarios cover 15 of the 16 hairstyles (not `surferhair`) on game
blobs; the `wobble-hair-cap-*` scenarios also cover hair under a cap.
`inventory-tablet-hair` captures the wardrobe tiles. Run these checks with
`pnpm exec playwright test tests/visual/compare.spec.ts --grep "wobble-hair|inventory-tablet-hair"`.

The shared `test` (`tests/support/test.ts`) starts every page on `TEST_DAY`, a plain Thursday (`tests/support/test-day.ts`); time and timers go on. A spec about another day names it with `page.clock` or the `clock` option. Any other way around the test day needs a `// test day: <reason>` comment (`tests/unit/support/test-day.test.ts`).

Preset setup lives in `boot-page.ts`. Use `bootPage(page, { preset, clock, pins })` for the shared navigation and boot wait, or `seedPage` before an existing spec-specific navigation. `clock: 'deterministic'` installs the frozen clock on every document; a `Date` pins wall time without freezing animation. `once` preserves writes across reloads using a session or local marker, `missing` seeds only when a save key is absent, and `now: true` writes only to the current document. Custom setup receives explicit arguments and runs in the same script after the preset and guard. `determinism.js` owns the clock and random source; preset writes belong to the helper.

## Projects

| Project | Browser | Viewport | Scenarios |
| --- | --- | --- | --- |
| `desktop` | Chromium | 1280x800 | `@desktop`, and every title without a mark |
| `mobile` | Chromium, Pixel 5 | 393x727 | `@mobile` |
| `webkit` | WebKit (Playwright), `Desktop Safari` | 1280x800 | `@desktop` |
| `webkit-mobile` | WebKit, `iPhone 13` | 390x664 | `@mobile` |

`pnpm test:visual` runs all four. One project: `pnpm test:visual --project=webkit` (also `desktop`, `mobile`, `webkit-mobile`).
Install the WebKit browser once: `pnpm exec playwright install webkit`.
The Chromium projects (D06) stay the primary ones; their ref names (`-desktop`, `-mobile`) did not change.
Note: WebKit has no CDP, so the touch-drag smoke test sends synthetic touch pointer events there instead of CDP touch input.

Run: `pnpm test:visual` (rebuilds first). Inspect `test-results/visual/<test>/pixels/`
(`build.png`, `ref.png`, `diff.png`; written on every comparison, git-ignored).
Playwright gives each project, repeat and retry its own diagnostic directory.

## Parallel runs

Independent tests run with two workers by default, as the merge train does. Set `PW_WORKERS=1`
for serial diagnosis; `PW_WORKERS=3` or `4` selects more concurrency on an idle machine. Browser projects, assertions and the
0.001 visual tolerance are identical at every worker count. No retries are added.

The read-only static server is shared within an invocation on `PORT`, falling back to
`ROTA_PORT_BASE`, then to 4173 when neither variable is set.
The Best-of-5 module helper uses `PORT + 1 + parallelIndex`, with a separate Vite cache
under `__out__` for each rota slot and parallel index. `ROTA_PORT_BASE` sets the lower bound
for all reserved listeners. The optional `ROTA_PORT_BLOCK` also bounds the range at
`ROTA_PORT_BASE + ROTA_PORT_BLOCK - 1`; without a width, only the TCP upper limit of 65535
is known. A block width requires a base. The allocation needs at least `1 + workers` ports.
`PORT=$ROTA_PORT_BASE pnpm test:visual` works without a block width. CLI worker overrides
are also checked by the helper before binding.
Keep visual and engine suites sequential, and use separate worktrees and port allocations for
separate invocations; builds, diagnostic cleanup and reference updates belong to one invocation.

Plus `smoke.spec.ts`: real clock, menus/pause/settings/profile and a touch drag, fails on page or console errors.

`profile-menu.spec.ts` checks the profile menu of the home screen (#2888): switch, New profile, the way back from every window, keyboard focus and the lock during a paused match. The `profile-menu*`, `own-profile*` and `new-profile*` scenarios hold its look.

`home-achievement-rewards.spec.ts` reuses the server-backed achievement scenario and checks that the Home claim mark survives opening Achievements, refreshing its tiers and returning, in desktop/mobile Chromium and WebKit. It exercises navigation independently of reference captures.

`heron.spec.ts` bundles the real sky renderer in memory and checks a full flap cycle in both flight
directions at each project's in-game scale. It measures torso coverage and connected silhouette pixels,
then compares four representative poses per direction against `heron-poses-<project>.png` using the same
0.001 tolerance. Its contact sheets in `test-results/visual/<test>/heron.png` show the bird at actual
size against the daytime sky, with separate output paths for projects, repeats and retries.

`main-menu-shortcuts.spec.ts` covers the title/credits/footer text in both languages, the Online shortcut by
mouse, touch and keyboard, and the absence of the removed shop entry across settings changes and menu returns. It also buys,
previews and equips through Wardrobe. The wardrobe New, season and Sets scenarios cover the showcases opened by the gold chip.

Pixel comparisons cover animation end states: finite CSS animations jump to their end and infinite ones
freeze at t=0. `ui-polish.spec.ts` separately checks mode-card transition interruption, the 150ms
overlay entrance, toast exits and reduced-motion jump feedback. It also measures touch targets and
concentric radii, and selects inventory swatches with real taps near their edges.

`pause-over` lets the final point's score pulse finish before pausing. Its clock is frozen, but
the pulse draws fresh cosmetic randomness on each paint; a frozen clock alone cannot freeze it.
`pause-over.spec.ts` repaints the scenario three times without advancing time and checks identical
Canvas pixels. The scenario also waits until the quest notice has slid in before it opens the pause: a pause
during the slide can leave the notice's lower border one pixel row off (352 pixels, #2799). The same spec
forces a 2 s slide to check that wait. To check the reference repeatedly, run
`PW_WORKERS=1 pnpm exec playwright test tests/visual/compare.spec.ts -g pause-over --project desktop --repeat-each 10`.

The targeted Canvas check `ROTA_PORT_BASE=<allocated-port> node tests/assets/wrap-edges.mjs` verifies
belt and tutu contact with the actual silhouette through deformation, tilt and shrink. It also checks
that the two per-height edge anchors straddle the body path and that overalls/cape game and thumbnail
pixels match their pre-change controls.
For render optimizations, add `--hash-wrap-pixels --report=<file>` before the change,
then use `--match-wrap-pixels=<file>` to check exact RGBA equality across the tested wrap drawings.

## Stored references

Every scenario sets `compare: 'ref'` and compares the build against
`tests/visual/__refs__/<scenario>-<project>.png` (project = `desktop`/`mobile`/`webkit`/`webkit-mobile`).
A missing ref fails with `missing ref <path>; run pnpm test:visual:refs`.

A scenario with `sameAs: '<other scenario>'` owns no PNG: it is compared against the other scenario's ref with the
same tolerance, so it must render the same pixels in every project. `UPDATE_REFS` writes nothing for it. Use it only
where two scenarios must look alike by design; compare.spec.ts rejects a missing target or a chained `sameAs`.

Regenerate refs with `pnpm test:visual:refs` (builds, then runs Playwright with `UPDATE_REFS=1`).
Per project: `pnpm test:visual:refs --project=webkit` (or `webkit-mobile`, `desktop`, `mobile`).
With `UPDATE_REFS` set, scenarios write their ref and pass without comparing.
Review the PNG diff before committing refs.

Deviation from the spec: it names a `--update-refs` flag. Playwright rejects unknown CLI flags,
so an env var plus its own script is used instead.

All scenarios now use stored refs, including onboarding, settings, profile and match setup.
The spec originally expected pure menu scenes to stay on legacy comparisons. They moved to refs because the menu figure on the canvas behind each menu comes from the new renderer and no longer matches legacy.

## Scenario options

- `query`: optional URL query for the build page, e.g. `?wbdebug=1`.
- Reactions (#2940): test builds draw the plain text signs instead of the device's emojis, because an emoji looks different on each
  system and system version. The signs are what a device without colour emojis shows. `?wbemoji=1` shows the real emojis:
  `reaction-emoji.spec.ts` measures them in the wheel, `tests/ui-library/reaction-bubbles.spec.ts` in the bubble.
- The `wobble-faces` and `wobble-skins` scenarios load with `?wbdebug=1` and call `window.__wbDebug.setFaces([...])` / `setSkins([...])`
  to force face states and skins (see `src/app/debug-hook.ts`). The hook is inert without the query.

## Daytime (#166)

Every set draws a random daytime in the app. The harness pins every build page to `noon` through
`__wbDebug.pinDaytime`, so all scenarios are deterministic. `compare.spec.ts` therefore
always loads the build with `?wbdebug=1`. A scenario sets `daytime` to pin another one. `canvas-play-dawn|dusk|night|deepnight`
use the preset `twoPlayersScenery` (sky, sea, clouds, sun and shadows on; gimmicks and particles off).

## Updating refs

Refs change only after an intended look change, and only in a dedicated commit: run `pnpm test:visual:refs`,
inspect the PNGs, then commit `tests/visual/__refs__` on its own. Never raise the 0.001 tolerance or `MAX_CLUSTER`.

Drift is renewed in one batch at the end of a round: list it (`pnpm visual:drift`), the maintainer looks at it once,
then the images go in one commit with nothing else. Each drift needs a named cause (the change that moved the pixels)
before its reference is renewed; a drift without a cause is a new noise source and gets fixed, not renewed.

## Pinned web fonts

Google Fonts answers the same CSS request with different Fredoka builds (a different stylesheet and a different
woff2 file, roughly 1 in 10 requests). The glyph advances differ slightly, so text-heavy screens such as `credits`
drifted by a ratio of 0.005889 against the stored refs. The font-loading wait was not at fault: the harness
already handled late and failed fonts. The app now self-hosts these pinned files (`src/styles/fonts/`): the build
makes no Google Fonts request, and `compare.spec.ts` has no font route. `fonts/` stays only for the UI library
(`tools/ui-library/vite.config.ts`) and `scripts/gen-seo-assets.mjs`.

## WebKit determinism

Font pinning and the determinism script run under WebKit as well as Chromium. The 417 WebKit PNG refs
cover both desktop and mobile projects. Three scenarios skip WebKit (`chromiumOnly`: the two streak crops and
`main-menu-duo-browser-landscape`). If one turns flaky, add a per-scenario
skip with a written reason; never raise the tolerance.

## Presses on the home screen after a load (#2752)

The home blocks (`.fly`) stand still at a start offset before they slide in, and Playwright takes that phase for a stable button. After a load (`goto`, `reload`, a boot helper, onboarding), call `settleHome(page)` from `menu-entry.ts` before the first click, tap or hover on a home button. `openPlay` and `clickHomeEntry` already do this. In a UI-library case, pass the preview frame.

## Interactive gimmick reactions (#288)

`gimmick-reactions.spec.ts` uses the real built app and frozen harness clock in all four projects.
Native mouse clicks and touchscreen taps activate a cruise ship, sandcastle and two distinct kite-string
positions, including a resized viewport and camera transform. State assertions check one-shot activation
and cleanup; composited canvas measurements check sinking decks, castle flattening and the immediate
string gap at the tapped point. Full-scene screenshots are Playwright attachments, without stored refs.
The spec also checks pause-button occlusion, ordinary jump input and right-click exclusion.

Focused run (after `pnpm build:test`, with the worker's allocated `PORT`):
`pnpm exec playwright test tests/visual/gimmick-reactions.spec.ts`.
The fixture and paint APIs exist only through the existing `?wbdebug=1` hook, and only in test builds (`pnpm build:test`, `pnpm build:cloud:test`; `pnpm test:visual` and `pnpm gate` make them). A plain `pnpm build` has no hook.

## Ordered set progress (#286)

`set-progress.spec.ts` checks the real HUD in Chromium and WebKit, with desktop and touch contexts.
It covers empty history, alternating winners, straight-set and final-set finishes, equal player colors,
and single-set suppression in German and English. Empty multi-set rows also run against deep-night sky. The portrait and short landscape fixtures measure
actual diamond paths, score/name ink bounds, menu-button separation and painted participant glyphs.
References crop the composed HUD; the existing `set-break.spec.ts` keeps full-scene announcement coverage.

Focused checks use the worker's allocated ports:
`PORT=$ROTA_PORT_BASE pnpm test:visual --grep 'set progress|set break'`.
The online engine test also checks the full-name semantic history and exactly one live announcement
on both real peers through delayed input, pause, resume and the next-set transition.

## Crop scenarios

A full-frame capture protects a small icon weakly: PR #1222 swapped six shop category icons and still passed at ratio 0.000988 (limit 0.001). A scenario with `crop: '<selector>'` reuses a base scenario's state and compares only that element (`crop-*` names, own refs, no control-size walk). `cropOf(base, name, selector)` in `scenarios.ts` builds one. Tolerance and the 300-pixel cluster limit are the same as for full frames.

The wrong-icon ratios below were measured when these crops were introduced. The retired shop category crop is now `crop-wardrobe-showcase-tabs*` on the New wardrobe.

| Surface | Crop | Base | Wrong icon (desktop ratio) |
|---|---|---|---|
| Wardrobe categories (column on desktop, row on mobile, #2934) | `#inv-cats` | `inventory` | 0.005118 (hair icon swapped for the clock; measured on the former second row, not repeated on the column) |
| Lock mark | `.inv-lock` | `inventory-hats` | 0.096552 |
| Dice mark | `.inv-tile:has(.inv-dice)` | `gold-wardrobe` | 0.042592 |
| Award card (streak flame) | `#gameover .awline.streak` | bot match won (own run) | 0.031746 |
| Toast icon | `#toast .toast-item .ic` | wardrobe purchase (own run) | 0.347578 |
| Home row above the bar (Again; the event on phones, #3083) | `.home-quick` | `main-menu-history` | 0.003085 for Again, 0.005366 for the event (#3080; mobile 0.002393 and 0.004901; an Again arrow that only turns the other way stays near the limit, 0.0008 to 0.0012) |
| Home icon row (replays, news) | `.home-rail` | `main-menu` | 0.020399 |

Add a crop when a new icon surface is small against its screen. The streak crops run in chromium only (`chromiumOnly`): the bot match takes 2.7 minutes in webkit.

The `wardrobe-season-winter-*`, `wardrobe-showcase-sets-*` and `inventory-sets-*` scenarios cover the single season countdown and dressed set thumbnails at item-tile size (#1817, #1816).

The `wardrobe-snowman-*` scenarios cover the five-part Snowman card, including the snow colour and snowball (#1884).
