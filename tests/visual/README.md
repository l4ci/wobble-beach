# Visual regression harness

Loads `legacy/Wobble Beach.html` and the built app (`dist/index.html`) in Chromium with identical
deterministic stubs (fake clock, constant `Math.random`, preset localStorage) and pixel-compares
screenshots per scenario (pixelmatch threshold 0.1, max differing ratio 0.001).

Run: `pnpm test:visual` (rebuilds first). Inspect `tests/visual/__out__/<scenario>/`
(`legacy.png`, `build.png`, `diff.png`, written on every run, git-ignored).

Not covered: animation parity. Finite CSS animations are jumped to their end state and infinite ones
frozen at t=0 before each click and screenshot, so only end states are compared, not keyframes or timing.
