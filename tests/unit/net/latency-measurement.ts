import { delayFor } from '../../../src/net/handshake';
import { createLockstep } from '../../../src/net/lockstep';
import { createRunner } from '../../../src/net/runner';
import { checksumMatch } from '../../../src/sim/checksum';
import { IDLE } from '../../../src/sim/input-frame';
import { newMatchState, restartMatch, stepMatch } from '../../../src/sim/match';
import { configFromRules } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame, MatchState, Side } from '../../../src/sim/types';
import { rallyLog } from '../../engines/golden-logs';
import { lossyLink } from './lossy-link';

const TICK_MS = 1000 / 60;
const positions = (m: MatchState) => [m.ball, ...m.blobs].map(p => ({ x: p.x, y: p.y }));
type Positions = ReturnType<typeof positions>;

export const LATENCY_PROFILES = [
  ...[60, 120, 200, 300].map(rtt => ({ name: `${rtt} ms`, initialRtt: rtt, rttAt: () => rtt })),
  { name: '60 to 300 ms', initialRtt: 60, rttAt: (ms: number) => 60 + 240 * Math.max(0, Math.min(1, (ms - 20_000) / 20_000)) },
];

/** Same changing controls as #829/#909, independent of receipt time and local preview. */
const scripted = (side: Side) => (t: number): InputFrame => {
  const right = (t + side * 37) % 90 < 45;
  return { ...IDLE, left: !right, right, axis: right ? 1 : -1, jump: t % 70 === 0, jumpPressed: t % 70 === 0 };
};

/**
 * #1880: no sockets or browser scheduling. Network time advances in 1 ms steps; runners at 60 Hz.
 * The reliable ordered link preserves order even when latency changes. No loss or retransmission.
 * Compare the last displayed provisional state with its reconstruction AFTER receipt at the
 * SAME tick: the largest ball/blob centre displacement is the correction, excluding natural motion.
 */
export function measureLatency(profile: typeof LATENCY_PROFILES[number], frames = 3600, idle = false) {
  const log = rallyLog(), cfg = configFromRules({ ...log.rules, mode: 'online', setsMode: 5 });
  const delay = delayFor(profile.initialRtt, TICK_MS);
  const link = lossyLink({ seed: 1, loss: 0, latency: ms => profile.rttAt(ms) / 2, rto: 250 });
  let now = 0;
  const peers = ([0, 1] as const).map(side => {
    const rng = seededRng(log.seed);
    const match = newMatchState([['orange', 'white'], ['blue', 'white']], ['P1', 'P2']);
    restartMatch(match, cfg, rng);
    const lockstep = createLockstep({ side, delay, checksumEvery: 30 });
    let largestCorrectionPx = 0, spatialCorrections = 0, over = false;
    let stalled = 0, longest = 0, current = 0, episodes = 0;
    let observeThrough: number | null = null, confirmedAtObserved: Positions | null = null;
    const sums = new Map<number, number>();
    const runner = createRunner({ match, cfg, rng, lockstep, channel: link.ends[side], now: () => now,
      sampleLocal: idle ? () => IDLE : scripted(side),
      onDesync: tick => { throw new Error(`desync at ${tick}`); },
      onEvents: (_events, tick) => {
        // Confirmation may pass the old presentation tick before tick() returns.
        if (tick + 1 === observeThrough) confirmedAtObserved = positions(match);
        if ((tick + 1) % 30 === 0) sums.set(tick + 1, checksumMatch(match));
        over ||= match.phase === 'over';
      },
    });
    return { runner, lockstep, sums,
      beforeDelivery() {
        observeThrough = runner.ticks > runner.confirmedTicks ? runner.ticks : null;
        confirmedAtObserved = null;
        return positions(runner.preview);
      },
      frame(before: Positions) {
        const advanced = runner.tick();
        if (advanced) { current = 0; }
        else { stalled++; if (current++ === 0) episodes++; longest = Math.max(longest, current); }
        if (observeThrough !== null) {
          let actual = confirmedAtObserved;
          if (!actual) {
            const shadow = structuredClone(match), shadowRng = seededRng(0);
            shadowRng.seek(rng.state());
            for (let tick = runner.confirmedTicks; tick < observeThrough; tick++) {
              const inputs = lockstep.predictedInputsFor(tick);
              if (!inputs) throw new Error('missing input for corrected preview');
              if (shadow.phase !== 'over') stepMatch(shadow, cfg, inputs, shadowRng);
            }
            actual = positions(shadow);
          }
          const correction = Math.max(...before.map((p, i) => Math.hypot(p.x - actual[i].x, p.y - actual[i].y)));
          largestCorrectionPx = Math.max(largestCorrectionPx, correction);
          if (correction > 0) spatialCorrections++;
        }
        observeThrough = null;
      },
      result: () => ({ ...runner.netStats(), largestCorrectionPx, spatialCorrections, over,
        stalls: episodes, stalledFrames: stalled, longestStallMs: longest * TICK_MS }),
    };
  });
  function advance(frame: number) {
    const until = Math.ceil(frame * TICK_MS);
    while (now < until) { now++; link.advance(); }
  }
  for (let frame = 1; frame <= frames; frame++) {
    const before = peers.map(p => p.beforeDelivery());
    advance(frame);
    peers.forEach((p, i) => p.frame(before[i]));
  }
  const results = peers.map(p => p.result());
  // Confirm the final presentation ticks. Drain calls don't enter any measurement.
  const through = peers.map(p => p.runner.ticks);
  for (let i = 1; i <= 120 && peers.some((p, j) => p.runner.confirmedTicks < through[j]); i++) {
    advance(frames + i);
    for (const p of peers) p.runner.tick();
  }
  const drained = peers.every((p, i) => p.runner.confirmedTicks >= through[i]);
  const common = Math.floor(Math.min(...peers.map(p => p.runner.confirmedTicks)) / 30) * 30;
  const checksums = peers.map(p => p.sums.get(common));
  for (const p of peers) p.runner.dispose();
  return { profile: profile.name, seconds: frames / 60, delay, results, common, checksums, drained,
    // Per peer-minute, rather than a sum that doubles the apparent rate for one player.
    correctionsPerMinute: results.reduce((sum, p) => sum + p.corrections, 0) / (2 * frames / 3600),
    largestCorrectionPx: Math.max(...results.map(p => p.largestCorrectionPx)),
    stalls: results.reduce((sum, p) => sum + p.stalls, 0),
    longestStallMs: Math.max(...results.map(p => p.longestStallMs)),
  };
}
