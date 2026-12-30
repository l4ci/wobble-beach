import { describe, expect, it, vi } from 'vitest';
import { createBonusRun } from '../../../src/app/bonus-run';
import type { RunChoice } from '../../../src/config/run-bonuses';
import { createFxState } from '../../../src/fx/state';
import { runMatch, type RunOutcome } from '../../../src/game/run-match';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import type { Profile } from '../../../src/config/types';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import type { OpenMatch } from '../../../src/storage/open-match';

function setup(map = new Map<string, string>()) {
  const session = createAppState({ rng: seededRng(1), createFxState }).session, startMatch = vi.fn(), continueOpen = vi.fn();
  const f = { closed: false, open: null as OpenMatch | null, best: 0 };
  session.profile = { id: 'p1', color: 'Blau' } as Profile;
  const kv = { get: (k: string) => map.get(k) ?? null, set: (k: string, v: string) => { map.set(k, v); }, remove: (k: string) => { map.delete(k); } } as unknown as KeyValueStore;
  let seed = 40;
  const closeOpen = vi.fn(() => { f.open = null; });
  const run = createBonusRun({ session, kv, profileIds: () => ['p1', 'p2'], seed: () => ++seed, closed: () => f.closed, startMatch, openRun: () => f.open, continueOpen, closeOpen, best: () => f.best, noteBest: n => { f.best = Math.max(f.best, n); } });
  return { f, map, session, run, startMatch, continueOpen, closeOpen, close: (v: boolean) => { f.closed = v; } };
}
const end = (f: Setup, outcome: RunOutcome) => { f.run.ended(outcome); };
const stored = (at: { seed: number; step: number; picks: readonly string[]; card?: string }) => ({ variant: { kind: 'run', seed: at.seed, step: at.step }, replay: { rules: { run: { v: 1, step: at.step, picks: at.picks, ...(at.card && { card: at.card }) } } } }) as unknown as OpenMatch;
type Setup = ReturnType<typeof setup>;
/** Takes the bonus and presses the button of the next rival. */
const take = (f: Setup, id: RunChoice) => { f.run.take(id); f.run.play(); };
const win = (f: Setup) => end(f, { end: 'won', score: [5, 3] });
const cards = (f: Setup) => { const v = f.run.view(); if (v.kind !== 'cards') throw new Error(`expected cards, got ${v.kind}`); return v; };

it('#3094 plays matches after 18 by the second rule version, and continues an open one of the first', () => {
  const f = setup();
  f.run.start();
  for (let n = 1; n <= 18; n++) { expect(runMatch(f.session)!.rules).toMatchObject({ v: 1, step: n }); win(f); take(f, cards(f).offer[0]!); }
  const { seed, rules } = runMatch(f.session)!;
  expect(rules).toMatchObject({ v: 2, step: 19 });
  f.f.open = stored({ seed, step: 19, picks: rules.picks });
  f.run.play();
  expect(f.continueOpen).toHaveBeenCalledOnce();
});

describe('#2976 the run on the screen', () => {
  it('starts with the rivals it showed, offers three bonuses after a win and waits with the next rival before it plays on (#3092)', () => {
    const f = setup(), before = f.run.view();
    if (before.kind !== 'start') throw new Error('expected the start');
    expect(before.rivals).toHaveLength(10);
    f.run.start();
    expect(f.startMatch).toHaveBeenCalledTimes(1);
    expect(runMatch(f.session)!.rules).toEqual({ v: 1, step: 1, picks: [], arena: runMatch(f.session)!.rival.arena });
    win(f);
    const v = cards(f);
    expect([v.beaten, v.next, v.score]).toEqual([before.rivals[0]!.name, before.rivals[1]!.name, '5\u00a0:\u00a03']);
    f.run.take(v.offer[1]!);
    expect(f.run.view()).toMatchObject({ kind: 'due', again: null, open: false, next: { name: v.next }, picks: [v.offer[1]] });
    expect(f.startMatch).toHaveBeenCalledTimes(1);
    f.run.play();
    expect(runMatch(f.session)!.rules).toEqual({ v: 1, step: 2, picks: [v.offer[1]], arena: runMatch(f.session)!.rival.arena });
    expect(f.run.match()).toEqual({ step: 2, picks: [v.offer[1]] });
    expect(f.startMatch).toHaveBeenCalledTimes(2);
  });
  it('shows the sum of what its matches paid, also after a reload, and leaves out a match that did not count', () => {
    const f = setup(), pay = (g: Setup, end: RunOutcome['end'], gold: number, xp: number) => { g.run.ended({ end, score: [5, 3] }); g.run.paid({ gold, xp }); };
    f.run.start(); pay(f, 'won', 3, 11);
    f.run.paid(null);   // no pay without a ticket
    const g = setup(f.map);
    take(g, cards(g).offer.find(id => id !== 'second')!);
    f.run.ended({ end: 'won', score: [5, 0] }); f.run.paid({ gold: 100, xp: 100 });   // the older tab
    pay(g, 'lost', 2, 7);
    expect(g.run.view()).toMatchObject({ kind: 'result', end: 'lost', gold: 5, xp: 18 });
    g.run.start(); pay(g, 'lost', 1, 3);
    expect(g.run.view()).toMatchObject({ gold: 1, xp: 3 });
  });
  it('counts the gold of a new level in the sum: the match shows it nowhere else', () => {
    const f = setup();
    f.run.start(); f.run.ended({ end: 'lost', score: [3, 5] }); f.run.paid({ gold: 2, xp: 9, levelGold: 40 });
    expect(f.run.view()).toMatchObject({ kind: 'result', gold: 42, xp: 9 });
  });
  it('ends between two matches when the player says so: the wins stay, no rival stopped it', () => {
    const f = setup();
    f.run.start(); win(f);
    expect(f.run.running()).toMatchObject({ wins: 1 });
    f.run.stop();
    expect(f.run.view()).toMatchObject({ kind: 'result', end: 'stopped', wins: 1 });
    expect(f.run.running()).toBeNull();
    expect(setup(f.map).run.view().kind).toBe('start');
  });
  it('does not end while its match is open: that match is given up first', () => {
    const f = setup();
    f.run.start(); f.f.open = stored({ seed: 41, step: 1, picks: [] });
    f.run.stop();
    expect(f.run.running()).not.toBeNull();
  });
  it('ends at the first lost match and the next run has other rivals', () => {
    const f = setup();
    f.run.start(); win(f); take(f, cards(f).offer[0]!);
    end(f, { end: 'lost', score: [2, 5] });
    const v = f.run.view();
    expect(v).toMatchObject({ kind: 'result', wins: 1, end: 'lost', score: '2\u00a0:\u00a05' });
    if (v.kind !== 'result') return;
    expect(v.beaten).toHaveLength(1);
    f.run.start();
    expect(runMatch(f.session)!.rules).toEqual({ v: 1, step: 1, picks: [], arena: runMatch(f.session)!.rival.arena });
  });
  it('gives a lost match back once with the Second Chance, but not after giving up', () => {
    const play = (how: 'lost' | 'gaveUp') => {
      const f = setup();
      f.run.start();
      for (let i = 0; i < 60 && !f.run.match().picks.includes('second'); i++) { win(f); const { offer } = cards(f); take(f, offer.find(id => id === 'second') ?? offer[0]!); }
      const { step } = f.run.match();
      end(f, { end: how, score: [3, 5] });
      return { f, step };
    };
    const lost = play('lost');
    expect(lost.f.run.view()).toMatchObject({ kind: 'due', again: '3\u00a0:\u00a05', open: false });
    lost.f.run.play();
    expect(runMatch(lost.f.session)!.rules.step).toBe(lost.step);
    end(lost.f, { end: 'lost', score: [3, 5] });
    expect(lost.f.run.view().kind).toBe('result');
    expect(play('gaveUp').f.run.view()).toMatchObject({ kind: 'result', end: 'gaveUp' });
  });
  it('a match left before it counted is due again', () => {
    const f = setup();
    f.run.start(); end(f, { end: 'left', score: [0, 0] });
    expect(f.run.view()).toMatchObject({ kind: 'due', again: null });
  });
  describe('#3093 the cards when the bonuses run out', () => {
    /** A run at the first choice without a bonus. */
    const dry = (map?: Map<string, string>) => {
      const f = setup(map);
      f.run.start();
      for (let i = 0; i < 40; i++) { win(f); const { offer } = cards(f); if (offer.join() === 'gold,xp') return f; take(f, offer[0]!); }
      throw new Error('the bonuses did not run out');
    };
    const card = (f: Setup) => runMatch(f.session)!.rules.card;
    it('waits with the next rival after a card and hands it to that match alone', () => {
      const f = dry(), { picks } = cards(f);
      f.run.take('gold');
      expect(f.run.view()).toMatchObject({ kind: 'due', card: 'gold', picks });
      f.run.play();
      expect(runMatch(f.session)!.rules).toMatchObject({ card: 'gold', picks });
      win(f);
      expect(cards(f).offer).toEqual(['gold', 'xp']);   // the same cards again
      take(f, 'xp');
      expect(card(f)).toBe('xp');
    });
    it.each(['won', 'lost', 'gaveUp'] as const)('adds what the card paid to its own sum: %s', how => {
      const f = dry(), sum = () => { const v = f.run.view(); return v.kind === 'result' ? [v.gold, v.xp, v.cards] : null; };
      take(f, 'gold'); f.run.ended({ end: how, score: [2, 5] }); f.run.paid({ gold: 8, xp: 9, card: { gold: 5, xp: 0 } });
      f.run.paid(null);
      if (how === 'won') f.run.stop();
      if (f.run.view().kind === 'due') { f.run.play(); expect(card(f)).toBeUndefined(); end(f, { end: 'lost', score: [2, 5] }); f.run.paid({ gold: 2, xp: 1 }); expect(sum()).toEqual([10, 10, { gold: 5, xp: 0 }]); }
      else expect(sum()).toEqual([8, 9, { gold: 5, xp: 0 }]);
    });
    it('the Second Chance match carries no card, because the lost match paid it', () => {
      const f = dry();
      expect(cards(f).picks).toContain('second');
      take(f, 'xp'); end(f, { end: 'lost', score: [2, 5] });
      expect(f.run.view()).toMatchObject({ kind: 'due', again: '2\u00a0:\u00a05', card: null });
      f.run.play();
      expect(card(f)).toBeUndefined();
    });
    it('survives a reload, and an older tab neither pays it again nor takes it back', () => {
      const a = dry();
      take(a, 'gold');
      const { seed, rules } = runMatch(a.session)!, b = setup(a.map);
      expect(b.run.view()).toMatchObject({ kind: 'due', card: 'gold' });
      b.f.open = stored({ seed, ...rules });
      expect(b.run.rivalOf(b.f.open)).not.toBeNull();
      expect(b.run.rivalOf(stored({ seed, ...rules, card: undefined }))).toBeNull();
      b.session.matchVariant = a.session.matchVariant;
      end(b, { end: 'won', score: [5, 3] }); b.run.paid({ gold: 9, xp: 9, card: { gold: 5, xp: 0 } });
      a.run.ended({ end: 'won', score: [5, 3] }); a.run.paid({ gold: 9, xp: 9, card: { gold: 5, xp: 0 } });
      b.f.open = null; b.run.stop();
      expect(b.run.view()).toMatchObject({ kind: 'result', gold: 9, cards: { gold: 5, xp: 0 } });
    });
    it('a run of 0.39.0 that went on without a choice gets its cards after the next win', () => {
      const a = dry(), doc = JSON.parse([...a.map.values()][0]!) as { runs: Record<string, unknown>[] };
      Object.assign(doc.runs[0]!, { offer: null, card: undefined, cards: undefined }); a.map.set([...a.map.keys()][0]!, JSON.stringify(doc));
      const b = setup(a.map);
      expect(b.run.view()).toMatchObject({ kind: 'due', card: null });
      b.run.play(); win(b);
      expect(cards(b).offer).toEqual(['gold', 'xp']);
    });
  });
  it('goes back to the match the server has confirmed, with the bonuses it had there (#3118)', () => {
    const f = setup();
    f.run.start(); win(f);
    const first = cards(f).offer[0]!;
    take(f, first); win(f); const second = cards(f); take(f, second.offer[1]!); win(f);
    f.run.backTo(2);
    expect(f.run.view()).toMatchObject({ kind: 'due', again: null, picks: [first] });
    expect(f.run.match()).toEqual({ step: 2, picks: [first] });
    f.run.play(); win(f);
    expect(cards(f).offer).toEqual(second.offer);
    f.run.backTo(9);
    expect(cards(f).offer).toEqual(second.offer);
  });
  it('is over when the server has its end (#3118)', () => {
    const f = setup();
    f.run.start(); win(f); f.run.backTo(null);
    expect(f.run.view()).toMatchObject({ kind: 'result', wins: 1 });
    expect(f.run.running()).toBeNull();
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

describe('the stored run after a reload (#2976)', () => {
  const lost: RunOutcome = { end: 'lost', score: [2, 5] };

  it('shows the same three cards', () => {
    const a = setup();
    a.run.start(); a.run.ended({ end: 'won', score: [5, 3] });   // the page closes before the match is left
    const before = cards(a);
    expect(setup(a.map).run.view()).toEqual(before);
  });
  it('shows the same next rival with the taken bonus (#3092)', () => {
    const a = setup();
    a.run.start(); win(a); a.run.take(cards(a).offer[2]!);
    const before = a.run.view();
    expect(before).toMatchObject({ kind: 'due', open: false });
    expect(setup(a.map).run.view()).toEqual(before);
  });
  it('knows the result of a match at its last point: no win is lost, no lost match comes back', () => {
    const a = setup();
    a.run.start(); a.run.ended({ end: 'won', score: [5, 3] }); take(a, cards(a).offer[0]!);
    a.run.ended(lost); a.run.ended(lost);
    expect(a.run.view().kind).toBe('result');
    expect(setup(a.map).run.view().kind).toBe('start');
    expect(a.f.best).toBe(1);
  });
  it('goes on with the stored match of the run', () => {
    const a = setup();
    a.run.start();
    const { seed, rules } = runMatch(a.session)!, b = setup(a.map);
    b.f.open = stored({ seed, step: rules.step, picks: rules.picks }); b.close(true);
    expect(b.run.view()).toMatchObject({ kind: 'due', open: true });
    expect(b.run.rivalOf(b.f.open)).toEqual(runMatch(a.session)!.rival);
    b.run.play();
    expect(b.continueOpen).toHaveBeenCalledOnce();
    expect(b.startMatch).not.toHaveBeenCalled();
  });
  it.each([['another run', { seed: 1 }], ['another match', { step: 2 }], ['other bonuses', { picks: ['feet'] }]])('drops a stored match of %s and starts the one that is due', (_name, other) => {
    const a = setup();
    a.run.start();
    const { seed, rules } = runMatch(a.session)!, b = setup(a.map);
    b.f.open = stored({ seed, step: rules.step, picks: rules.picks, ...other });
    expect(b.run.rivalOf(b.f.open)).toBeNull();
    expect(b.run.view()).toMatchObject({ kind: 'due', open: false });
    b.run.play();
    expect(b.closeOpen).toHaveBeenCalledOnce();
    expect(b.startMatch).toHaveBeenCalledOnce();
  });
  it.each(['won', 'lost', 'gaveUp'] as const)('a match of an older state of the run changes nothing when it ends: %s (H)', how => {
    const a = setup();
    a.run.start();   // match 1 stays open in this tab
    const b = setup(a.map);
    b.run.play(); end(b, { end: 'won', score: [5, 3] }); b.run.take(cards(b).offer[0]!);   // the other tab is at match 2
    const before = b.run.view();
    a.run.ended({ end: how, score: how === 'won' ? [5, 0] : [0, 5] });
    expect(b.run.view()).toEqual(before);
    expect(a.f.best).toBe(0);
    expect(a.startMatch).toHaveBeenCalledOnce();
  });
  it('the lost match in an older tab does not end the repeat that the Second Chance gave (O)', () => {
    const a = setup();
    a.run.start();
    for (let i = 0; i < 60 && !a.run.match().picks.includes('second'); i++) { win(a); const { offer } = cards(a); take(a, offer.find(id => id === 'second') ?? offer[0]!); }
    const b = setup(a.map), at = runMatch(a.session)!;
    b.f.open = stored({ seed: at.seed, step: at.rules.step, picks: at.rules.picks });
    expect(b.run.rivalOf(b.f.open)).not.toBeNull();
    b.session.matchVariant = a.session.matchVariant;   // the newer tab continued the same match
    b.run.ended(lost);
    expect(b.run.view()).toMatchObject({ kind: 'due' });
    a.run.ended(lost);
    expect(b.run.view()).toMatchObject({ kind: 'due' });
    expect(b.run.rivalOf(b.f.open)).toBeNull();   // the stored first try is not the repeat
  });
  it('names a new best only above the one from before the run', () => {
    const play = (best: number) => { const f = setup(); f.f.best = best; f.run.start(); end(f, { end: 'won', score: [5, 3] }); take(f, cards(f).offer[0]!); end(f, lost); return f.run.view(); };
    expect(play(0)).toMatchObject({ kind: 'result', best: 1, newBest: true });
    expect(play(1)).toMatchObject({ best: 1, newBest: false });
    expect(play(4)).toMatchObject({ best: 4, newBest: false });
  });
  it('takes the colour of the profile, as the start of the match does, not the pick of the last local match', () => {
    for (const color of ['Rot', 'Blau', 'Grün', 'Gelb', 'Orange'] as const) {
      const f = setup();
      f.session.profile = { id: 'p1', color } as Profile; f.session.playerColor = 'Lila';
      const v = f.run.view();
      if (v.kind !== 'start') throw new Error('expected the start');
      expect(v.rivals.map(r => r.color)).not.toContain(color);
    }
  });
});
