# Engine harness

`pnpm test:engines` builds the sim as for production and plays it in chromium and webkit:

- `determinism.spec.ts`: golden input logs; checksum equals the Node replay.
- `conformance.spec.ts`: the conformance fixtures of the canonical match boundary (#1078, `tests/fixtures/conformance/matches.json`): end state, checksum, rewards and settlement equal Node and the recording. A fixture from another `CANONICAL_VERSION` fails. Re-record: `UPDATE_CONFORMANCE=1 pnpm exec vitest run tests/unit/profile/canonical-match.test.ts`; under an unchanged version the recording refuses a changed result.
- `lockstep.spec.ts`: two runners in one document over two `BroadcastChannel` objects with the same name (delay 3, 1000 ticks, one tick every 1/60 s). Checksums must equal the Node replay; the wait per tick must not exceed the delay.
- `match-chain.spec.ts`: two runners as in `lockstep.spec.ts` (delay 3, 1200 ticks) over the rally with `-0` axes and `-0` drags; each side feeds the match ticket's digest chain (#1329, draft 9.3) stride by stride from its confirmed frames with WebCrypto. Both sides must produce the same 40 links as the server's `matchChain` in Node.
- `rollback.spec.ts`: 260 rollback profiles and the contact and RNG corrections; the result must agree with Node.
- `scenery.spec.ts`: the scenery plan (`src/fx/scenery-plan`) for three seeds by day, by night and on a Halloween night; the first 200 entries must checksum like Node.
- `mute-audio.spec.ts`: test runs make no sound (#987); the audio output goes to a silent node while the Web Audio graph still runs.
- `webrtc.spec.ts` (chromium only): side A (`__wbNetHost`) and side B (`__wbNetJoin`) in two browser contexts over a real signaling server and a DataChannel, 1000 ticks, delay 3. If the local connection fails on mDNS, `--disable-features=WebRtcHideLocalIpsWithMdns` helps for this spec.
- `online-app.spec.ts` (chromium only): the built app in several browser contexts over the real signaling server and WebRTC. As with `webrtc.spec.ts`, mDNS in WebKit blocks the local connection between contexts.
- `weekly-event-online-app.spec.ts` (chromium only, same reason): the weekly event in the built app; a quick pair stays separate from a waiting Standard seeker, and a code-room guest receives the locked rules and the event label before kickoff.
- `perf-overlay-app.spec.ts` (chromium only, same reason): the performance overlay on the home screen on fixed days, with each kind of flag and the weekend medal; in a real match, on for one player and off for the other; one page stands still for three seconds, and the loss is in the kept history of the last match.
- `live-watch-app.spec.ts` (chromium only, same reason): a guest watches a real quick match of two others (#2895), from the strip on the play screen through the list to the end panel; the spectator's state is checked against the players' checksums.
- `online-tournament.spec.ts` (chromium only, same reason): three guests play a whole tournament between devices (#2892) through the real server; a host who leaves, a removed and a banned player; a broken connection and a frozen page, with the return in time and too late.
- `online-return.spec.ts` (chromium only, same reason): a page that was closed, crashed or reloaded comes back to its running match, in a quick match, with a spectator, in the weekly event and in a tournament.
- `playtest-online.spec.ts` (chromium only, same reason): a playtest search and a playtest room by code; both players see the new moves.

- `online-stalls.spec.ts` (chromium only, measurement for #909 and #2929, skipped by default): two contexts over a real DataChannel, 6000 ticks, stalls (frames without a tick) and the longest stall. One test plays as the game does (input delay for the round trip, both sides in step, #2925), two keep the setup of #909 (delay 3, clocks not aligned). Packet loss is real: `lossy-udp.ts` routes UDP between the sides through a local forwarder that drops packets and delays them by 50 ms. CDP `packetLoss` does not affect DataChannels. Not WebKit: two WebKit contexts connect only via mDNS names and do not find each other (also why `webrtc.spec` is chromium only). Run: `WB_STALLS=1 WB_STALLS_LOSS=5 pnpm exec playwright test -c tests/engines/playwright.config.ts online-stalls --project chromium`; loss in percent (`WB_STALLS_LOSS`), one-way latency in ms (`WB_STALLS_LATENCY`, default 50), both also as a list (`0,1,5`), ticks (`WB_STALLS_TICKS`) and matches at once (`WB_STALLS_MATCHES`, default 1) are configurable.
- `online-experience.spec.ts` (chromium only, measurement for #2653, skipped by default): corrections, stalls and input-to-display time under uneven delay, loss bursts and main-thread hitches, at normal speed and Turbo. Run with `WB_EXPERIENCE=1 PW_WORKERS=1`; settings and figures: [docs/online-latency.md](../../docs/online-latency.md).
- `online-in-step.spec.ts` (chromium only, #2925): the built app twice with 50 ms each way on real frames. The two sides start apart as in the game; compares the corrections of both sides with the clock alignment off and on, and the checksums after a pause, a hidden tab and a new connection.
- `online-watch.spec.ts` (chromium only, measurement for #2895, skipped by default): processor time and messages of the sending player with and without a spectator at 4x and 6x throttling, and the time to compute a 10-minute log. Run with `WB_WATCH=1`; `WB_WATCH_PAIRS` sets the pairs of windows.
- `network-gap.spec.ts` (chromium only, measurement for #2931, skipped by default): how long a real match stands still after a gap of 1 to 3 seconds and after its network path is gone, also when a player's signalling socket died with it and the server still holds the old one. Run with `WB_NETWORK_GAP=1 PW_WORKERS=1`; needs `pnpm build:test`. Since #2968 also how the match goes on after 5 to 28 s with few or no packets: when it runs again, which side leads, how often it corrects. Since #2970 also how long play still stands after gaps of 2 to 28 s in each direction, and after gaps in which the host reaches no server either.
- Manual specs: the measurements above are listed with their variable in `MANUAL_SPECS` (`scripts/affected-specs-lib.mjs`). The engines config reads that table, and `affected-specs.mjs` reports a changed one as `NOT RUN` instead of running it. Add a new manual spec there.

Static port: `PORT`, else `ROTA_PORT_BASE`, else 4175.

## Parallel tests

Independent tests run with two workers by default, also inside `online-app.spec.ts`, as the merge train does. `PW_WORKERS=1` runs serially for debugging; allowed values are 1 to 4. Checksums, browser projects, assertions and timeouts do not depend on the worker count. Suites run one after another, without extra retries.

One run shares the static server on `PORT`. For each online/WebRTC test, `signaling.ts` starts the real server app with a memory store in the test process on port `SIGNAL_PORT + parallelIndex`. Without `SIGNAL_PORT` the signaling base follows the static port if `PORT` or `ROTA_PORT_BASE` is set, else it is 3175. The fixture waits for server start and stop; browser contexts close first. A fresh server per test isolates the quick-match queues and the limit of 20 connections per minute and IP, which one server per worker would share between fast consecutive tests.

For `POST /connect-failures` the fixture injects via `AppDeps.connectFailures` a limit of 10 reports per minute and address, because the app contexts share one loopback address. The global cap stays 10 per minute. Production keeps 2 per minute and address: a single player's third wrong room code within a minute gets a 429 for the diagnostic report. Only the report is dropped, not game flow. Server unit tests check the production limit and global cap with defaults.

The static port and the signaling range must not overlap. `ROTA_PORT_BASE` (lower bound), `ROTA_PORT_BLOCK` (optional width, needs a base) and the CLI worker-count check before binding work as in `tests/visual/README.md` "Parallel runs". Example for an assigned block 20200–20299:

```sh
ROTA_PORT_BASE=20200 ROTA_PORT_BLOCK=100 PORT=20200 pnpm test:engines
```

`PORT=$ROTA_PORT_BASE pnpm test:engines` also works without `SIGNAL_PORT` and `ROTA_PORT_BLOCK`; `SIGNAL_PORT` sets an explicit signaling base.

Ports use `parallelIndex`, which survives a worker restart, not the growing `workerIndex`. Parallel invocations need their own worktrees and port blocks.
Online app tests need current debug-hook builds (`pnpm build:test && pnpm build:cloud:test`, or `pnpm test:visual` first; `pnpm build` and `pnpm check` have no hook, #1046). `pnpm test:engines` builds only the sim harness.

## Manual lockstep in two tabs

The automatic test uses one document. To run the same harness in two real tabs:

```
pnpm exec vite build --config tests/engines/vite.config.ts
PORT=4175 node tests/visual/serve.mjs
```

Then open two windows side by side in the same browser:

- `http://localhost:4175/tests/visual/__out__/engines/index.html?side=0`
- `http://localhost:4175/tests/visual/__out__/engines/index.html?side=1`

Optional: `&delay=4&ticks=2000`, the same in both windows.

The tabs wait for each other; order does not matter. At the end both show `tick 1000/1000`, the same `checksum`, and `replay` (recomputed in the browser); both values must match. `desync at tick …` means the two sides diverged.

Use two windows, not two tabs in one window: the browser throttles timers of hidden tabs, which slows the run without changing the result.
