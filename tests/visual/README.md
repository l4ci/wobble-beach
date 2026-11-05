# Visual regression harness

33 pixel scenarios (desktop and mobile variants) plus the smoke spec, in four Playwright projects (see Projects).

Loads the built app (`dist/index.html`) and, depending on the compare mode, `legacy/Wobble Beach.html` in the project's browser with identical
deterministic stubs (fake clock, constant `Math.random`, preset localStorage) and pixel-compares
screenshots per scenario (pixelmatch threshold 0.1, max differing ratio 0.001).

## Projects

| Project | Browser | Viewport | Scenarios |
| --- | --- | --- | --- |
| `desktop` | Chromium | 1280x800 | `@desktop` |
| `mobile` | Chromium, Pixel 5 | 393x727 | `@mobile` |
| `webkit` | WebKit (Playwright), `Desktop Safari` | 1280x800 | `@desktop` |
| `webkit-mobile` | WebKit, `iPhone 13` | 390x664 | `@mobile` |

`pnpm test:visual` runs all four. One project: `pnpm test:visual --project=webkit` (also `desktop`, `mobile`, `webkit-mobile`).
Install the WebKit browser once: `pnpm exec playwright install webkit`.
The Chromium projects (D06) stay the primary ones; their ref names (`-desktop`, `-mobile`) did not change.
`legacy` scenarios compare build and legacy in the same browser, so under WebKit they still prove parity.
Note: WebKit has no CDP, so the touch-drag smoke test sends synthetic touch pointer events there instead of CDP touch input.

Run: `pnpm test:visual` (rebuilds first). Inspect `test-results/<test>/pixels/`
(`build.png`, `diff.png`, plus `legacy.png` or `ref.png` depending on the mode; written on every run, git-ignored).
Playwright gives each project, repeat and retry its own diagnostic directory.

## Parallel runs

Independent tests run with three workers by default. Set `PW_WORKERS=1` for serial diagnosis;
`PW_WORKERS=2`, `3` or `4` selects bounded concurrency. Browser projects, assertions and the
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

`heron.spec.ts` bundles the real sky renderer in memory and checks a full flap cycle in both flight
directions at each project's in-game scale. It measures torso coverage and connected silhouette pixels,
then compares four representative poses per direction against `heron-poses-<project>.png` using the same
0.001 tolerance. Its contact sheets in `test-results/<test>/heron.png` show the bird at actual
size against the daytime sky, with separate output paths for projects, repeats and retries.

`main-menu-shortcuts.spec.ts` covers the title/credits/footer text in both languages, the Online shortcut by
mouse, touch and keyboard, and the hidden Shop entry across settings changes and menu returns. It also buys,
previews and equips through Inventory. The `shop` pixel scenarios invoke the hidden dock entry's handler
programmatically so the retained Shop still has visual coverage (#243).

Not covered: animation parity. Finite CSS animations are jumped to their end state and infinite ones
frozen at t=0 before each click and screenshot, so only end states are compared, not keyframes or timing.

`pause-over` lets the final point's score pulse finish before pausing. Its clock is frozen, but
the pulse draws fresh cosmetic randomness on each paint; a frozen clock alone cannot freeze it.
`pause-over.spec.ts` repaints the scenario three times without advancing time and checks identical
Canvas pixels. To check the reference repeatedly, run
`PW_WORKERS=1 pnpm exec playwright test tests/visual/compare.spec.ts -g pause-over --project desktop --repeat-each 10`.

The targeted Canvas check `ROTA_PORT_BASE=<allocated-port> node tests/assets/wrap-edges.mjs` verifies
belt and tutu contact with the actual silhouette through deformation, tilt and shrink. It also checks
that the two per-height edge anchors straddle the body path and that overalls/cape game and thumbnail
pixels match their pre-change controls.
For render optimizations, add `--hash-wrap-pixels --report=<file>` before the change,
then use `--match-wrap-pixels=<file>` to check exact RGBA equality across the tested wrap drawings.

## Compare modes

Each scenario sets `compare`:

- `'legacy'`: build vs. legacy HTML, as described above.
- `'ref'`: build vs. stored PNG `tests/visual/__refs__/<scenario>-<project>.png` (project = `desktop`/`mobile`/`webkit`/`webkit-mobile`).
  Writes `build.png`, `ref.png`, `diff.png` to `test-results/<test>/pixels/`. A missing ref fails with
  `missing ref <path>; run pnpm test:visual:refs`.

Regenerate refs with `pnpm test:visual:refs` (builds, then runs Playwright with `UPDATE_REFS=1`).
Per project: `pnpm test:visual:refs --project=webkit` (or `webkit-mobile`, `desktop`, `mobile`).
With `UPDATE_REFS` set, `'ref'` scenarios write their ref and pass without comparing; `'legacy'`
scenarios are unaffected. Review the PNG diff before committing refs.

Deviation from the spec: it names a `--update-refs` flag. Playwright rejects unknown CLI flags,
so an env var plus its own script is used instead.

Since the comic renderer (Wobbles im Comicstil), every scenario with a visible Wobble compares against
a stored ref. That includes the menu scenes, because the menu Wobble stands behind each menu. The
spec expected pure menu scenes to stay on `'legacy'` (see D29 in `DECISION-LOG.md`).

## Scenario options

- `query`: optional URL query for the build page, e.g. `?wbdebug=1`.
- The `wobble-faces` and `wobble-skins` scenarios load with `?wbdebug=1` and call `window.__wbDebug.setFaces([...])` / `setSkins([...])`
  to force face states and skins (see `src/app/debug-hook.ts`). The hook is inert without the query.
- Still on `'legacy'`: onboarding, settings, profile-*, setup-2p, setup-tournament. All other scenarios (25, including the 8 `wobble-*` ones) are `'ref'`.

## Daytime (#166)

Every set draws a random daytime in the app. The harness pins every build page to `noon` (the legacy look) through
`__wbDebug.pinDaytime`, so all scenarios are deterministic and the `'legacy'` ones still match. `compare.spec.ts` therefore
always loads the build with `?wbdebug=1`. A scenario sets `daytime` to pin another one. `canvas-play-dawn|dusk|night|deepnight`
use the preset `twoPlayersScenery` (sky, sea, clouds, sun and shadows on; gimmicks and particles off).

## Updating refs

Refs change only after an intended look change, and only in a dedicated commit: run `pnpm test:visual:refs`,
inspect the PNGs, then commit `tests/visual/__refs__` on its own. Never raise the 0.001 tolerance.

## Pinned web fonts

Google Fonts answers the same CSS request with different Fredoka builds (a different stylesheet and a different
woff2 file, roughly 1 in 10 requests). The glyph advances differ slightly, so text-heavy screens such as `credits`
drifted by a ratio of 0.005889 against the stored refs. The font-loading wait was not at fault: the harness
already handled late and failed fonts. `compare.spec.ts` therefore serves the pinned copies in `fonts/` for the
Google Fonts CSS and font requests, in legacy and build alike. To refresh them, fetch the CSS with the
Playwright Chromium user agent, keep the build the refs were made with, and regenerate all refs.

## WebKit determinism

Refs were generated twice in a row for `webkit` and `webkit-mobile`: all 26 PNGs byte-identical. Font pinning and the
determinism script work unchanged under WebKit. No scenario is excluded for WebKit. If one turns flaky, add a per-scenario
skip with a written reason; never raise the tolerance.

## Interactive gimmick reactions (#288)

`gimmick-reactions.spec.ts` uses the real built app and frozen harness clock in all four projects.
Native mouse clicks and touchscreen taps activate a cruise ship, sandcastle and two distinct kite-string
positions, including a resized viewport and camera transform. State assertions check one-shot activation
and cleanup; composited canvas measurements check sinking decks, castle flattening and the immediate
string gap at the tapped point. Full-scene screenshots are Playwright attachments, without stored refs.
The spec also checks pause-button occlusion, ordinary jump input and right-click exclusion.

Focused run (after `pnpm build`, with the worker's allocated `PORT`):
`pnpm exec playwright test tests/visual/gimmick-reactions.spec.ts`.
The fixture and paint APIs exist only through the existing `?wbdebug=1` hook.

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
