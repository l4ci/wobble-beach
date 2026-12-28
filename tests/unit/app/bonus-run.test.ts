import { describe, expect, it, vi } from 'vitest';
import { createBonusRun } from '../../../src/app/bonus-run';
import { createFxState } from '../../../src/fx/state';
import { runMatch } from '../../../src/game/run-match';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import type { Profile } from '../../../src/config/types';

function setup() {
  const session = createAppState({ rng: seededRng(1), createFxState }).session, startMatch = vi.fn();
  let seed = 40, closed = false;
  session.profile = { id: 'p1' } as Profile;
  const run = createBonusRun({ session, seed: () => ++seed, closed: () => closed, startMatch });
  return { session, run, startMatch, close: (v: boolean) => { closed = v; } };
}
type Setup = ReturnType<typeof setup>;
const win = (f: Setup) => f.run.left({ end: 'won', score: [5, 3] });
const cards = (f: Setup) => { const v = f.run.view(); if (v.kind !== 'cards') throw new Error(`expected cards, got ${v.kind}`); return v; };

describe('#2976 the run on the screen', () => {
  it('starts with the rivals it showed, offers three bonuses after a win and plays on with the taken one', () => {
    const f = setup(), before = f.run.view();
    if (before.kind !== 'start') throw new Error('expected the start');
    expect(before.rivals).toHaveLength(10);
    f.run.start();
    expect(f.startMatch).toHaveBeenCalledTimes(1);
    expect(runMatch(f.session)!.rules).toEqual({ v: 1, step: 1, picks: [] });
    expect(win(f)).toBe(false);
    const v = cards(f);
    expect([v.beaten, v.next, v.score]).toEqual([before.rivals[0]!.name, before.rivals[1]!.name, '5 : 3']);
    f.run.take(v.offer[1]!);
    expect(runMatch(f.session)!.rules).toEqual({ v: 1, step: 2, picks: [v.offer[1]] });
    expect(f.run.match()).toEqual({ step: 2, picks: [v.offer[1]] });
    expect(f.startMatch).toHaveBeenCalledTimes(2);
  });
  it('ends at the first lost match and the next run has other rivals', () => {
    const f = setup();
    f.run.start(); win(f); f.run.take(cards(f).offer[0]!);
    expect(f.run.left({ end: 'lost', score: [2, 5] })).toBe(false);
    const v = f.run.view();
    expect(v).toMatchObject({ kind: 'result', wins: 1, gaveUp: false, score: '2 : 5' });
    if (v.kind !== 'result') return;
    expect(v.beaten).toHaveLength(1);
    f.run.start();
    expect(runMatch(f.session)!.rules).toEqual({ v: 1, step: 1, picks: [] });
  });
  it('gives a lost match back once with the Second Chance, but not after giving up', () => {
    const play = (end: 'lost' | 'gaveUp') => {
      const f = setup();
      f.run.start();
      for (let i = 0; i < 60 && !f.run.match().picks.includes('second'); i++) { win(f); const { offer } = cards(f); f.run.take(offer.find(id => id === 'second') ?? offer[0]!); }
      const { step } = f.run.match();
      f.run.left({ end, score: [3, 5] });
      return { f, step };
    };
    const lost = play('lost');
    expect(lost.f.run.view()).toMatchObject({ kind: 'due', again: '3 : 5' });
    lost.f.run.play();
    expect(runMatch(lost.f.session)!.rules.step).toBe(lost.step);
    lost.f.run.left({ end: 'lost', score: [3, 5] });
    expect(lost.f.run.view().kind).toBe('result');
    expect(play('gaveUp').f.run.view()).toMatchObject({ kind: 'result', gaveUp: true });
  });
  it('a match left before it counted is due again', () => {
    const f = setup();
    f.run.start(); f.run.left({ end: 'left', score: [0, 0] });
    expect(f.run.view()).toMatchObject({ kind: 'due', again: null });
  });
  it('goes straight on when no bonus is left', () => {
    const f = setup();
    f.run.start();
    let direct = false;
    for (let i = 0; i < 40 && !direct; i++) { direct = win(f); if (!direct) f.run.take(cards(f).offer[0]!); }
    expect(direct).toBe(true);
    expect(runMatch(f.session)!.rules.step).toBe(f.run.match().step);
  });
  it('belongs to its profile, and does not start over an open match', () => {
    const f = setup();
    f.close(true); f.run.start();
    expect(f.run.view().kind).toBe('start');
    expect(f.startMatch).not.toHaveBeenCalled();
    f.close(false); f.run.start();
    f.session.profile = { id: 'p2' } as Profile;
    expect(f.run.view().kind).toBe('start');
  });
});
