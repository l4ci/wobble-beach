import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { treeOf } from '../../../src/app/online-tournament';
import type { CupMatch, CupPlayer, CupView } from '../../../src/ui/contracts/online-tournament';
import { cupMaxSets, cupMinutes, cupNote, cupRules, cupTable, cupTurn } from '../../../src/ui/screens/cup-model';

const rules = (patch: Partial<CupView['settings']['rules']> = {}) => ({ custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 as const, ...patch });
const look = (name: string) => ({ name, country: 'DE', color: 'Orange', ball: 'classic', skin: { id: 'bumps', parts: [] } });
const WAIT = { st: 'wait', ready: [false, false], left: 0, until: 0, score: [0, 0], sets: [0, 0], winner: null, how: null, again: false } as unknown as CupMatch;
const done = (winner: number, score: [number, number], how = 'played') => ({ ...WAIT, st: 'done', winner, score, how }) as CupMatch;
/** Four players: two semi-finals (0 plays 3, 1 plays 2), third place, final. */
function view(matches: Partial<CupMatch>[], me: number, playing = false): CupView {
  const players: CupPlayer[] = ['A', 'B', 'C', 'D'].map((name, i) => ({ id: i + 1, look: look(name), guest: false, on: true, host: i === 0, me: i === me }));
  const all = Array.from({ length: 4 }, (_, i) => ({ ...WAIT, ...matches[i] }) as CupMatch);
  return { phase: 'running', page: 'room', linked: true, reason: null, token: 't', settings: { places: 4, rules: rules() }, owner: players[0]!, players, tour: treeOf(players, [0, 1, 2, 3], all as never), matches: all, playing, told: false, prize: null, watchable: false };
}
const semis = view([], 0).tour!.order.slice(0, 2).map(m => [m.a, m.b] as [number, number]);

describe('settings of a tournament room', () => {
  it('plays best of three below 16 places only, and cuts what a bigger room cannot play', () => {
    expect([4, 8, 16].map(cupMaxSets)).toEqual([3, 3, 1]);
    const cut = cupRules(16, rules({ setsMode: 3, custom: { ...CUSTOM_DEFAULT, sets: 5 } }));
    expect([cut.setsMode, cut.custom.sets]).toEqual([1, 1]);
    expect(cupRules(8, rules({ setsMode: 5 })).setsMode).toBe(3);
  });
  it('guesses the length in steps of five minutes, and none for custom rules', () => {
    expect([cupMinutes(4, rules()), cupMinutes(8, rules()), cupMinutes(16, rules())]).toEqual([15, 20, 30]);
    expect(cupMinutes(8, rules({ turbo: true }))).toBe(15);
    expect(cupMinutes(8, rules({ setsMode: 3 }))).toBe(50);
    expect(cupMinutes(8, rules({ custom: { ...CUSTOM_DEFAULT, on: true } }))).toBeNull();
  });
});

describe('what the tournament asks of a player', () => {
  const [me, other] = semis[0]!;
  it('to be ready, to play, or to watch a match that goes on without this page', () => {
    expect(cupTurn(view([{ st: 'ready' }], me), '3rd')).toMatchObject({ kind: 'ready', index: 0, side: 0, opponent: other });
    expect(cupTurn(view([{ st: 'ready' }], other), '3rd')).toMatchObject({ kind: 'ready', side: 1, opponent: me });
    expect(cupTurn(view([{ st: 'live' }], me, true), '3rd').kind).toBe('live');
    expect(cupTurn(view([{ st: 'live' }], me), '3rd').kind).toBe('stranded');
  });
  it('to wait for the match that decides the opponent', () => {
    expect(cupTurn(view([done(me, [15, 3]), { st: 'live' }], me), '3rd')).toMatchObject({ kind: 'wait', after: { n: 2, index: 1 } });
  });
  it('the loser of a semi-final plays for third place, and is out after it', () => {
    const [a, b] = semis[1]!;
    expect(cupTurn(view([done(me, [15, 3]), done(a, [15, 9]), { st: 'ready' }], other), '3rd')).toMatchObject({ kind: 'ready', round: '3rd', opponent: b });
    expect(cupTurn(view([done(me, [15, 3]), done(a, [15, 9]), done(b, [15, 9])], other), '3rd').kind).toBe('out');
  });
});

it('the table lists the podium first and counts only matches that were played', () => {
  const [[a, b], [c, d]] = semis as [[number, number], [number, number]];
  const v = view([done(a, [15, 9]), done(c, [0, 0], 'gone'), done(d, [15, 2]), done(c, [12, 15])], a);
  expect(cupTable(v.tour!, v.matches).map(r => r.player).slice(0, 2)).toEqual([c, a]);
  expect(cupTable(v.tour!, v.matches).find(r => r.player === c)).toMatchObject({ games: 1, wins: 1 });
  expect(cupTable(v.tour!, v.matches).find(r => r.player === b)).toMatchObject({ games: 2, wins: 0 });
});

it('the form always explains a public room and says nothing about friends before it knows', () => {
  const known = { profile: true, friendsSee: true }, unknown = { profile: null, friendsSee: null };
  expect(cupNote(unknown, true)).toBe('cup.publicNote');
  expect(cupNote({ profile: true, friendsSee: null }, true)).toBe('cup.publicNote');
  expect(cupNote(known, true)).toBe('cup.publicNote');
  expect(cupNote(unknown, false)).toBeNull();
  expect(cupNote({ profile: true, friendsSee: null }, false)).toBeNull();
  expect(cupNote(known, false)).toBe('cup.privateNote');
  expect(cupNote({ profile: true, friendsSee: false }, false)).toBe('cup.linkNote');
  expect(cupNote({ profile: false, friendsSee: null }, false)).toBe('cup.needsProfile');
});
