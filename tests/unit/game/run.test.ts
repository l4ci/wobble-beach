import { FREE_COLORS } from '../../../src/data/colors';
import { describe, expect, it } from 'vitest';
import { RUN_BONUSES, runLevelOf, runPicksAllowed, type RunBonusId } from '../../../src/config/run-bonuses';
import { newRun, runAfterMatch, runOffer, runPick, runRivalAt, runStep, type RunState } from '../../../src/game/run';
import { seededRng } from '../../../src/sim/rng';

const group = (id: RunBonusId) => RUN_BONUSES[id].group;
/** Wins `wins` matches of run `seed`, taking a random card each time; `see` gets each state with an offer. */
function play(seed: number, wins: number, see: (run: RunState) => void = () => {}): RunState {
  const rng = seededRng(seed + 1);
  let run = newRun(seed);
  for (let i = 0; i < wins; i++) {
    run = runAfterMatch(run, true);
    if (run.offer) { see(run); run = runPick(run, run.offer[Math.floor(rng.next() * run.offer.length)]!); }
  }
  return run;
}

describe('#2976 the offer after a win', () => {
  it('is the same for the same run and win, and another one for another run', () => {
    expect(runOffer(7, 4, ['feet'], ['net'])).toEqual(runOffer(7, 4, ['feet'], ['net']));
    expect(new Set(Array.from({ length: 30 }, (_, seed) => runOffer(seed, 1, [], []).join())).size).toBeGreaterThan(15);
  });
  it('keeps its rules in 1,000 random runs of 32 wins, until nothing is left', () => {
    const broken: string[] = [];   // one check at the end: an `expect` per rule and offer took most of the time
    for (let seed = 0; seed < 1000; seed++) {
      let before: readonly RunBonusId[] = [];
      const end = play(seed, 32, ({ offer, picks, wins }) => {
        const o = offer!, left = (Object.keys(RUN_BONUSES) as RunBonusId[]).filter(id => runPicksAllowed([...picks, id]) && (id !== 'second' || wins >= 3));
        const rule = (name: string, holds: boolean): void => { if (!holds) broken.push(`${name}: seed ${seed} win ${wins}: ${o.join()}`); };
        rule('three, or all that is left', o.length === Math.min(3, left.length));
        rule('no bonus twice', new Set(o).size === o.length);
        rule('only allowed ones', o.every(id => left.includes(id)));
        const mine = left.filter(id => group(id) === 'you').length;
        rule('one for the player', !mine || o.some(id => group(id) === 'you'));
        rule('at most one of each other group', mine < 3 || (['rival', 'both'] as const).every(g => o.filter(id => group(id) === g).length <= 1));
        rule('one that was not offered last time', !left.some(id => !before.includes(id)) || o.some(id => !before.includes(id)));
        before = o;
      });
      if (!runPicksAllowed(end.picks)) broken.push(`picks of seed ${seed}`);
    }
    expect(broken).toEqual([]);
  });
});

describe('#2976 the course of a run', () => {
  it('a win offers three, a pick starts the next match, a loss ends the run', () => {
    let run = runAfterMatch(newRun(3), true);
    expect([run.wins, run.offer!.length, runStep(run)]).toEqual([1, 3, 2]);
    expect(runPick(run, (['net', 'feet', 'jump', 'body'] as const).find(id => !run.offer!.includes(id))!)).toBe(run);
    const id = run.offer![1]!;
    run = runPick(run, id);
    expect([run.picks, run.offer]).toEqual([[id], null]);
    run = runAfterMatch(run, false);
    expect([run.over, run.wins]).toEqual([true, 1]);
    expect(runAfterMatch(run, true)).toBe(run);
  });
  it('a match end counts once while the cards are open', () => {
    const run = runAfterMatch(newRun(3), true);
    expect(runAfterMatch(run, true)).toBe(run);
    expect(runAfterMatch(run, false)).toBe(run);
  });
  it('Second Chance plays the lost match again once', () => {
    const run: RunState = { ...newRun(3), wins: 4, picks: ['second', 'feet'] };
    const again = runAfterMatch(run, false);
    expect([again.over, again.usedSecondChance, runStep(again)]).toEqual([false, true, 5]);
    expect(runAfterMatch(again, false).over).toBe(true);
  });
  it('goes on without cards when no bonus is left', () => {
    const run = play(1, 60);
    expect([run.wins, run.offer]).toEqual([60, null]);
    expect(runLevelOf(run.picks, 'feet')).toBe(3);
  });
});

describe('#2976 the rivals of a run', () => {
  it('no person comes twice in the first ten, never the same one twice in a row, and the level fits the step', () => {
    for (let seed = 0; seed < 200; seed++) {
      const all = Array.from({ length: 30 }, (_, i) => runRivalAt(seed, i + 1, 'random')), ids = all.map(r => r.person.id);
      expect(new Set(ids.slice(0, 10)).size).toBe(10);
      expect(ids.some((id, i) => id === ids[i + 1])).toBe(false);
      expect(all.every(r => r.person.level === r.level)).toBe(true);
      expect(all.some((r, i) => r.arena === all[i + 1]?.arena || r.daytime === all[i + 1]?.daytime)).toBe(false);
    }
  });
  it('is the same after a reload, and from rival 10 on plays Classic', () => {
    expect(runRivalAt(9, 6, 'random')).toEqual(runRivalAt(9, 6, 'random'));
    expect(Array.from({ length: 50 }, (_, seed) => runRivalAt(seed, 10 + seed % 9, 'random').style).every(s => s === 'classic')).toBe(true);
  });
});

describe('the colour of a rival (#2976)', () => {
  it('is a free colour, follows the seed and the step, and is never the one of the player', () => {
    for (let seed = 1; seed <= 40; seed++) for (let step = 1; step <= 12; step++) {
      const any = runRivalAt(seed, step, 'random').color;
      expect(FREE_COLORS).toContain(any);
      expect(runRivalAt(seed, step, 'random').color).toBe(any);
      for (const mine of FREE_COLORS) {
        const { color } = runRivalAt(seed, step, mine);
        expect(color).not.toBe(mine);
        if (any !== mine) expect(color).toBe(any);
      }
    }
  });
});
