import { describe, expect, it } from 'vitest';
import { isRunCard, RUN_MAX_STEP, runLeft, type RunCard, type RunBonusId } from '../../../src/config/run-bonuses';
import { newRun, runAfterMatch, runBack, runChoices, runOffer, runPick, runPicksFollow, runRivalAt, runStyleAt, type RunState } from '../../../src/game/run';
import { runBackTo, runPlace, type RunPlaceTicket } from '../../../src/game/run-order';

const SEED = 41;
/** The run of `seed` after `wins` wins, with the bonus at `pick` of each offer. */
function played(seed: number, wins: number, pick = 0): RunState {
  let run = newRun(seed);
  for (let i = 0; i < wins; i++) { run = runAfterMatch(run, true); if (run.offer) run = runPick(run, run.offer[pick % run.offer.length]!); }
  return run;
}

describe('the picks of a run follow from its seed (#3118)', () => {
  it.each([1, 2, 5, 12, 40, 60])('takes the picks a run really has at match %i', step => {
    for (const pick of [0, 1, 2]) expect(runPicksFollow(SEED, step, played(SEED, step - 1, pick).picks)).toBe(true);
  });
  it('refuses a pick that was not offered, a missing one and one too many', () => {
    const { picks } = played(SEED, 3), offer = runOffer(SEED, 1, [], []), other = (['feet', 'jump', 'hit', 'net', 'ball'] as const).find(id => !offer.includes(id))!;
    expect(runPicksFollow(SEED, 2, [other])).toBe(false);
    expect(runPicksFollow(SEED, 4, picks.slice(0, 2))).toBe(false);
    expect(runPicksFollow(SEED, 3, picks)).toBe(false);
    expect(runPicksFollow(SEED, 1, [])).toBe(true);
  });
  it('names the style the rival of a match has', () => {
    for (let step = 1; step <= 15; step++) expect(runStyleAt(SEED, step)).toBe(runRivalAt(SEED, step, 'random').style);
  });
});

describe('the place of a match in its run (#3118)', () => {
  type Place = { step: number; picks: readonly string[]; seed?: number };
  const t = (at: Place, how: 'won' | 'lost' | 'gaveUp' | 'open' | 'unstarted' | 'expired'): RunPlaceTicket =>
    ({ ...at, state: how === 'open' ? 'playing' : how === 'unstarted' || how === 'expired' ? 'none' : how });
  const at = (step: number, picks: readonly string[] = ['feet', 'jump', 'second', 'hit', 'net'].slice(0, step - 1), seed: number | undefined = SEED): Place => ({ step, picks, ...(seed === undefined ? {} : { seed }) });
  const old = (step: number, picks?: readonly string[]): Place => { const { seed: _, ...p } = at(step, picks); return p; };

  it.each<[string, Place, RunPlaceTicket[], string]>([
    ['the first match', at(1), [], 'follows'],
    ['the first match of a run that ended', at(1), [t(at(1), 'lost')], 'refused'],
    ['the next match', at(2), [t(at(1), 'won')], 'follows'],
    ['a match without the one before', at(3), [t(at(1), 'won')], 'refused'],
    ['a match after a lost one', at(2), [t(at(1), 'lost')], 'refused'],
    ['a match after a given-up one', at(2), [t(at(1), 'gaveUp')], 'refused'],
    ['a match after one that is being played or sent', at(2), [t(at(1), 'open')], 'waits'],
    ['a match after one that never started', at(2), [t(at(1), 'unstarted')], 'refused'],
    ['a match after one of another run', at(2), [t(at(1, [], 7), 'won')], 'refused'],
    ['a match after one with other picks', at(3), [t(at(2, ['ball']), 'won')], 'refused'],
    ['a second result of the same match', at(2), [t(at(1), 'won'), t(at(2), 'won')], 'refused'],
    ['another pick after the same win', at(2, ['ball']), [t(at(1), 'won'), t(at(2), 'won')], 'refused'],
    ['a match that was left and is played again', at(2), [t(at(1), 'won'), t(at(2), 'open')], 'follows'],
    ['the repeat of the Second Chance', at(4), [t(at(3), 'won'), t(at(4), 'lost')], 'follows'],
    ['a second repeat', at(4), [t(at(3), 'won'), t(at(4), 'lost'), t(at(4), 'lost')], 'refused'],
    ['a repeat without the Second Chance', at(2), [t(at(1), 'won'), t(at(2), 'lost')], 'refused'],
    ['a repeat after giving up', at(4), [t(at(3), 'won'), t(at(4), 'gaveUp')], 'refused'],
    ['a repeat with the Second Chance used before', at(5), [t(at(3), 'won'), t(at(4), 'lost'), t(at(4), 'won'), t(at(5), 'lost')], 'refused'],
    ['the match after a won repeat', at(5), [t(at(3), 'won'), t(at(4), 'lost'), t(at(4), 'won')], 'follows'],
  ])('%s', (_name, c, others, want) => { expect(runPlace(c, others)).toBe(want); });

  it.each<[string, Place, RunPlaceTicket[], string]>([
    ['the first match, again and again', old(1), [t(old(1), 'lost'), t(old(1), 'won')], 'follows'],
    ['the next match', old(2), [t(old(1), 'won')], 'follows'],
    ['a match without the one before', old(3), [t(old(1), 'won')], 'refused'],
    ['a win that has its next match', old(2), [t(old(1), 'won'), t(old(2, ['ball']), 'lost')], 'refused'],
    ['two runs side by side', old(2), [t(old(1), 'won'), t(old(1), 'won'), t(old(2), 'lost')], 'follows'],
    ['the repeat of the Second Chance', old(4), [t(old(3), 'won'), t(old(4), 'lost')], 'follows'],
    ['a match after one that is being sent', old(2), [t(old(1), 'open')], 'waits'],
    ['too few picks while bonuses are left', old(4, ['feet', 'jump']), [t(old(3, ['feet', 'jump']), 'won')], 'refused'],
  ])('of a client that names no run: %s', (_name, c, others, want) => { expect(runPlace(c, others)).toBe(want); });

  // The tickets stand in the order in which their matches were settled.
  it.each<[string, Place, RunPlaceTicket[], string]>([
    ['the next match without the seed after a win with it', old(2), [t(at(1), 'won')], 'follows'],
    ['the next match with the seed when one without it was played', at(2), [t(at(1), 'won'), t(old(2), 'won')], 'refused'],
    ['the next match without the seed when one with it was played', old(2), [t(at(1), 'won'), t(at(2), 'won')], 'refused'],
    ['the match after one without the seed', at(3), [t(at(1), 'won'), t(old(2), 'won')], 'follows'],
    ['the repeat with the seed after a loss without it', at(4), [t(at(3), 'won'), t(old(4), 'lost')], 'follows'],
    ['the repeat without the seed after a loss with it', old(4), [t(at(3), 'won'), t(at(4), 'lost')], 'follows'],
    ['a second repeat with the seed', at(4), [t(at(3), 'won'), t(at(4), 'lost'), t(old(4), 'lost')], 'refused'],
    ['a second repeat without the seed', old(4), [t(at(3), 'won'), t(old(4), 'lost'), t(at(4), 'lost')], 'refused'],
    ['a repeat later in the run', at(5), [t(at(3), 'won'), t(old(4), 'lost'), t(at(4), 'won'), t(old(5), 'lost')], 'refused'],
    ['a new run after one whose first match has no ticket', old(2), [t(old(2), 'won'), t(old(1), 'won')], 'follows'],
    ['a new run with the seed after such a one', at(2), [t(old(2), 'lost'), t(at(1), 'won')], 'follows'],
    ['the run with the seed beside one without it', at(2), [t(at(1), 'won'), t(old(1), 'won'), t(old(2), 'won')], 'follows'],
    ['the run without the seed beside one with it', old(2), [t(old(1), 'won'), t(at(1), 'won'), t(at(2), 'won')], 'follows'],
    ['a third match after the wins of two runs', old(2), [t(old(1), 'won'), t(at(1), 'won'), t(at(2), 'won'), t(old(2), 'won')], 'refused'],
  ])('with and without the seed: %s', (_name, c, others, want) => { expect(runPlace(c, others)).toBe(want); });
  it('reads each ticket a fixed number of times, also for a long history and a high number', () => {
    const n = 2000, most = 40 * n, far = at(999, played(SEED, 60).picks);
    let reads = 0;
    const all = Array.from({ length: n }, (_, i) => new Proxy(t(i % 3 ? at(1 + i % 2, undefined, 1000 + i) : old(1 + i % 2), 'won'),
      { get: (o, k) => { if (++reads > most) throw new Error('too many reads'); return Reflect.get(o, k) as unknown; } }));
    expect(runPlace(far, all)).toBe('refused');
    expect(runBackTo(far, all)).toBe(1);   // each win of a first match has its next match
  });
  it('goes on with a run from before the seed was sent, once', () => {
    const before = [t(old(1), 'won'), t(old(2), 'won')];
    expect(runPlace(at(3), before)).toBe('follows');
    expect(runPlace(at(4), [...before, t(at(3), 'won')])).toBe('follows');
    expect(runPlace(at(3, undefined, 7), [...before, t(at(3), 'won')])).toBe('refused');
  });
  it('plays on without a new bonus when none is left, and at the highest number', () => {
    const full = played(SEED, 60).picks;
    expect(runPlace(at(50, full), [t(at(49, full), 'won')])).toBe('follows');
    const last = at(RUN_MAX_STEP, full);
    expect(runPlace(last, [t(at(RUN_MAX_STEP - 1, full), 'won'), t(last, 'won')])).toBe('follows');
  });
  it('names the last match the run can go on from', () => {
    expect(runBackTo(at(4), [t(at(1), 'won')])).toBe(2);
    expect(runBackTo(at(4), [])).toBe(1);
    expect(runBackTo(at(2), [t(at(1), 'lost')])).toBeNull();
  });
  it('names a match that can be played now, not one that waits', () => {
    expect(runBackTo(at(5), [t(at(1), 'won'), t(at(2), 'open')])).toBe(2);
    expect(runBackTo(at(5), [t(at(1), 'open')])).toBe(1);
    // Only the match before is under way and nothing else is open: the run is not over.
    expect(runBackTo(at(5), [t(at(1), 'won'), t(at(2), 'lost'), t(old(2), 'open')])).toBe(3);
  });
});

describe('the cards of a run in its order (#3093)', () => {
  type Ticket = RunPlaceTicket & { seed: number };
  /** The settled tickets of a run that takes a card whenever `card` says so, and the run after them. */
  function tickets(wins: number, card: (n: number) => boolean, seed = SEED): { all: Ticket[]; run: RunState } {
    const all: Ticket[] = [];
    let run = newRun(seed), cards = 0;
    for (let i = 0; i < wins; i++) {
      all.push({ ...request(run), state: 'won' });
      run = runAfterMatch(run, true);
      const choices = runChoices(run), paid = choices.find(isRunCard);
      run = runPick(run, paid && card(cards++) ? paid : choices[0]!);
    }
    return { all, run };
  }
  const request = (run: RunState) => ({ step: run.wins + 1, picks: run.picks, seed: run.seed, ...(run.card && { card: run.card }) });
  const lost = (at: ReturnType<typeof request>): Ticket => ({ ...at, state: 'lost' });
  const ways: [string, (n: number) => boolean][] = [['always', () => true], ['never first', n => n > 0], ['every second time', n => n % 2 === 0], ['only when no bonus is left', n => n > 1]];

  it.each(ways)('takes every match of a run that takes a card %s, by its seed and by its order', (_name, card) => {
    for (const seed of [SEED, 7, 99]) {
      const wrong: string[] = [];
      for (let wins = 24; wins <= 38; wins++) {
        const { all, run } = tickets(wins, card, seed), at = request(run);
        if (!runPicksFollow(seed, at.step, at.picks, at.card)) wrong.push(`picks at ${at.step}`);
        if (runPlace(at, all) !== 'follows') wrong.push(`place at ${at.step}`);
        if (runPlace(at, [...all, { ...at, state: 'won' }]) !== 'refused') wrong.push(`twice at ${at.step}`);
      }
      expect(wrong, `seed ${seed}`).toEqual([]);
    }
  });
  it('pays a card once: the match of the Second Chance follows without it, never with it', () => {
    const { all, run } = tickets(33, () => true), at = request(run), { card, ...repeat } = at;
    expect([run.picks.includes('second'), card]).toEqual([true, expect.stringMatching(/gold|xp/)]);
    const after = [...all, lost(at)];
    expect([runPlace(at, after), runPlace({ ...at, card: 'gold' }, after), runPlace(repeat, after)]).toEqual(['refused', 'refused', 'follows']);
    expect(runPlace(repeat, [...after, lost(repeat as typeof at)])).toBe('refused');
    // The won repeat opens the next match, with a card again.
    expect(runPlace({ ...at, step: at.step + 1 }, [...after, { ...repeat, state: 'won' }])).toBe('follows');
  });
  it('refuses a card after a win that gave a bonus, and one that the seed did not offer', () => {
    const { all, run } = tickets(33, () => false), picks = run.picks as RunBonusId[];
    expect(runLeft(picks)).toEqual([]);
    const full = all.findIndex(x => x.picks.length === picks.length), at = all[full]!;
    expect(runPlace({ ...at, card: 'gold' }, all.slice(0, full))).toBe('refused');
    const single = all.find(x => runLeft(x.picks as RunBonusId[]).length === 2)!, fits = (['gold', 'xp'] as RunCard[]).filter(card => runPicksFollow(SEED, single.step + 1, single.picks as RunBonusId[], card));
    expect(fits).toHaveLength(1);
    expect(runPicksFollow(SEED, 6, picks.slice(0, 4), 'gold')).toBe(false);   // three bonuses were left
  });
  it('waits for a card match that is under way', () => {
    const { all, run } = tickets(33, () => true), at = request(run);
    expect(runPlace({ ...at, step: at.step + 1 }, [...all, { ...at, state: 'playing' }])).toBe('waits');
  });
  it.each(ways)('goes back to the match the server knows, with the bonuses the run had there, when it takes a card %s', (_name, card) => {
    const { all, run } = tickets(36, card);
    for (const known of [22, 28, 30, 33]) {
      const from = runBackTo(request(run), all.slice(0, known))!, back = runBack(run, from);
      expect([from, back.card]).toEqual([known + 1, null]);
      expect(back.picks).toEqual(tickets(known, card).run.picks);
      expect(runPlace(request(back), all.slice(0, known))).toBe('follows');
    }
  });
});
