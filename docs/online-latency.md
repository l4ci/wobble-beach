# Prediction at high latency

[Online](online.md) · [Issue #1880](https://github.com/l4ci/wobble-beach/issues/1880) · [Issue #2653](https://github.com/l4ci/wobble-beach/issues/2653)

## Constant and rising delay (#1880)

### Reproduce

```sh
pnpm exec vitest run tests/unit/net/latency.test.ts --reporter=verbose --silent=false
```

Five runs use two production runners at 60 Hz for 60 network seconds. The ordered, reliable `tests/unit/net/lossy-link.ts` channel delivers after half an RTT, advances in 1-ms steps, and adds neither loss nor jitter. Both directions share a latency profile. Rising RTT starts at 60 ms, rises linearly during seconds 20-40 to 300 ms, then stays there.

Unchanged `delayFor` selects three buffer ticks for initial 60 ms RTT, four for other constant profiles; rising RTT retains three. Five identical handshake pings would select identically; handshake itself is unmeasured. Prediction remains capped at eight ticks.

Players reverse every 45 ticks and jump every 70; player two is offset 37 ticks, matching #829/#909 inputs. All runs use normal speed, online rules, five sets and sim seed 1; none may end early. After measurement, remaining input drains until both peers confirm matching checksums at one checkpoint. Drain time is excluded.

### Metrics

- Corrections/peer-minute: mean of both `netStats().corrections` counters per network minute. A runner call counts once when predicted inputs change, including invisible changes and multiple corrected inputs.
- Largest correction: save the last displayed preview before delivery; after running, recompute that **same tick** from the confirmed state or by replaying with independent RNG. Measure maximum Euclidean ball/player-centre displacement in game coordinates (800-pixel field width). Exclude ordinary frame movement and frames without displayed prediction. Idle-input controls at 300 ms and fully buffered changing-input controls at 120 ms must report zero despite ongoing physics.
- Stalls: sum across peers. Episodes run from the first unsuccessful runner call to the next successful one; maximum duration is the time between those two calls. No pauses or deliberately stopped runners.

`[#1880]` JSON lines also contain per-peer counters, observed RTT, waits, prediction depth and common checkpoint.

### Decision for #1880

The fixed 2-4-tick buffer stays. Above 120 ms it cannot prevent all prediction, so corrections appear at 200 and 300 ms; eight prediction ticks prevent stalls in every profile of the repro. "Insufficient buffer" here means corrections, without measured freezes.

The added input delay and the benefit of larger or adaptive buffers were not compared, so #829's evidence requirement for incompatible changes is unmet. Any proposal needs a separate issue that compares correction distance, stalls and input delay with this repro. Adaptive buffering also needs a peer-agreed effective tick and log verification. The repro changes neither buffer, wire format nor DataChannel.

### Limits

Deterministic model measurements isolate latency/buffering from local frame stalls, loss and retransmission; they measure neither browser/SCTP behavior nor input-to-display latency. Uneven paths, loss bursts, hitches and Turbo are measured [below](#uneven-delay-loss-bursts-and-hitches-2653). Maximum correction applies only to these inputs, with no general upper bound. Real DataChannel measurements with loss remain [#909](https://github.com/l4ci/wobble-beach/issues/909).

## Uneven delay, loss bursts and hitches (#2653)

### Reproduce

```sh
# Model: deterministic, ten minutes of play per row, about 20 s
WB_EXPERIENCE=1 pnpm exec vitest run tests/unit/net/experience.test.ts --reporter=verbose --silent=false

# Browser: one minute of play per scenario and speed, about 11 minutes; nothing else may load the machine
pnpm exec vite build --config tests/engines/vite.config.ts
WB_EXPERIENCE=1 PW_WORKERS=1 pnpm exec playwright test -c tests/engines/playwright.config.ts online-experience --project chromium
```

Both print one `[#2653]` JSON line per peer and the common checkpoint of each run. Without `WB_EXPERIENCE` the model plays one minute per scenario inside `pnpm test` and the browser spec does not register. Settings and metrics are shared: `tests/engines/online-experience.ts`.

### Settings

- The round trip is 120 ms everywhere, so `delayFor` gives four buffer ticks at both speeds. Symmetric: 60 ms each way. Uneven: A's messages take 20 ms, B's take 100 ms.
- Loss burst: every message in both directions is lost for 150 ms, at 10, 20, 30, 40 and 50 s.
- Hitch: A's main thread is blocked for 250 ms, at 15, 25, 35, 45 and 55 s. Combined: uneven delay, bursts and hitches.
- Turbo runs 75 ticks a second, normal speed 60. Inputs are the script of #1880 by tick, so every scenario gets the same ones. The model repeats each row with ten start phases of that script, because one minute meets the ball too rarely.

| | Model | Browser |
| --- | --- | --- |
| Peers | one process, 1 ms clock | two Chromium contexts, real DataChannel |
| Delay and loss | `lossy-link.ts`, retry after 250 ms, doubling | UDP forwarder `lossy-udp.ts`, retries by the browser's SCTP |
| Frames | exact 60 Hz | the game's `startLoop` on real animation frames |
| Hitch | frames and message handlers held back | busy loop on the main thread |
| Repeatable | exactly | no: one sample each on a development machine |

### Metrics

- Ball and player corrections: at each draw, the tick of the previous draw is computed again from the inputs known now. The distance between both versions of that **same tick** is the correction, in game pixels (field width 800). Only draws with a distance above zero count. The game does not smooth corrections, so this is the jump on screen.
- Stall: from the first tick the runner refuses to the next one it runs. A hitch is not a stall of its own peer: that picture freezes for the 250 ms as a long frame.
- Input to display: from the last draw before a changed input is sampled to the first draw that contains its tick. This is the longest wait a press can have: four buffer ticks and one frame. It ends at the draw call and excludes input device, compositor and screen. Interpolation between ticks can show the full movement up to one tick later.

### Model measurements

| Scenario | Speed | Peer | Ball corrections/min | Largest ball px | Player corrections/min | Largest player px | Stalls/min | Stalled ms/min | Longest stall ms | Input median / p95 / max ms |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| symmetric | normal | A | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 83 / 83 / 83 |
| symmetric | normal | B | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 83 / 83 / 83 |
| uneven delay | normal | A | 1.9 | 23.8 | 181.5 | 39.5 | 0 | 0 | 0 | 83 / 83 / 83 |
| uneven delay | normal | B | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 83 / 83 / 83 |
| loss burst | normal | A | 0 | 0 | 3.5 | 98.5 | 5 | 584 | 117 | 83 / 83 / 200 |
| loss burst | normal | B | 0.4 | 85.8 | 3.2 | 131.6 | 5 | 584 | 117 | 83 / 83 / 200 |
| hitch | normal | A | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 83 / 83 / 333 |
| hitch | normal | B | 1.8 | 48.7 | 128.8 | 83.4 | 5 | 766 | 167 | 83 / 83 / 250 |
| combined | normal | A | 0.6 | 14 | 88.5 | 98.5 | 5 | 432 | 150 | 83 / 83 / 333 |
| combined | normal | B | 1.3 | 85.8 | 87.1 | 98.5 | 10 | 1170 | 167 | 83 / 83 / 250 |
| symmetric | Turbo | A | 0.9 | 5 | 180.7 | 14.8 | 0 | 0 | 0 | 67 / 83 / 83 |
| symmetric | Turbo | B | 1.5 | 13.8 | 175.8 | 17.6 | 0 | 0 | 0 | 67 / 83 / 83 |
| uneven delay | Turbo | A | 2.8 | 64.7 | 214.3 | 62.7 | 0 | 0 | 0 | 67 / 83 / 83 |
| uneven delay | Turbo | B | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 67 / 83 / 83 |
| loss burst | Turbo | A | 1 | 13.2 | 178.2 | 98.5 | 5 | 750 | 150 | 67 / 83 / 233 |
| loss burst | Turbo | B | 1.8 | 31.6 | 173.6 | 127.5 | 5 | 750 | 150 | 67 / 83 / 233 |
| hitch | Turbo | A | 0.8 | 12.4 | 132.3 | 27.1 | 0 | 0 | 0 | 67 / 83 / 317 |
| hitch | Turbo | B | 1.6 | 24.7 | 154.1 | 102.7 | 5 | 783 | 167 | 67 / 83 / 250 |
| combined | Turbo | A | 1.1 | 20.7 | 140.5 | 92.9 | 8 | 816 | 183 | 67 / 83 / 333 |
| combined | Turbo | B | 1.3 | 53.1 | 104.4 | 131.6 | 13 | 1619 | 184 | 67 / 83 / 250 |

### Browser observations

| Scenario | Speed | Peer | Ball corrections/min | Largest ball px | Player corrections/min | Largest player px | Stalls/min | Stalled ms/min | Longest stall ms | Input median / p95 / max ms |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| symmetric | normal | A | 1 | 4.7 | 14 | 13.8 | 0 | 0 | 0 | 83 / 90 / 90 |
| symmetric | normal | B | 0 | 0 | 12 | 13.8 | 0 | 0 | 0 | 83 / 89 / 90 |
| uneven delay | normal | A | 2 | 21.6 | 179 | 43.3 | 0 | 0 | 0 | 83 / 89 / 90 |
| uneven delay | normal | B | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 83 / 89 / 100 |
| loss burst | normal | A | 0 | 0 | 0 | 0 | 5 | 900 | 184 | 83 / 85 / 87 |
| loss burst | normal | B | 0 | 0 | 1 | 5.5 | 5 | 900 | 183 | 83 / 85 / 100 |
| hitch | normal | A | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 83 / 86 / 88 |
| hitch | normal | B | 0 | 0 | 129 | 76.4 | 5 | 655 | 136 | 83 / 87 / 198 |
| combined | normal | A | 0 | 0 | 31 | 39.5 | 6 | 1301 | 300 | 83 / 84 / 385 |
| combined | normal | B | 0 | 0 | 136 | 124.5 | 10 | 1915 | 231 | 83 / 86 / 316 |
| symmetric | Turbo | A | 1 | 4.7 | 227 | 14.8 | 0 | 0 | 0 | 67 / 68 / 70 |
| symmetric | Turbo | B | 1 | 0.3 | 220 | 17.6 | 0 | 0 | 0 | 67 / 84 / 88 |
| uneven delay | Turbo | A | 2 | 32.1 | 219 | 64.7 | 0 | 0 | 0 | 67 / 69 / 70 |
| uneven delay | Turbo | B | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 68 / 85 / 87 |
| loss burst | Turbo | A | 2 | 4.7 | 158 | 92.9 | 8 | 2966 | 617 | 68 / 85 / 667 |
| loss burst | Turbo | B | 3 | 42.2 | 97 | 98.4 | 10 | 2906 | 603 | 67 / 85 / 683 |
| hitch | Turbo | A | 2 | 11.2 | 221 | 51.4 | 0 | 0 | 0 | 67 / 69 / 310 |
| hitch | Turbo | B | 0 | 0 | 61 | 38.2 | 5 | 689 | 152 | 67 / 83 / 232 |
| combined | Turbo | A | 1 | 21.6 | 128 | 87.6 | 6 | 2211 | 633 | 67 / 83 / 310 |
| combined | Turbo | B | 0 | 0 | 86 | 116.3 | 14 | 2843 | 556 | 67 / 87 / 319 |

All runs, in the model and in the browser, ended with matching checksums at a checkpoint both peers confirmed after every tick they had shown.

### What the figures say

- Uneven delay hurts one player only. A, who waits 100 ms for B's inputs, gets about 180 player corrections a minute at normal speed; B gets none. `delayFor` sees the round trip and assumes equal halves.
- Turbo shortens the same four ticks from 67 to 53 ms. That no longer covers 60 ms, so even the symmetric link corrects players about 180 times a minute in the model and 220 times in the browser.
- Ball corrections stay rare, at most 3 a minute, because only a mispredicted touch moves the ball. They can be large: 86 px in the model, 42 px in the browser.
- A burst always stalls both peers, because prediction ends after eight ticks. The browser waits longer than the model: up to 184 ms at normal speed and 617 ms on Turbo in the burst scenario, 633 ms combined. The model's fixed retry time therefore understates real loss.
- A hitch of A costs B more than A. The frame loop makes up at most 100 ms, so A falls behind; B runs into the prediction limit, stalls once per hitch and then keeps predicting further ahead. Nothing lines the two clocks up again, which is why B's corrections go on between hitches.
- The median input delay does not change with the network: 83 ms at normal speed, 67 ms on Turbo. Only presses that meet a stall or hitch take longer, up to 385 ms at normal speed and 683 ms on Turbo in the browser.

### Smoothness against control response

Model only, with other buffers than the game would choose (it uses 2 to 4 ticks):

| Buffer | Scenario | Speed | Input median ms | Ball corrections/min A, B | Player corrections/min A, B | Stalled ms/min A, B |
| ---: | --- | --- | ---: | --- | --- | --- |
| 2 | uneven delay | normal | 50 | 2.6, 0 | 182.5, 0 | 0, 0 |
| 4 | uneven delay | normal | 83 | 1.9, 0 | 181.5, 0 | 0, 0 |
| 6 | uneven delay | normal | 117 | 0, 0 | 1.4, 0 | 0, 0 |
| 2 | combined | normal | 50 | 1, 2.4 | 160, 140.7 | 733, 1502 |
| 4 | combined | normal | 83 | 0.6, 1.3 | 88.5, 87.1 | 432, 1170 |
| 6 | combined | normal | 117 | 0.8, 1.3 | 59.4, 73.7 | 132, 835 |
| 2 | uneven delay | Turbo | 50 | 3.7, 0.8 | 214.9, 88.2 | 0, 0 |
| 4 | uneven delay | Turbo | 67 | 2.8, 0 | 214.3, 0 | 0, 0 |
| 6 | uneven delay | Turbo | 100 | 1.1, 0 | 214, 0 | 0, 0 |
| 2 | combined | Turbo | 50 | 2, 2.8 | 194.6, 165.5 | 1082, 1886 |
| 4 | combined | Turbo | 67 | 1.1, 1.3 | 140.5, 104.4 | 816, 1619 |
| 6 | combined | Turbo | 100 | 0.8, 0.6 | 104.7, 87 | 583, 1386 |

Two more buffer ticks than the game's four raise the median by 33 to 34 ms at both speeds, in good and bad conditions. At normal speed, six ticks cover the slow direction and remove nearly all corrections from uneven delay. On Turbo, player corrections stay as frequent there and only get smaller. In the combined scenario six ticks reduce corrections and stalls but remove neither. Two ticks answer 17 to 33 ms sooner, with more corrections everywhere and longer total stalls in the combined scenario.

Nothing was tuned here. The buffer, the prediction limit and the missing clock alignment after a hitch are for a separate decision.

### Limits

One input script and one match seed. Delay is constant apart from the bursts; mobile jitter is not covered. The browser runs use the production runner, link and frame loop in a test page, without the game's drawing work, on one machine and in Chromium only. One minute per browser row is too short for firm ball-correction rates.

## One more tick for a varying link (#2930)

```sh
WB_EXPERIENCE=1 pnpm exec vitest run tests/unit/net/input-delay.test.ts --disable-console-intercept
```

The host chose the input delay from half the median round trip plus 8 ms to spare. At 50 and 80 ms a small variation was then enough for corrections. `delayFor` now spares twice the measured variation more, up to 16 ms in all. The variation is the difference between the shortest and the second longest of the five pings, so one slow answer does not count. The delay stays at 2 to 4 ticks, and the host alone decides it and sends it in `start`.

Each row is 24 matches of 30 seconds in the model of #2925: both sides in step, a finger that never rests, 60 Hz screens that refresh at different moments. The delay comes from the real handshake over the same link. The round trip is the mean; each way varies by the given span. Corrections are runner corrections per minute, the input delay is the mean from input to display. Left of each arrow: before.

| Speed | Round trip | Variation each way | Matches with 2 / 3 / 4 ticks | Corrections/min host | Corrections/min guest | Largest px host, guest | Input delay ms host, guest |
| --- | ---: | ---: | --- | ---: | ---: | --- | --- |
| normal | 30 | 0 | 24 / 0 / 0 -> 24 / 0 / 0 | 0 -> 0 | 0 -> 0 | 0, 0 -> 0, 0 | 50, 50 -> 50, 50 |
| normal | 30 | 2 | 24 / 0 / 0 -> 24 / 0 / 0 | 0 -> 0 | 0 -> 0 | 0, 0 -> 0, 0 | 50, 50 -> 50, 50 |
| normal | 30 | 5 | 24 / 0 / 0 -> 24 / 0 / 0 | 0 -> 0 | 0 -> 0 | 0, 0 -> 0, 0 | 50, 50 -> 50, 50 |
| normal | 30 | 10 | 24 / 0 / 0 -> 24 / 0 / 0 | 16 -> 16 | 0 -> 0 | 14, 0 -> 14, 0 | 50, 50 -> 50, 50 |
| normal | 50 | 0 | 24 / 0 / 0 -> 24 / 0 / 0 | 0 -> 0 | 10 -> 10 | 0, 14 -> 0, 14 | 50, 50 -> 50, 50 |
| normal | 50 | 2 | 5 / 19 / 0 -> 1 / 23 / 0 | 0 -> 0 | 9 -> 9 | 0, 14 -> 0, 14 | 63.2, 63.2 -> 66, 66 |
| normal | 50 | 5 | 11 / 13 / 0 -> 0 / 24 / 0 | 14 -> 0 | 149 -> 0 | 14, 14 -> 0, 0 | 59, 59 -> 66.7, 66.7 |
| normal | 50 | 10 | 13 / 11 / 0 -> 0 / 24 / 0 | 85 -> 0 | 198 -> 0 | 14, 14 -> 0, 0 | 57.6, 57.6 -> 66.7, 66.7 |
| normal | 80 | 0 | 0 / 24 / 0 -> 0 / 24 / 0 | 0 -> 0 | 0 -> 0 | 0, 0 -> 0, 0 | 66.7, 66.7 -> 66.7, 66.7 |
| normal | 80 | 2 | 0 / 24 / 0 -> 0 / 7 / 17 | 0 -> 0 | 67 -> 0 | 0, 15 -> 0, 0 | 66.7, 66.7 -> 78.5, 78.5 |
| normal | 80 | 5 | 0 / 24 / 0 -> 0 / 0 / 24 | 0 -> 0 | 148 -> 0 | 0, 15 -> 0, 0 | 66.7, 66.7 -> 83.3, 83.3 |
| normal | 80 | 10 | 0 / 24 / 0 -> 0 / 0 / 24 | 27 -> 0 | 267 -> 0 | 14, 15 -> 0, 0 | 66.7, 66.7 -> 83.3, 83.3 |
| normal | 100 | 0 | 0 / 0 / 24 -> 0 / 0 / 24 | 1 -> 1 | 0 -> 0 | 3, 0 -> 3, 0 | 83.3, 83.3 -> 83.3, 83.3 |
| normal | 100 | 2 | 0 / 0 / 24 -> 0 / 0 / 24 | 4 -> 4 | 0 -> 0 | 14, 0 -> 14, 0 | 83.3, 83.3 -> 83.3, 83.3 |
| normal | 100 | 5 | 0 / 0 / 24 -> 0 / 0 / 24 | 19 -> 19 | 0 -> 0 | 14, 0 -> 14, 0 | 83.3, 83.3 -> 83.3, 83.3 |
| normal | 100 | 10 | 0 / 0 / 24 -> 0 / 0 / 24 | 95 -> 95 | 0 -> 0 | 14, 0 -> 14, 0 | 83.3, 83.3 -> 83.3, 83.3 |
| Turbo | 30 | 0 | 24 / 0 / 0 -> 24 / 0 / 0 | 1193 -> 1193 | 0 -> 0 | 15, 0 -> 15, 0 | 43.3, 43.3 -> 43.3, 43.3 |
| Turbo | 30 | 2 | 24 / 0 / 0 -> 20 / 4 / 0 | 1237 -> 1053 | 34 -> 34 | 15, 14 -> 15, 14 | 43.3, 43.3 -> 45.6, 45.6 |
| Turbo | 30 | 5 | 24 / 0 / 0 -> 4 / 20 / 0 | 1296 -> 287 | 73 -> 0 | 15, 14 -> 14, 0 | 43.3, 43.3 -> 54.4, 54.4 |
| Turbo | 30 | 10 | 24 / 0 / 0 -> 0 / 24 / 0 | 1226 -> 8 | 132 -> 0 | 15, 14 -> 5, 0 | 43.3, 43.3 -> 56.7, 56.7 |
| Turbo | 50 | 0 | 0 / 24 / 0 -> 0 / 24 / 0 | 0 -> 0 | 5 -> 5 | 0, 14 -> 0, 14 | 56.7, 56.7 -> 56.7, 56.7 |
| Turbo | 50 | 2 | 0 / 24 / 0 -> 0 / 24 / 0 | 16 -> 16 | 40 -> 40 | 14, 14 -> 14, 14 | 56.7, 56.7 -> 56.7, 56.7 |
| Turbo | 50 | 5 | 0 / 24 / 0 -> 0 / 9 / 15 | 98 -> 12 | 82 -> 39 | 14, 14 -> 14, 5 | 56.7, 56.7 -> 65, 65 |
| Turbo | 50 | 10 | 0 / 24 / 0 -> 0 / 8 / 16 | 232 -> 41 | 148 -> 65 | 14, 14 -> 14, 5 | 56.7, 56.7 -> 65.6, 65.6 |
| Turbo | 80 | 0 | 0 / 0 / 24 -> 0 / 0 / 24 | 0 -> 0 | 524 -> 524 | 0, 15 -> 0, 15 | 70, 70 -> 70, 70 |
| Turbo | 80 | 2 | 0 / 0 / 24 -> 0 / 0 / 24 | 0 -> 0 | 603 -> 603 | 0, 15 -> 0, 15 | 70, 70 -> 70, 70 |
| Turbo | 80 | 5 | 0 / 0 / 24 -> 0 / 0 / 24 | 0 -> 0 | 678 -> 678 | 0, 18 -> 0, 18 | 70, 70 -> 70, 70 |
| Turbo | 80 | 10 | 0 / 0 / 24 -> 0 / 0 / 24 | 14 -> 14 | 784 -> 784 | 14, 28 -> 14, 28 | 70, 70 -> 70, 70 |
| Turbo | 100 | 0 | 0 / 0 / 24 -> 0 / 0 / 24 | 3457 -> 3457 | 0 -> 0 | 57, 0 -> 57, 0 | 70, 70 -> 70, 70 |
| Turbo | 100 | 2 | 0 / 0 / 24 -> 0 / 0 / 24 | 3420 -> 3420 | 0 -> 0 | 66, 0 -> 66, 0 | 70, 70 -> 70, 70 |
| Turbo | 100 | 5 | 0 / 0 / 24 -> 0 / 0 / 24 | 3212 -> 3212 | 92 -> 92 | 67, 14 -> 67, 14 | 70.1, 70 -> 70.1, 70 |
| Turbo | 100 | 10 | 0 / 0 / 24 -> 0 / 0 / 24 | 2954 -> 2954 | 207 -> 207 | 69, 14 -> 69, 14 | 70.1, 70 -> 70.1, 70 |

A steady link keeps its delay: it had next to no corrections at normal speed, and 16 ms for everyone would have made steady links of 40, 70 and 80 ms slower by one tick for nothing. On Turbo a steady 30 ms link still has many corrections, because its ticks do not line up with 60 Hz frames; on a 120 Hz screen the model shows none there. Links that already have four ticks stay as they were.

The built game in two Chromium pages over the UDP forwarder, two matches of 15 seconds per row, at normal speed. The browser adds a few milliseconds and some variation of its own, so a link of 50 ms measures about 54 and has three ticks already:

| Round trip | Variation each way | Ticks before, per match | Corrections/min of both sides before | Ticks after | Corrections/min of both sides after |
| ---: | ---: | --- | --- | --- | --- |
| 50 | 0 | 3, 3 | 0, 12 | 3, 3 | 0, 0 |
| 50 | 5 | 3, 3 | 12, 20 | 3, 3 | 0, 0 |
| 80 | 0 | 4, 3 | 0, 108 | 4, 4 | 4, 8 |
| 80 | 5 | 3, 3 | 12, 80 | 4, 4 | 0, 4 |

At 50 ms both have the same three ticks, so that difference is chance. Phone networks are not measured.
