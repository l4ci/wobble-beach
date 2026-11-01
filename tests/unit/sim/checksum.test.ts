import { describe, expect, it } from 'vitest';
import { rallyLog } from '../../engines/golden-logs';
import { checksumMatch } from '../../../src/sim/checksum';
import { newMatchState } from '../../../src/sim/match';
import { replayMatch } from '../../../src/sim/replay';
import type { MatchState } from '../../../src/sim/types';

const fresh = (): MatchState => newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['A', 'B']);
const words = new DataView(new ArrayBuffer(8));
function nextUp(x: number): number {
  words.setFloat64(0, x);
  words.setBigUint64(0, words.getBigUint64(0) + 1n);
  return words.getFloat64(0);
}

describe('checksumMatch', () => {
  it('is equal for two identically filled states', () => {
    expect(checksumMatch(fresh())).toBe(checksumMatch(fresh()));
  });
  it('changes when ball.x moves by 1 ulp', () => {
    const m = fresh();
    const before = checksumMatch(m);
    const x = m.ball.x;
    m.ball.x = nextUp(x);
    expect(m.ball.x).not.toBe(x);
    expect(checksumMatch(m)).not.toBe(before);
  });
  it('tells +0 from -0, and every NaN hashes alike', () => {
    const m = fresh();
    m.ball.vx = 0; const plus = checksumMatch(m);
    m.ball.vx = -0; expect(checksumMatch(m)).not.toBe(plus);
    m.ball.vx = NaN; const nan = checksumMatch(m);
    m.ball.vx = -NaN; expect(checksumMatch(m)).toBe(nan);
  });
  it('ignores cosmetics, trail, stats and names', () => {
    const m = fresh();
    const before = checksumMatch(m);
    m.blobs[0].cos.wob = 1; m.blobs[1].wobV = 2; m.blobs[0].name = 'Z'; m.trail.push({ x: 1, y: 2 }); m.stats.rally = 9; m.playSeconds = 9;
    expect(checksumMatch(m)).toBe(before);
  });
});

describe('replayMatch', () => {
  it('leaves the log unchanged and stops at upTo', () => {
    const log = rallyLog();
    const pressed = log.frames.filter(([a]) => a.jumpPressed).length;
    expect(replayMatch(log, 100).frame).toBe(100);
    expect(log.frames.filter(([a]) => a.jumpPressed).length).toBe(pressed);
    expect(pressed).toBeGreaterThan(0);
  });
  it('is repeatable', () => {
    const log = rallyLog();
    expect(checksumMatch(replayMatch(log))).toBe(checksumMatch(replayMatch(log)));
  });
});
