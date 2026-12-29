import { describe, expect, it } from 'vitest';
import { isMatchTicketRequest, type MatchTicketRequest } from '@wobble/shared/protocol';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { runConfig, type RunRules } from '../../../src/config/run-bonuses';
import { configFromRules } from '../../../src/sim/replay';
import { FULL_SETS } from '../../../tests/unit/sim/support/strength-run';
import { storedRules } from '../src/match-submit';
import { DECLARED } from './match-http';
import '../src/match-verifier';

const RUN = { v: 1, step: 5, picks: ['feet', 'start'] };
const ask = (run: unknown = RUN, over: object = {}, rules: object = {}) => ({
  version: '1.0.0', declared: DECLARED, mode: 'bot', level: 1, profileId: 'p1',
  rules: { mode: 'bot', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, run, ...rules }, ...over,
}) as unknown as MatchTicketRequest;

it('stores the run of a bot match, so the server plays the same match (#2976)', () => {
  expect(isMatchTicketRequest(ask())).toBe(true);
  const rules = storedRules(ask());
  expect(rules).toMatchObject({ mode: 'bot', level: 1, run: RUN });
  expect(configFromRules(rules!).run?.start[0]).toBe(1);
  expect(storedRules(ask(undefined, {}, { run: undefined }))).not.toHaveProperty('run');
});

it.each<[string, MatchTicketRequest]>([
  ['a bot level that is not the one of the match', ask(RUN, { level: 2 })],
  ['no profile', ask(RUN, { profileId: undefined })],
  ['the career', ask(RUN, { career: 'sunny' })],
  ['an event', ask(RUN, { event: { kind: 'weekly', catalogVersion: 1, weekId: '2026-W50', eventId: 'moon' } })],
  ['Turbo', ask(RUN, {}, { turbo: true })],
  ['three sets', ask(RUN, {}, { setsMode: 3 })],
  ['Custom rules', ask(RUN, {}, { custom: { ...CUSTOM_DEFAULT, on: true, points: 21 } })],
  ['the moves of a playtest', ask(RUN, {}, { moves: 1 })],
  ['an unknown bonus', ask({ ...RUN, picks: ['wings'] })],
  ['a bonus above its highest level', ask({ v: 1, step: 5, picks: ['second', 'second'] })],
  ['the rule version of later matches (#3094)', ask({ ...RUN, v: 2 })],
  ['more bonuses than matches won', ask({ v: 1, step: 5, picks: ['feet', 'feet', 'jump', 'hit', 'net'] })],
])('gives no ticket for a run with %s (#2976)', (_name, req) => { expect(storedRules(req)).toBeNull(); });

it.each<[string, unknown]>([
  ['another version', { ...RUN, v: 3 }], ['step 0', { ...RUN, step: 0 }], ['step 1000', { ...RUN, step: 1000 }], ['half a step', { ...RUN, step: 1.5 }],
  ['no list', { v: 1, step: 5 }], ['an unknown field', { ...RUN, gold: 1000 }], ['as many bonuses as matches', { v: 1, step: 2, picks: ['feet', 'jump'] }], ['a number as bonus', { ...RUN, picks: [1] }], ['null', null],
])('refuses the shape of a run with %s (#2976)', (_name, run) => { expect(isMatchTicketRequest(ask(run))).toBe(false); });

it('refuses a run outside a bot match by its shape (#2976)', () => {
  const online = { ...ask(), mode: 'online', rules: { ...ask().rules, mode: 'online' } };
  expect(isMatchTicketRequest(online)).toBe(false);
});

it('stores the arena a run names, only a known one, and none for a client that sends none (#3099)', () => {
  expect(storedRules(ask({ ...RUN, arena: 'moon' }))?.run).toEqual({ ...RUN, arena: 'moon' });
  expect(isMatchTicketRequest(ask({ ...RUN, arena: 'atlantis' }))).toBe(true);
  expect(storedRules(ask({ ...RUN, arena: 'atlantis' }))).toBeNull();
  expect(storedRules(ask())?.run).toEqual(RUN);
});

it('takes the name of an arena up to 16 characters (#3099)', () => {
  expect(isMatchTicketRequest(ask({ ...RUN, arena: 'a'.repeat(16) }))).toBe(true);
  for (const arena of ['a'.repeat(17), '', 1, null]) expect(isMatchTicketRequest(ask({ ...RUN, arena }))).toBe(false);
});

it('plays a match after 18 by the version of the client that asks, so both sides have the same rival (#3094)', () => {
  const rival = (v: number, step: number) => {
    const run = { v, step, picks: ['feet', 'dizzy'] }, req = ask(run, { level: 2 });
    expect([isMatchTicketRequest(req), storedRules(req)?.run]).toEqual([true, run]);
    const server = configFromRules(storedRules(req)!).run!;
    expect(server).toEqual(runConfig(run as RunRules));
    return server;
  };
  expect(rival(1, 40)).toEqual(rival(1, 18));
  expect(rival(2, 40)).not.toEqual(rival(1, 40));
});

describe('#3093 the card of a run match', () => {
  const late = (picks: readonly string[], step: number, card?: unknown) => ask({ v: 2, step, picks, ...(card === undefined ? {} : { card }) }, { level: 2 });
  const all = FULL_SETS.body;

  it('stores one card when fewer than three bonuses are left, and none for a client that sends none', () => {
    for (const card of ['gold', 'xp']) {
      expect(isMatchTicketRequest(late(all, 32, card))).toBe(true);
      expect(storedRules(late(all, 32, card))?.run).toEqual({ v: 2, step: 32, picks: all, card });
      expect(storedRules(late(all.slice(0, -2), 32, card))?.run?.card).toBe(card);
    }
    expect(storedRules(late(all, 32))?.run).not.toHaveProperty('card');
  });
  it('gives no ticket for a card while three bonuses are left, or when each win gave a bonus', () => {
    expect(storedRules(late(all.slice(0, -3), 32, 'gold'))).toBeNull();
    expect(storedRules(late(all, all.length + 1, 'gold'))).toBeNull();
    expect(storedRules(late(all, all.length + 2, 'gold'))).not.toBeNull();
  });
  it.each([['an unknown card', 'silver'], ['two cards', ['gold', 'xp']], ['an amount', 1000], ['null', null]])('refuses the shape of %s', (_name, card) => {
    expect(isMatchTicketRequest(late(all, 32, card))).toBe(false);
  });
});
