# Visual regression harness

28 pixel scenarios (desktop and mobile variants) plus the smoke spec.

Loads the built app (`dist/index.html`) and, depending on the compare mode, `legacy/Wobble Beach.html` in Chromium with identical
deterministic stubs (fake clock, constant `Math.random`, preset localStorage) and pixel-compares
screenshots per scenario (pixelmatch threshold 0.1, max differing ratio 0.001).

Run: `pnpm test:visual` (rebuilds first). Inspect `tests/visual/__out__/<scenario>/`
(`build.png`, `diff.png`, plus `legacy.png` or `ref.png` depending on the mode; written on every run, git-ignored).

Plus `smoke.spec.ts`: real clock, menus/pause/settings/profile and a touch drag, fails on page or console errors.

Not covered: animation parity. Finite CSS animations are jumped to their end state and infinite ones
frozen at t=0 before each click and screenshot, so only end states are compared, not keyframes or timing.

## Compare modes

Each scenario sets `compare`:

- `'legacy'`: build vs. legacy HTML, as described above.
- `'ref'`: build vs. stored PNG `tests/visual/__refs__/<scenario>-<project>.png` (project = `desktop`/`mobile`).
  Writes `build.png`, `ref.png`, `diff.png` to `__out__/<scenario>/`. A missing ref fails with
  `missing ref <path>; run pnpm test:visual:refs`.

Regenerate refs with `pnpm test:visual:refs` (builds, then runs Playwright with `UPDATE_REFS=1`).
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
- Still on `'legacy'`: onboarding, settings, profile-*, setup-2p, setup-tournament. All other scenarios (21, including the 6 `wobble-*` ones) are `'ref'`.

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
