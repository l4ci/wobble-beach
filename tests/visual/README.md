# Visual regression harness

Loads `legacy/Wobble Beach.html` and the built app (`dist/index.html`) in Chromium with identical
deterministic stubs (fake clock, constant `Math.random`, preset localStorage) and pixel-compares
screenshots per scenario (pixelmatch threshold 0.1, max differing ratio 0.001).

Run: `pnpm test:visual` (rebuilds first). Inspect `tests/visual/__out__/<scenario>/`
(`legacy.png`, `build.png`, `diff.png`, written on every run, git-ignored).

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
