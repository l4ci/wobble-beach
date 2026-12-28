import { expect, it } from 'vitest';
import { isMatchTicketRequest, type MatchTicketRequest } from '@wobble/shared/protocol';
import { MOVES_STANDARD } from '../../../src/config/moves';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { configFromRules } from '../../../src/sim/replay';
import { storedRules } from '../src/match-submit';
import '../src/match-verifier';

const ask = (mode: 'bot' | '2p' | 'online', moves?: unknown) => ({
  version: '1.0.0', declared: { loadout: { skin: 'plain', parts: [], color: 'Orange', ball: 'standard' }, questPeriod: { daily: '1970-01-01', weekly: '1969-12-29' } }, mode, level: 1,
  rules: { mode, custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, ...(moves === undefined ? {} : { moves }) },
}) as unknown as MatchTicketRequest;

it('stores the moves version of a bot playtest, so the server plays the same match (#2982)', () => {
  const rules = storedRules(ask('bot', 1));
  expect(rules?.moves).toBe(1);
  expect(configFromRules(rules!).moves).toBeDefined();
  expect(storedRules(ask('bot'))).not.toHaveProperty('moves');
});

it('stores the moves of an online playtest too (#2982)', () => {
  const rules = storedRules(ask('online', 1));
  expect(rules).toMatchObject({ mode: 'online', moves: 1 });
  expect(configFromRules(rules!).moves).toBeDefined();
});

it.each(['bot', 'online'] as const)('stores the standard numbers of a %s playtest, and refuses numbers nobody set (#3063)', mode => {
  expect(isMatchTicketRequest(ask(mode, MOVES_STANDARD))).toBe(true);
  const rules = storedRules(ask(mode, MOVES_STANDARD));
  expect(rules?.moves).toEqual(MOVES_STANDARD);
  expect(configFromRules(rules!).moves?.n).toMatchObject({ crouchHeight: 0.3 });
  for (const over of [{ spikePower: 1.7 }, { crouchHeight: 0.46 }, { diveLength: 9999 }]) expect(storedRules(ask(mode, { ...MOVES_STANDARD, ...over })), JSON.stringify(over)).toBeNull();
  for (const bad of [{ v: 2 }, { ...MOVES_STANDARD, v: 3 }, { ...MOVES_STANDARD, more: 1 }, { ...MOVES_STANDARD, diveTicks: '20' }]) expect(isMatchTicketRequest(ask(mode, bad)), JSON.stringify(bad)).toBe(false);
});

it('refuses a moves version it does not know, and moves in a mode without a playtest (#2982)', () => {
  expect(storedRules(ask('bot', 2))).toBeNull();
  expect(storedRules(ask('2p', 1))).toBeNull();
  expect(storedRules(ask('online', 2))).toBeNull();
  expect(isMatchTicketRequest(ask('bot', 1))).toBe(true);
  expect(isMatchTicketRequest(ask('bot', 'x'))).toBe(false);
  expect(isMatchTicketRequest(ask('bot', 0))).toBe(false);
});
