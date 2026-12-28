import { expect, it } from 'vitest';
import { isMatchTicketRequest, type MatchTicketRequest } from '@wobble/shared/protocol';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { configFromRules } from '../../../src/sim/replay';
import { storedRules } from '../src/match-submit';
import '../src/match-verifier';

const ask = (mode: 'bot' | '2p' | 'online', moves?: unknown) => ({
  version: '1.0.0', declared: { color: 'Rot', skin: 'bumps', ball: 'classic' }, mode, level: 1,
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

it('refuses a moves version it does not know, and moves in a mode without a playtest (#2982)', () => {
  expect(storedRules(ask('bot', 2))).toBeNull();
  expect(storedRules(ask('2p', 1))).toBeNull();
  expect(storedRules(ask('online', 2))).toBeNull();
  expect(isMatchTicketRequest(ask('bot', 'x'))).toBe(false);
  expect(isMatchTicketRequest(ask('bot', 0))).toBe(false);
});
