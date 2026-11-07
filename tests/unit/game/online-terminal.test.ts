import { describe, expect, it } from 'vitest';
import { createOnlineTerminal, decideAfk, type AfkEvidence } from '../../../src/game/online-terminal';

const ev = (sets: [number, number], score: [number, number], setScores: [number, number][] = []): AfkEvidence => ({ sets, score, setScores });
const win = (o: ReturnType<typeof decideAfk>) => (o.kind === 'scored' ? [o.winner, o.basis] : [o.reason]);

describe('AFK outcome hierarchy', () => {
  it('untouched 0-0 is unscored for one or both expired sides', () => {
    expect(win(decideAfk('m:1', ev([0, 0], [0, 0]), [30_000, null]))).toEqual(['untouched']);
    expect(win(decideAfk('m:1', ev([0, 0], [0, 0]), [30_000, 30_000]))).toEqual(['untouched']);
  });
  it('a new set at 0-0 after played sets is not untouched', () => {
    expect(win(decideAfk('m:1', ev([1, 0], [0, 0], [[21, 5]]), [null, 30_000]))).toEqual([0, 'sets']);
    expect(win(decideAfk('m:1', ev([1, 1], [0, 0], [[21, 5], [4, 21]]), [30_000, null]))).toEqual([1, 'tiebreak']);
  });
  it('won sets decide before current points', () => {
    expect(win(decideAfk('m:1', ev([1, 0], [3, 8]), [30_000, 30_000]))).toEqual([0, 'sets']);
    expect(win(decideAfk('m:1', ev([0, 1], [8, 3]), [null, 30_000]))).toEqual([1, 'sets']);   // the inactive leader wins
  });
  it('tied sets: current points decide', () => {
    expect(win(decideAfk('m:1', ev([1, 1], [3, 8], [[21, 5], [4, 21]]), [30_000, null]))).toEqual([1, 'points']);
  });
  it('4-4: the only expired side loses', () => {
    expect(win(decideAfk('m:1', ev([0, 0], [4, 4]), [30_000, null]))).toEqual([1, 'tiebreak']);
    expect(win(decideAfk('m:1', ev([0, 0], [4, 4]), [null, 30_000]))).toEqual([0, 'tiebreak']);
  });
  it('4-4 with both expired: equal deadlines are unscored, the earlier deadline loses otherwise', () => {
    expect(win(decideAfk('m:1', ev([0, 0], [4, 4]), [30_000, 30_000]))).toEqual(['simultaneous']);
    expect(win(decideAfk('m:1', ev([0, 0], [4, 4]), [30_040, 30_000]))).toEqual([0, 'tiebreak']);
  });
  it('keeps an immutable copy of the real score as evidence', () => {
    const e = ev([0, 1], [8, 3], [[21, 4]]);
    const o = decideAfk('m:1', e, [30_000, null]);
    e.score[0] = 99; e.setScores[0]![0] = 99;
    expect(o.evidence).toEqual(ev([0, 1], [8, 3], [[21, 4]]));
    expect(Object.isFrozen(o)).toBe(true);
    expect(() => { (o.evidence.score as number[])[0] = 1; }).toThrow();
  });
});

describe('online terminal gate', () => {
  const scored = () => decideAfk('m:1', ev([0, 0], [8, 3]), [null, 30_000]);

  it('commits one AFK outcome and hands a scored one out exactly once', () => {
    const t = createOnlineTerminal();
    expect(t.beginAfk(1)).toBe(true);
    expect(t.commitAfk(1, scored())).toBe(true);
    expect(t.commitAfk(1, scored())).toBe(false);
    expect(t.takeScored()?.winner).toBe(0);
    expect(t.takeScored()).toBeNull();
  });
  it('an unscored outcome is never handed out', () => {
    const t = createOnlineTerminal();
    t.beginAfk(1);
    expect(t.commitAfk(1, decideAfk('m:1', ev([0, 0], [0, 0]), [30_000, null]))).toBe(true);
    expect(t.outcome?.kind).toBe('unscored');
    expect(t.takeScored()).toBeNull();
  });
  it('a normal result closes the gate: AFK can neither start nor commit afterwards', () => {
    const t = createOnlineTerminal();
    expect(t.settle('over')).toBe(true);
    expect(t.beginAfk(1)).toBe(false);
    expect(t.commitAfk(1, scored())).toBe(false);
  });
  it('a pause result or a natural win beats an uncommitted AFK proposal', () => {
    for (const kind of ['pause', 'over'] as const) {
      const t = createOnlineTerminal();
      t.beginAfk(1);
      expect(t.settle(kind)).toBe(true);
      expect(t.pending).toBeNull();
      expect(t.commitAfk(1, scored())).toBe(false);
    }
  });
  it('after an AFK commit no later normal or pause result is accepted', () => {
    const t = createOnlineTerminal();
    t.beginAfk(1); t.commitAfk(1, scored());
    expect(t.settle('pause')).toBe(false);
    expect(t.settle('over')).toBe(false);
  });
  it('cancel drops a pending epoch; an old epoch cannot come back, a newer one can', () => {
    const t = createOnlineTerminal();
    t.beginAfk(2); t.cancelAfk();
    expect(t.commitAfk(2, scored())).toBe(false);
    expect(t.beginAfk(2)).toBe(false);
    expect(t.beginAfk(1)).toBe(false);
    expect(t.beginAfk(3)).toBe(true);
    expect(t.beginAfk(3)).toBe(true);   // a replayed prepare of the same epoch is the same proposal
  });
  it('rejects a commit for another epoch', () => {
    const t = createOnlineTerminal();
    t.beginAfk(4);
    expect(t.commitAfk(5, scored())).toBe(false);
    expect(t.outcome).toBeNull();
  });
});
