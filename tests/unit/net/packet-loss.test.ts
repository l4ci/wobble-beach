import { describe, expect, it } from 'vitest';
import { createLockstep } from '../../../src/net/lockstep';
import { createRunner } from '../../../src/net/runner';
import { checksumMatch } from '../../../src/sim/checksum';
import { newMatchState, restartMatch } from '../../../src/sim/match';
import { configFromRules } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame, Side } from '../../../src/sim/types';
import { rallyLog } from '../../engines/golden-logs';
import { IDLE } from '../../engines/rally';
import { lossyLink } from './lossy-link';

/**
 * Evidence for #829: how often and how long does a lockstep match stall on an ordered, reliable channel under packet loss?
 *
 * Model. One step is one tick of network time, 1000/60 ms. One-way latency 50 ms (3 steps): a typical same-region
 * internet path. A lost transmission is retransmitted after an RTO of 250 ms (15 steps), doubling per further loss of the
 * same message. SCTP, which carries a DataChannel, would often recover sooner by fast retransmit, because inputs flow every
 * tick; and a real minimum RTO may be longer. So 250 ms is a middle value, not a worst or best case. Loss and ordering are
 * in `lossy-link.ts`: seeded, no timers, head-of-line blocking per direction.
 *
 * A stall is a step in which a peer could not run a tick (`runner.tick()` returned false): with `maxPredictionTicks` 0 that
 * is lockstep waiting for the other side's input; with 8 (the game's setting) it is the prediction window full, the
 * on-screen freeze. An episode is a run of consecutive stalled steps.
 */
const STEP_MS = 1000 / 60;
const LATENCY = 3, RTO = 15, DELAY = 3, TICKS = 3000;   // 50 s of play

const log = rallyLog();
const rules = configFromRules(log.rules);
const scripted = (side: Side) => (t: number): InputFrame => {
  const right = (t + side * 37) % 90 < 45;
  return { ...IDLE, left: !right, right, axis: right ? 1 : -1, jump: t % 70 === 0, jumpPressed: t % 70 === 0 };
};

function run(loss: number, maxPredictionTicks: 0 | 8, seed = 1) {
  const link = lossyLink({ seed, loss, latency: LATENCY, rto: RTO });
  const peers = ([0, 1] as const).map(side => {
    const rng = seededRng(log.seed);
    const match = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['P1', 'P2']);
    restartMatch(match, rules, rng);
    const lockstep = createLockstep({ side, delay: DELAY, checksumEvery: 30 });
    const sample = scripted(side);
    const runner = createRunner({ maxPredictionTicks, match, cfg: rules, rng, lockstep, channel: link.ends[side], sampleLocal: sample, onDesync: () => { throw new Error('desync'); } });
    return { match, lockstep, runner, episodes: [] as number[], stalled: 0, current: 0 };
  });
  let steps = 0;
  while (peers.some(p => p.runner.ticks < TICKS)) {
    if (++steps > TICKS * 40) throw new Error('stuck');
    link.advance();
    for (const p of peers) {
      if (p.runner.ticks >= TICKS) continue;
      if (p.runner.tick()) { if (p.current) p.episodes.push(p.current); p.current = 0; } else { p.stalled++; p.current++; }
    }
  }
  for (const p of peers) if (p.current) p.episodes.push(p.current);
  // Drain: what is still on the wire arrives and both peers confirm the same ticks.
  // Peers keep ticking while draining, so stop at the first step where both confirmed the same ticks (bounded at 200 steps).
  for (let i = 0; i < 200; i++) {
    link.advance(); for (const p of peers) p.runner.tick();
    if (peers[0]!.runner.confirmedTicks === peers[1]!.runner.confirmedTicks && peers[0]!.runner.confirmedTicks >= TICKS) break;
  }
  const episodes = peers.flatMap(p => p.episodes);
  const stalled = peers.reduce((n, p) => n + p.stalled, 0);
  return {
    peers, steps, lost: link.stats.lost, sent: link.stats.sent,
    episodes: episodes.length,
    longestMs: Math.round(Math.max(0, ...episodes) * STEP_MS),
    stalledShare: stalled / (2 * steps),
    stalledMs: Math.round(stalled * STEP_MS),
  };
}

describe('lockstep under packet loss on an ordered reliable channel (#829)', () => {
  for (const mode of [0, 8] as const) {
    it(`prediction window ${mode}: 0 % loss as the control, then 5 %`, () => {
      const control = run(0, mode), lossy = run(0.05, mode);
      console.info(`[#829] prediction ${mode}, ${TICKS} ticks, 50 ms one-way, RTO 250 ms: `
        + [['0 %', control], ['5 %', lossy]].map(([name, r]) => { const x = r as typeof control; return `${name}: ${x.lost}/${x.sent} lost, ${x.episodes} stalls, longest ${x.longestMs} ms, ${(x.stalledShare * 100).toFixed(1)} % of steps stalled`; }).join(' | '));

      for (const r of [control, lossy]) {
        // After the drain both peers confirmed the same ticks, so their states compare.
        expect(r.peers[0]!.runner.confirmedTicks).toBe(r.peers[1]!.runner.confirmedTicks);
        expect(r.peers[0]!.runner.confirmedTicks).toBeGreaterThanOrEqual(TICKS);
        expect(checksumMatch(r.peers[0]!.match)).toBe(checksumMatch(r.peers[1]!.match));
        expect(r.peers.map(p => p.lockstep.state)).not.toContain('desync');
      }
      expect(control.lost).toBe(0);
      expect(lossy.lost).toBeGreaterThan(0);
      // Loss costs stalls; the bounds are measured figures with headroom, a regression of the stall behaviour shows.
      expect(lossy.episodes).toBeGreaterThan(control.episodes);
      expect(lossy.stalledShare).toBeGreaterThan(control.stalledShare);
      expect(lossy.stalledShare).toBeLessThan(BOUNDS[mode].share);
      expect(lossy.longestMs).toBeLessThan(BOUNDS[mode].longestMs);
      expect(lossy.episodes).toBeLessThan(BOUNDS[mode].episodes);
    });
  }
});

/** Measured (seed 1): window 0 gives 412 stalls, longest 750 ms, 53.9 %; window 8 gives 148, 1233 ms, 29.1 %. About 25 % headroom. 3000 ticks (50 s, about 330 lost transmissions) halve the work of the former 6000; share and longest stall do not depend on run length, the stall count scales with it. */
const BOUNDS = { 0: { share: 0.68, longestMs: 950, episodes: 515 }, 8: { share: 0.37, longestMs: 1550, episodes: 185 } };
