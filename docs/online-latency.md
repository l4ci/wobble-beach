<a id="vorhersage-bei-hoher-latenz"></a>
# Prediction at high latency

[Online](online.md) · [Issue #1880](https://github.com/l4ci/wobble-beach/issues/1880)

<a id="wiederholen"></a>
## Reproduce

```sh
pnpm exec vitest run tests/unit/net/latency.test.ts --reporter=verbose --silent=false
```

Five runs use two production runners at 60 Hz for 60 network seconds. The ordered, reliable `tests/unit/net/lossy-link.ts` channel delivers after half an RTT, advances in 1-ms steps, and adds neither loss nor jitter. Both directions share a latency profile. Rising RTT starts at 60 ms, rises linearly during seconds 20-40 to 300 ms, then stays there.

Unchanged `delayFor` selects three buffer ticks for initial 60 ms RTT, four for other constant profiles; rising RTT retains three. Five identical handshake pings would select identically; handshake itself is unmeasured. Prediction remains capped at eight ticks.

Players reverse every 45 ticks and jump every 70; player two is offset 37 ticks, matching #829/#909 inputs. All runs use normal speed, online rules, five sets and sim seed 1; none may end early. After measurement, remaining input drains until both peers confirm matching checksums at one checkpoint. Drain time is excluded.

<a id="messgrößen"></a>
## Metrics

- Corrections/peer-minute: mean of both `netStats().corrections` counters per network minute. A runner call counts once when predicted inputs change, including invisible changes and multiple corrected inputs.
- Largest correction: save the last displayed preview before delivery; after running, recompute that **same tick** from the confirmed state or by replaying with independent RNG. Measure maximum Euclidean ball/player-centre displacement in game coordinates (800-pixel field width). Exclude ordinary frame movement and frames without displayed prediction. Idle-input controls at 300 ms and fully buffered changing-input controls at 120 ms must report zero despite ongoing physics.
- Stalls: sum across peers. Episodes run from the first unsuccessful runner call to the next successful one; maximum duration is frame count times 1000/60 ms. No pauses or deliberately stopped runners.

`[#1880]` JSON lines also contain per-peer counters, observed RTT, waits, prediction depth and common checkpoint.

<a id="entscheidung-für-1880"></a>
## Decision for #1880

The fixed 2-4-tick buffer stays. Above 120 ms it cannot prevent all prediction, so corrections appear at 200 and 300 ms; eight prediction ticks prevent stalls in every profile of the repro. "Insufficient buffer" here means corrections, without measured freezes.

The added input delay and the benefit of larger or adaptive buffers were not compared, so #829's evidence requirement for incompatible changes is unmet. Any proposal needs a separate issue that compares correction distance, stalls and input delay with this repro. Adaptive buffering also needs a peer-agreed effective tick and log verification. The repro changes neither buffer, wire format nor DataChannel.

<a id="grenzen"></a>
## Limits

Deterministic model measurements isolate latency/buffering from local frame stalls, loss and retransmission; they measure neither browser/SCTP behavior nor input-to-display latency. Asymmetric paths, mobile burst jitter and other speeds are unrepresented. Maximum correction applies only to these inputs, with no general upper bound. Real DataChannel measurements with loss remain [#909](https://github.com/l4ci/wobble-beach/issues/909).
