import { afterEach, describe, expect, it } from 'vitest';
import { CANONICAL_VERSION, runPlace, runStyleAt } from '@wobble/shared/match';
import { ROUTES, type MatchTicketRequest } from '@wobble/shared/protocol';
import { RUN_BONUS_IDS, type RunBonusId } from '../../../src/config/run-bonuses';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { runOffer } from '../../../src/game/run-offer';
import type { AppDeps } from '../src/app';
import { storedRules } from '../src/match-submit';
import { runTicketsOf, type RunRow } from '../src/run-order';
import { DECLARED, TICKETS, authDeps, fixtureOf, login, resultUrl, startUrl, submissionOf } from './match-http';
import { testApp } from './test-app';
import { accountHarness } from './account-saves-contract';
import { memoryWorld } from '../src/memory-world';
import { runOrderContract } from './run-order-contract';

runOrderContract('memory', async () => { const { store, auth } = memoryWorld(); return accountHarness(store, auth); });

describe('3118 the ticket routes', () => {
  const closers: (() => Promise<void>)[] = [];
  afterEach(async () => { for (const close of closers.splice(0)) await close(); });
  async function setup() {
    let now = 10_000_000;
    const { store, auth: authStore } = memoryWorld(() => now), auth = authDeps(authStore, () => now);
    const app = await testApp({ store, ...auth.deps, matches: { enabled: true, sweepMs: 0 } } as AppDeps);
    closers.push(() => app.close());
    const a = await login(app, store, auth.token, 'run');
    const send = (url: string, payload: unknown) => app.inject({ method: 'POST', url, headers: { ...a.headers, 'content-type': 'application/json' }, payload: JSON.stringify(payload) });
    const read = await app.inject({ method: 'GET', url: ROUTES.accountSavesRead.path, headers: a.headers });
    const body = { id: 'p1', name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory: [] };
    expect((await send(ROUTES.accountSavesSelect.path, { local: [{ key: 'profile:p1', body, updatedAt: now }], accountRevision: 0, deviceRevision: (read.json() as { device: { revision: number } }).device.revision, choice: 'local' })).statusCode).toBe(200);
    const ask = (step: number, picks: readonly string[], over: object = {}) => send(TICKETS, { version: CANONICAL_VERSION, declared: DECLARED, mode: 'bot', level: 0, profileId: 'p1', runSeed: 41, personality: ['classic', runStyleAt(41, step)],
      rules: { mode: 'bot', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, run: { v: 1, step, picks } }, ...over });
    return { send, ask, advance: (ms: number) => { now += ms; } };
  }
  const offer = runOffer(41, 1, [], []), other = RUN_BONUS_IDS.find(id => id !== 'second' && !offer.includes(id))!;

  it('answers 409 with the match the run goes on from', async () => {
    const { ask } = await setup(), res = await ask(2, [offer[0]!]);
    expect([res.statusCode, res.json()]).toEqual([409, { error: 'run-order', reason: '1' }]);
  });
  it('gives no ticket for a bonus or a rival the run does not have', async () => {
    const { ask } = await setup(), style = (['classic', 'trickster', 'sprinter'] as const).find(s => s !== runStyleAt(41, 1))!;
    expect((await ask(2, [other])).json()).toEqual({ error: 'invalid-ticket' });
    expect((await ask(1, [], { personality: ['classic', style] })).json()).toEqual({ error: 'invalid-ticket' });
    const first = await ask(1, []);
    expect([first.statusCode, (first.json() as { rules: { run: object } }).rules.run]).toEqual([201, { v: 1, step: 1, picks: [] }]);
  });
  it('asks for the log again while the match before is undecided', async () => {
    const { ask, send, advance } = await setup();
    const ids = [((await ask(1, [])).json() as { id: string }).id];
    await send(startUrl(ids[0]!), {});
    ids.push(((await ask(2, [offer[0]!])).json() as { id: string }).id);
    await send(startUrl(ids[1]!), {});
    advance(600_000);
    const res = await send(resultUrl(ids[1]!), submissionOf(fixtureOf('bot-hard-win')));
    expect([res.statusCode, res.json(), res.headers['retry-after']]).toEqual([503, { error: 'verifier-busy' }, '5']);
  });
  it.each([['a seed that is no whole number', { runSeed: 1.5 }], ['a seed out of range', { runSeed: 2 ** 32 }], ['a seed without a run', { rules: { mode: 'bot', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 } }]])('refuses %s', async (_name, over) => {
    expect((await (await setup()).ask(1, [], over)).statusCode).toBe(400);
  });
});

it('3118 reads tickets settled at the same time by number and then by id, whatever order they come in', () => {
  const row = (id: string, step: number, closedAt = 500) => ({ id, rules: { run: { v: 1, step, picks: ['feet', 'jump'].slice(0, step - 1), seed: 41 } }, status: 'settled', startedAt: 1, expiresAt: 9999, closedAt, result: { winner: 0 } }) as unknown as RunRow;
  const rows = [row('c', 1), row('a', 2), row('b', 2), row('d', 1, 400)], want = [[1, 'd'], [1, 'c'], [2, 'a'], [2, 'b']].map(([step]) => step);
  for (const input of [rows, [...rows].reverse()]) {
    const read = runTicketsOf(input, 600);
    expect(read.map(t => t.step)).toEqual(want);
    expect(runPlace({ step: 2, picks: ['feet'], seed: 41 }, runTicketsOf(input.filter(r => r.id === 'c' || r.id === 'a'), 600))).toBe('refused');
  }
});

it('3118 keeps the seed beside the version of a later match', () => {
  const picks: RunBonusId[] = [];
  let last: RunBonusId[] = [];
  for (let n = 1; n <= 18; n++) { last = runOffer(41, n, picks, last); if (last.length) picks.push(last[0]!); }
  const run = { v: 2 as const, step: 19, picks }, req = { version: CANONICAL_VERSION, declared: DECLARED, mode: 'bot', level: 2, profileId: 'p1', runSeed: 41, personality: ['classic', runStyleAt(41, 19)],
    rules: { mode: 'bot', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, run } } as unknown as MatchTicketRequest;
  expect(storedRules(req)?.run).toEqual({ ...run, seed: 41 });
  // Every client that names its run also knows version 2; one that names none may still send version 1 (#3094).
  const first = { ...req, rules: { ...req.rules, run: { ...run, v: 1 as const } } }, { runSeed: _, ...unnamed } = first;
  expect(storedRules(first)).toBeNull();
  expect(storedRules(unnamed)?.run).toEqual({ ...run, v: 1 });
});
