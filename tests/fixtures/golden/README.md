# Golden sim fixtures

**Since #770 `bot-control.json` and `bots-vs-bots.json` are recorded from the new sim, not from `legacy/`** (maintainer ruling: bots now wiggle, hop and react to points, which legacy never did). Re-record with `RECORD_BOT_GOLDEN=1 pnpm vitest run tests/unit/sim/record-bot-golden.test.ts` (generator: `tests/unit/sim/support/bot-golden.ts`); `pnpm gen:golden` no longer touches them. The two sections below describe the old legacy recording and are kept as history. `rally-2p.json` and `rules.json` are unchanged legacy fixtures.

Recorded from the original game (`legacy/Wobble Beach.html`) through an instrumented copy
(`tests/fixtures/legacy-harness.html`, generated, git-ignored). Regenerate with `pnpm gen:golden`
(output is deterministic; running it twice yields identical files). The `src/sim` port must
reproduce these values exactly (JS doubles, no rounding).

## Countdown versions (#1889)

The opening countdown changes in simulation version 5: wobbles stay at their start
positions, then the first serve waits the same 45 ticks as a serve after a point.
The JSON fixtures remain unchanged. Golden replay adapters explicitly select
simulation version 4, preserving countdown movement, RNG draws and the old first
serve timer. New-version countdown tests and conformance recordings cover the live
rule separately. Unversioned stored replay documents also select version 4 on
decode; the viewer uses that decoded config for playback and seeking.

Harness: `make-legacy-harness.mjs` inserts `window.__wb` (getters/setters over the IIFE's bindings) before
the final `})();`, sets `fx.particles = fx.gimmicks = fx.clouds = false`. `gen-golden.mjs` stubs
`requestAnimationFrame` (no background loop) and seeds `Math.random` (mulberry32) so decor/names/colors are stable.

## rally-2p.json
`{ config, inputs, snapshots }`. Setup: `mode='2p'`, `devs=['wasd','arrows']`, `ballChoice=0`, `newGame()`.
`config` holds the effective values then (`level, setsMode, turbo, targetScore, custom, MAX_TOUCHES, BALL_R, devs`).
`inputs[f]` = `[input, input2]` written into `__wb.input/input2` right before the f-th `step()` (3000 frames).
`snapshots[0]` is taken right after `newGame()`; then one every 10 frames (301 total). Snapshot: `frame, state,
score, sets, touches, server, hitStop, timer, countdownN, trailLen, ball, blobs (all numeric/boolean fields plus
face {type,t}|null; color/light/name omitted), stats, maxDeficit, playSeconds`.

Input policy (per frame, from pre-step state): player i tracks `ball.x` clamped to its half (P1 31..369,
P2 431..769) with a 6px deadband (`left`/`right`, `axis` 0); it presses jump (`jump` and `jumpPressed` both true)
when `|ball.x - blob.x| < 40 && ball.y < 420`. `dragX` is always null. Yields 6 score changes in 3000 frames.

## bot-control.json
60 cases (levels 0..2 x 20 states). `Math.random` is replaced by a function popping from `randoms`; `consumed` is
the number of values popped (0 or 1: only the jump decision draws). `state` = ball, both blobs, both bots, `score`,
`frame`, `gameState` (set as `state`; `mode='bots'`). `out` = returned ctl, `botsAfter` = both `bots` entries after
the call. Covers both idx, all plans (flat/lob/wall), hitCd 0/>0, reaction gate open/closed
(`(frame + idx*3) % react === 0`), ground and air blobs, ball on either half, lead/trail/tie scores.

## rules.json
25 cases calling `pointFor(idx, why, greedy)` with `state='play'`. `before`: `mode, setsMode, turbo, targetScore,
custom, server, touches, sets, score`. `after`: `score, sets, state, server, touches, autoRestart, reason` and
`winner` when `state === 'over'`. Covers normal points, 14-x, deuce (14-14, 15-14), set win vs match win in bo3,
turbo (target 10), custom `points: 7`/`deuce: false`/`sets: 3`/`touches`, custom ignored outside 2p, bot mode.

## bots-vs-bots.json
`{ seed, config, init, ticks, full }`. `mode='bots'`, `level=1`, `newGame()`; the harness page has no `AudioContext`
(legacy's 48000-draw noise buffer would otherwise pollute the RNG count). After `newGame()` `Math.random` becomes
mulberry32(`seed`, env `BOTS_SEED`, default 3 (#130: seed 1 no longer scores for both sides at -14.2)) with a draw counter. `init` = full snapshot after `newGame()` (incl. `bots`,
whose noise/plan were drawn before the seeded stream). `ticks[f]` (3000, one per `step()`): `frame, state, score, draws`
(cumulative), ball `[x,y,vx,vy]`, blobs `[[x,y,vx,vy] x2]`. `full[f]` every 100 ticks: rally-style snapshot plus `bots`.
Legacy's `pointFor` draws one value for the zoom quip (host side in the port), so the test draws one extra per `point`
event. Run: 3 points for side 0, 1 for side 1. Legacy has no events: the test checks `point` events against score changes.


## Physics override (#51/#52)
`legacy/` is frozen, so `make-legacy-harness.mjs` rewrites two constants in the instrumented copy only:
`BALL_R0` 24 → 28 (#89; was 26.4), `BLOB_SPEED` 5.2 → 5.46 (+5 %). `BLOB_JUMP` stays at legacy -14.2 (#130; the +5 % of #52 made jumps ~10 % higher). The fixtures
therefore describe the new physics; the "3 points for side 0, 1 for side 1" figure under bots-vs-bots is the
pre-change run and no longer holds (the test checks events against score changes, not those counts).

## Auto-Repeat beim Springen (#128)
Bewusste Abweichung von Legacy: `controlFrom` setzt `Control.jump` aus `jumpPressed || jump`, ein gehaltenes `jump`
springt also bei jeder Landung erneut. Die Fixtures bleiben byte-gleich: `rally-2p` setzt `jump` nur in Frames, in
denen die Figur springen will (nahe am Ball), und die Bots-Fixtures nutzen eigene `Control`s ohne `controlFrom`.
Ein Fixture mit gehaltenem Sprung am Boden müsste neu erzeugt werden (eigener Commit).

## Between-set break (#287)
The multi-set transition intentionally differs from legacy: 30 entrance ticks followed by four
active seconds at the effective rule speed (210/270/330/390 total ticks). Pause and network
holds preserve the remaining interval. Live and replay configs derive the same timer; replay
logs use their build's rules rather than a versioned historic timing mode.
The rule fixtures do not project the setend timer, and the numeric rally/bot traces are single-set,
so their JSON stays unchanged. `set-break.test.ts` pins the new boundary and the engine harness
compares every transition checksum, including a paused interval, with Node.
