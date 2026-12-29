import { expect, it } from 'vitest';
import { MOVES_STANDARD } from '../../../src/config/moves';
import { matchReplayRules, ruleInputs } from '../../../src/game/match-rules';
import { playtestLevel, selectPlaytest, selectTrial, trialMatch } from '../../../src/game/playtest';
import { clearMatchVariant } from '../../../src/game/match-variant';
import { createAppState } from '../../../src/game/state';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import { effectiveBotLevel } from '../../../src/game/weekly-event';
import { startSnapshot } from '../../../src/app/local-tickets';
import { ticketRequest } from '../../../src/app/ticket-issuer';
import { questParticipants } from '../../../src/app/quest-context';

const session = () => createAppState({ rng: seededRng(1), createFxState }).session;

it('a playtest is a bot match with the moves, the chosen level and the standard rules (#2982)', () => {
  const s = session();
  s.turbo = true; s.setsMode = 5; s.custom = { ...s.custom, on: true, target: 5 } as typeof s.custom;
  selectPlaytest(s, 2);
  expect(s.mode).toBe('bot');
  expect(effectiveBotLevel(s)).toBe(2);
  expect(ruleInputs(s)).toMatchObject({ mode: 'bot', turbo: false, setsMode: 1, moves: MOVES_STANDARD, custom: { on: false } });
  expect(matchReplayRules(s).moves).toEqual(MOVES_STANDARD);
});

it('leaving the playtest brings back a match without moves (#2982)', () => {
  const s = session();
  selectPlaytest(s, 1); clearMatchVariant(s);
  expect(playtestLevel(s)).toBeNull();
  expect(ruleInputs(s).moves).toBeUndefined();
  expect(matchReplayRules(s)).not.toHaveProperty('moves');
});

it('the server ticket of a playtest names the moves, and no quest takes part (#2982)', () => {
  const s = session();
  selectPlaytest(s, 1);
  const ask = { mode: 'bot', rules: ruleInputs(s), level: 1, initialFrame: 0, declared: {}, declared1: null, profiles: [null, null] };
  expect(ticketRequest(ask as unknown as Parameters<typeof ticketRequest>[0]).rules.moves).toEqual(MOVES_STANDARD);
  expect(questParticipants(s, () => { throw new Error('no profile is read'); })).toEqual([]);
});

const TYPED = { ...MOVES_STANDARD, spikePower: 1.4, diveTicks: 30 };
it('3065 a trial plays the typed numbers or the active ones, and asks for no ticket', () => {
  const s = session();
  selectTrial(s, { typed: TYPED, now: MOVES_STANDARD, plays: 'typed' });
  expect([playtestLevel(s), s.mode, trialMatch(s)?.plays]).toEqual([1, 'bot', 'typed']);
  expect(ruleInputs(s).moves).toEqual(TYPED); expect(matchReplayRules(s).moves).toEqual(TYPED);
  selectTrial(s, { typed: TYPED, now: MOVES_STANDARD, plays: 'now' });
  expect(ruleInputs(s).moves).toEqual(MOVES_STANDARD);
  expect(startSnapshot(s, () => 'p1', () => true)).toEqual({ ticketing: false, req: null, next: null, live: false });
  selectPlaytest(s, 1);
  expect(trialMatch(s)).toBeNull(); expect(ruleInputs(s).moves).toEqual(MOVES_STANDARD);
  expect(startSnapshot(s, () => 'p1', () => true).req).not.toBeNull();
});
it('3065 refuses numbers out of range before a match starts', () => {
  const s = session();
  expect(() => { selectTrial(s, { typed: { ...TYPED, diveTicks: 3 }, now: MOVES_STANDARD, plays: 'typed' }); }).toThrow(RangeError);
  expect(s.matchVariant).toBeNull();
});
