import { delayFor } from '../../../src/net/handshake';
import { IDLE } from '../../../src/sim/input-frame';
import { rallyLog } from '../../engines/golden-logs';
import { commonCheckpoint, createExperiencePeer } from '../../engines/online-experience';
import { lossyLink } from './lossy-link';

const TICK_MS = 1000 / 60;

export const LATENCY_PROFILES = [
  ...[60, 120, 200, 300].map(rtt => ({ name: `${rtt} ms`, initialRtt: rtt, rttAt: () => rtt })),
  { name: '60 to 300 ms', initialRtt: 60, rttAt: (ms: number) => 60 + 240 * Math.max(0, Math.min(1, (ms - 20_000) / 20_000)) },
];

/**
 * #1880: no sockets or browser scheduling. Network time advances in 1 ms steps; runners at 60 Hz.
 * The reliable ordered link preserves order even when latency changes. No loss or retransmission.
 * `seeds` gives each peer its own match seed, which makes them desync.
 * One tick and one draw per frame; `createExperiencePeer` measures what each draw corrected.
 */
export function measureLatency(profile: typeof LATENCY_PROFILES[number], frames = 3600, idle = false, seeds?: readonly [number, number]) {
  const log = rallyLog();
  const delay = delayFor(profile.initialRtt, TICK_MS);
  const link = lossyLink({ seed: 1, loss: 0, latency: ms => profile.rttAt(ms) / 2, rto: 250 });
  let now = 0;
  const peers = ([0, 1] as const).map(side => createExperiencePeer({ side, delay, turbo: false, rules: log.rules, seed: seeds?.[side] ?? log.seed,
    channel: link.ends[side], now: () => now, onDesync: tick => { throw new Error(`desync at ${tick}`); }, ...(idle ? { input: () => IDLE } : {}) }));
  function advance(frame: number) {
    const until = Math.ceil(frame * TICK_MS);
    while (now < until) { now++; link.advance(); }
  }
  for (let frame = 1; frame <= frames; frame++) {
    advance(frame);
    for (const p of peers) { p.tick(); p.draw(now); }
  }
  const results = peers.map(p => {
    const r = p.result();
    return { ...r.net, largestCorrectionPx: Math.max(0, ...r.ballPx, ...r.playerPx), spatialCorrections: r.corrections, over: r.over,
      stalls: r.stallMs.length, stalledFrames: r.stalledTicks, longestStallMs: Math.max(0, ...r.stallMs) };
  });
  // Confirm the final presentation ticks. Drain calls don't enter any measurement.
  const through = peers.map(p => p.runner.ticks);
  for (let i = 1; i <= 120 && peers.some((p, j) => p.runner.confirmedTicks < through[j]); i++) {
    advance(frames + i);
    for (const p of peers) p.runner.tick();
  }
  const drained = peers.every((p, i) => p.runner.confirmedTicks >= through[i]);
  const { tick: common, sums: checksums } = commonCheckpoint(peers.map(p => p.sums));
  for (const p of peers) p.runner.dispose();
  return { profile: profile.name, seconds: frames / 60, delay, results, common, checksums, drained,
    // Per peer-minute, rather than a sum that doubles the apparent rate for one player.
    correctionsPerMinute: results.reduce((sum, p) => sum + p.corrections, 0) / (2 * frames / 3600),
    largestCorrectionPx: Math.max(...results.map(p => p.largestCorrectionPx)),
    stalls: results.reduce((sum, p) => sum + p.stalls, 0),
    longestStallMs: Math.max(...results.map(p => p.longestStallMs)),
  };
}
