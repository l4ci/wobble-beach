import { expect, it } from 'vitest';
import { createLockstep } from '../../../src/net/lockstep';
import { createRunner } from '../../../src/net/runner';
import type { SimEvent } from '../../../src/sim/events';
import { newMatchState, restartMatch, stepMatch } from '../../../src/sim/match';
import { configFromRules } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import type { Side } from '../../../src/sim/types';
import { rallyLog } from '../../engines/golden-logs';
import { delayedLog, IDLE } from '../../engines/rally';
import { fakeLink } from './fake-channel';

// #2877: jumps and landings now sound. Prediction runs them early and corrects them later; the player must hear each one once.
it('online play with prediction and corrections raises each jump, landing and point once, as a local run does', () => {
  const TICKS = 1000, DELAY = 1, log = rallyLog(), cfg = configFromRules(log.rules);
  const fresh = () => {
    const match = newMatchState([['a', 'b'], ['c', 'd']], ['P1', 'P2']), rng = seededRng(log.seed);
    restartMatch(match, cfg, rng);
    return { match, rng };
  };
  const heard = (events: readonly SimEvent[], tick: number): string[] =>
    events.filter(e => e.kind === 'jump' || e.kind === 'land' || e.kind === 'point').map(e => `${tick} ${e.kind} ${e.kind === 'point' ? e.reason : e.idx}`);
  const link = fakeLink({ seed: 5, minLatency: 2, maxLatency: 5, jitter: 0.2 });
  const peers = ([0, 1] as Side[]).map(side => {
    const sounds: string[] = [];
    const runner = createRunner({
      ...fresh(), cfg, channel: link.ends[side]!, lockstep: createLockstep({ side, delay: DELAY, checksumEvery: 30 }), maxPredictionTicks: 8,
      sampleLocal: t => log.frames[t]?.[side] ?? IDLE, onEvents: (events, tick) => sounds.push(...heard(events, tick)), onDesync: () => { throw new Error('desync'); },
    });
    return { runner, sounds };
  });
  for (let round = 0; round < TICKS * 3 && peers.some(p => p.runner.confirmedTicks < TICKS); round++) { link.advance(); for (const p of peers) p.runner.tick(); }

  const local = fresh(), expected = delayedLog(log, DELAY, TICKS).frames.flatMap((frames, tick) => heard(stepMatch(local.match, cfg, frames, local.rng), tick));
  expect(expected.filter(s => s.includes('jump')).length).toBeGreaterThan(3);
  for (const p of peers) {
    expect(p.runner.netStats().corrections).toBeGreaterThan(0);
    expect(p.sounds.filter(s => Number(s.split(' ')[0]) < TICKS)).toEqual(expected);
  }
});
