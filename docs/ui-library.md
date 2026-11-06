# Living UI library

Task 1 of #490 is a runnable tracer, not the completed UI inventory. It preserves the current game appearance and differences. The remaining source/family/state coverage, exhaustive screen and asset cases, final-main reconciliation, and joint consistency review remain pending. The library-first rule is also pending that joint review.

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

Coverage deliberately separates discovery snapshot, declared cases, rendered cases in this visit, automated behavior evidence and visual parity. The initial inventory snapshot lists every file still requiring full family/state reconciliation, including partially demonstrated owners. Rendered examples do not complete their screen or source owner. This tracer neither scans new sources nor proves exhaustive coverage; T2–T6 establish and close those obligations.

Checks and isolated output:

```sh
pnpm exec tsc -p tools/ui-library/tsconfig.json --noEmit
pnpm test:ui-library --project=chromium --grep tracer
pnpm build:ui-library
```

Playwright starts the dedicated server without opening a desktop browser. Results and representative screenshots are ignored under `tests/visual/__out__/ui-library/`; catalog build output is below that directory too, leaving normal `dist/` intact. Catalog files live outside `src/`, so they do not enter the production multiplayer build hash (the package version remains unchanged). Run `pnpm check` and the project's visual/engine gates serially with other repository verification. This tracer does not regenerate production references.

To add a subsequent case, declare it under `tools/ui-library/cases/` with its real source/owner/state and a typed production mount. Put service effects behind explicit fixture ports; use a fresh frame for globals/listeners. Prefer the real owning screen for one-off markup. Add native interaction/state assertions in `tests/ui-library/catalog.spec.ts`. The T1 mandatory-case check protects only the named tracer contract; comprehensive source/variant omission checks belong to T2.
