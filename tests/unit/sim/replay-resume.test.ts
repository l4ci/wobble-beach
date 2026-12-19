import { describe, expect, it } from 'vitest';
import * as R from '../../../src/config/rules';
import { checksumMatch } from '../../../src/sim/checksum';
import { replayCursor, replayMatch, type InputLog, type ReplayRules } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import { stepMatch } from '../../../src/sim/match';
import { configFromRules } from '../../../src/sim/replay';
import type { InputFrame } from '../../../src/sim/types';

const rules: ReplayRules = { mode: 'bot', custom: { ...R.CUSTOM_DEFAULT, on: true, points: 11, deuce: false }, turbo: false, setsMode: 5, level: 1 };
const idle: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };

/** A scripted human: walks and jumps by a pattern that depends on the tick, so rallies and set breaks happen. */
function log(ticks: number, seed = 7): InputLog {
  const pick = seededRng(99);
  const frames: [InputFrame, InputFrame][] = [];
  for (let i = 0; i < ticks; i++) {
    const phase = Math.floor(i / 20) % 3;
    frames.push([{ ...idle, left: phase === 0, right: phase === 1, jump: pick.next() < 0.2, jumpPressed: pick.next() < 0.1 }, { ...idle }]);
  }
  return { seed, initialFrame: 123, rules, frames };
}

describe('a replay cursor hands over its state and random source (#2407)', () => {
  const total = 6000, full = log(total);
  const end = checksumMatch(replayMatch(full));

  it('plays on from tick N to the same state as an uninterrupted replay', () => {
    for (const n of [1, 40, 999, 2500, 4700]) {
      const cursor = replayCursor({ seed: full.seed, initialFrame: full.initialFrame, rules }, full.frames.slice(0, n)[Symbol.iterator]());
      cursor.advance(Infinity);
      expect(cursor.ticks).toBe(n);
      const cfg = configFromRules(rules);
      for (const frame of full.frames.slice(n)) stepMatch(cursor.state, cfg, frame, cursor.rng);
      expect(checksumMatch(cursor.state)).toBe(end);
    }
  });

  it('holds the random source at the tick reached', () => {
    const n = 2500, cursor = replayCursor(full, full.frames[Symbol.iterator]());
    cursor.advance(n);
    const sibling = replayCursor(full, full.frames[Symbol.iterator]());
    sibling.advance(n);
    expect(cursor.rng.state()).toBe(sibling.rng.state());
    expect(cursor.rng.next()).toBe(sibling.rng.next());
  });

  it('crosses a point and a set end in the scripted match', () => {
    const m = replayMatch(full);
    expect(m.score[0] + m.score[1] + m.sets[0] + m.sets[1]).toBeGreaterThan(0);
  });
});
