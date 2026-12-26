# Prediction at high latency

[Online](online.md) · [Issue #1880](https://github.com/l4ci/wobble-beach/issues/1880) · [Issue #2653](https://github.com/l4ci/wobble-beach/issues/2653) · [Issue #2890](https://github.com/l4ci/wobble-beach/issues/2890)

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

## Fewer messages (#2890)

Until #2890 each side sent one `input` message per tick. Now `src/net/input-batch.ts` sits between the match and its channel. It packs frames and checkpoints into `inputs` messages and unpacks them on arrival, so lockstep, runner and every control message work as before.

- A frame the other side would predict wrong is sent on its own tick. Every tick earns half a message of credit, up to three, so an input that changes on every tick goes out every second tick.
- A frame the other side predicts right waits for the next message, at most three ticks in one message.
- A side one tick from its prediction limit sets `hurry` in its messages. For the next 120 ticks the other side then packs at most two ticks.
- Every message other than a ping first sends what waits. So does a side that stops sampling: pause, lost link, prediction limit, desync.

The message format changed without a protocol number: the handshake refuses a peer with another build.

### Messages, bytes and delay

Model, one minute, no loss, before / after. "Delay" is the mean time until a changed frame has arrived (for the player who stands still: any frame) at a 60 ms round trip.

| Player | Messages/s | Bytes/s | Delay ms |
| --- | ---: | ---: | ---: |
| keys: turns and jumps | 64.0 / 23.1 | 7159 / 3160 | 30.0 / 30.0 |
| finger: moves with short rests | 64.0 / 31.6 | 7127 / 5504 | 30.0 / 36.8 |
| finger that never rests | 64.0 / 32.0 | 7129 / 6805 | 30.0 / 38.3 |
| stands still | 64.0 / 22.0 | 7191 / 2881 | 30.0 / 46.6 |

64 messages are 60 frames, two checkpoints, a ping and its answer. `tests/unit/net/input-batch.test.ts` checks the limits and prints a `[#2890]` line per player.

### Corrections and stalls

Inputs of #1880 (keys), one minute, before / after. With loss: mean of six seeds, every message lost with this chance, sent again after 250 ms, doubling.

| Round trip | Loss | Messages/s | Corrections/min | Largest px | Stalls/min | Stalled ms/min |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 60 ms | 0 % | 64.0 / 23.1 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| 60 ms | 2 % | 56.8 / 29.8 | 79 / 80 | 132 / 116 | 31 / 18 | 6928 / 3796 |
| 60 ms | 5 % | 47.3 / 26.4 | 70 / 69 | 116 / 116 | 57 / 38 | 16168 / 11423 |
| 120 ms | 0 % | 64.0 / 23.1 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| 120 ms | 2 % | 56.3 / 29.3 | 79 / 72 | 128 / 128 | 30 / 51 | 7457 / 5104 |
| 120 ms | 5 % | 46.4 / 25.7 | 63 / 64 | 128 / 128 | 57 / 84 | 17011 / 12626 |
| 200 ms | 0 % | 64.0 / 23.1 | 180 / 180 | 39 / 39 | 0 / 0 | 0 / 0 |
| 200 ms | 2 % | 53.6 / 28.3 | 75 / 72 | 132 / 128 | 77 / 53 | 10047 / 7136 |
| 200 ms | 5 % | 44.0 / 24.7 | 66 / 66 | 132 / 128 | 106 / 85 | 19368 / 14919 |
| 300 ms | 0 % | 64.0 / 24.2 | 180 / 179 | 85 / 85 | 0 / 0 | 0 / 0 |
| 300 ms | 2 % | 49.7 / 26.8 | 114 / 115 | 132 / 132 | 71 / 51 | 13841 / 10348 |
| 300 ms | 5 % | 40.1 / 22.8 | 79 / 86 | 132 / 128 | 99 / 79 | 23080 / 18695 |
| 60-300 ms rising | 0 % | 64.0 / 26.3 | 111 / 110 | 83 / 83 | 0 / 0 | 0 / 0 |
| 60-300 ms rising | 2 % | 52.3 / 28.1 | 90 / 98 | 132 / 128 | 59 / 42 | 11288 / 7555 |
| 60-300 ms rising | 5 % | 42.7 / 24.1 | 73 / 77 | 132 / 132 | 87 / 69 | 20584 / 16152 |

The moving finger:

| Round trip | Loss | Messages/s | Corrections/min | Largest px | Stalls/min | Stalled ms/min |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 60 ms | 0 % | 64.0 / 31.6 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| 60 ms | 2 % | 56.8 / 29.9 | 847 / 535 | 102 / 95 | 31 / 20 | 6928 / 4332 |
| 60 ms | 5 % | 47.3 / 26.7 | 610 / 438 | 102 / 102 | 57 / 41 | 16168 / 11504 |
| 120 ms | 0 % | 64.0 / 31.6 | 0 / 906 | 0 / 14 | 0 / 0 | 0 / 0 |
| 120 ms | 2 % | 56.3 / 29.8 | 827 / 532 | 99 / 102 | 30 / 50 | 7457 / 4835 |
| 120 ms | 5 % | 46.4 / 25.8 | 560 / 417 | 102 / 102 | 57 / 85 | 17011 / 12761 |
| 200 ms | 0 % | 64.0 / 31.6 | 2222 / 1406 | 39 / 51 | 0 / 0 | 0 / 0 |
| 200 ms | 2 % | 53.6 / 28.7 | 798 / 519 | 102 / 98 | 77 / 56 | 10047 / 7051 |
| 200 ms | 5 % | 44.0 / 24.7 | 557 / 406 | 102 / 100 | 106 / 88 | 19368 / 15280 |
| 300 ms | 0 % | 64.0 / 31.6 | 2218 / 1402 | 73 / 83 | 0 / 0 | 0 / 0 |
| 300 ms | 2 % | 49.7 / 27.1 | 1243 / 842 | 101 / 100 | 71 / 56 | 13841 / 10320 |
| 300 ms | 5 % | 40.1 / 22.6 | 742 / 583 | 102 / 102 | 99 / 78 | 23080 / 18730 |
| 60-300 ms rising | 0 % | 64.0 / 31.7 | 1357 / 839 | 77 / 85 | 0 / 0 | 0 / 0 |
| 60-300 ms rising | 2 % | 52.3 / 28.2 | 999 / 676 | 100 / 99 | 59 / 45 | 11288 / 8047 |
| 60-300 ms rising | 5 % | 42.7 / 24.6 | 644 / 513 | 102 / 99 | 87 / 81 | 20584 / 16432 |

Bursts and hitches of [#2653](#uneven-delay-loss-bursts-and-hitches-2653): the corrections stay close, but a burst of 150 ms freezes the picture for 150 instead of 117 ms at normal speed, because up to two quiet ticks were still waiting when it began. The tables there were measured with one message per tick.

### Compared with plain bundles

Two ticks in every message also halve the messages. But that delays every second change by a tick, and at 120 ms the buffer has only 7 ms to spare: 89 corrections a minute with keys where there were none, and still 32 messages a second for a player who stands still.

### Limits

- A finger at a 40 or 120 ms round trip sees new small corrections of the other player, up to 15 px, because every second frame arrives a tick later than the buffer covers. With 30 ms of jitter at 120 ms, about 700 a minute are visible before and after; the largest grows from 14 to 28 px.
- Above 360 ms the stalls start earlier: at 380 ms round trip the model stalls for 4.6 s a minute, where it stalled only from 400 ms on before.
- Ticks are confirmed up to two ticks later while the other player's input does not change, and sounds and points with them.
- Model only. Neither the packets on a real link nor the heat of a phone was measured.
