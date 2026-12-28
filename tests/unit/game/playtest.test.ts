import { expect, it } from 'vitest';
import { MOVES_STANDARD } from '../../../src/config/moves';
import { matchReplayRules, ruleInputs } from '../../../src/game/match-rules';
import { playtestLevel, selectPlaytest } from '../../../src/game/playtest';
import { clearMatchVariant } from '../../../src/game/match-variant';
import { createAppState } from '../../../src/game/state';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import { effectiveBotLevel } from '../../../src/game/weekly-event';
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
