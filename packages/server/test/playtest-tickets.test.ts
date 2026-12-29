import { afterEach, expect, it } from 'vitest';
import { CANONICAL_VERSION, isMovesRules, MOVES_STANDARD, type MovesRules as AnyMoves } from '@wobble/shared/match';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { startResimulation } from '../../../src/profile/canonical-match';
import { seededRng } from '../../../src/sim/rng';
import type { AppDeps } from '../src/app';
import { memoryWorld } from '../src/memory-world';
import { memoryPlaytestSetStore } from '../src/playtest-sets';
import { memoryPlaytestStore } from '../src/playtest-store';
import { authDeps, DECLARED, logOf, login, resultUrl, startUrl, TICKETS, type Account } from './match-http';
import { testApp } from './test-app';

type MovesRules = Exclude<AnyMoves, 1>;
const SAVED: MovesRules = { ...MOVES_STANDARD, spikePower: 1.2, diveTicks: 30, crouchRun: .9 }, UNSAVED: MovesRules = { ...SAVED, diveTicks: 31 }, SEED = 7;
const closers: (() => Promise<unknown>)[] = [];
afterEach(async () => { for (const c of closers.splice(0)) await c(); });
const rulesOf = (moves: MovesRules, mode = 'bot') => ({ mode, custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, moves });

async function setup() {
  let now = 10_000_000;
  const { store, auth: authStore } = memoryWorld(() => now), auth = authDeps(authStore, () => now), sets = memoryPlaytestSetStore(MOVES_STANDARD);
  await sets.save(SAVED, (await sets.active()).no, 'admin', now);
  const app = await testApp({ store, ...auth.deps, playtest: { store: memoryPlaytestStore(), sets }, matches: { enabled: true, newSeed: () => SEED, limits: { issueJoinPerMinute: 100, maxOpenTickets: 100 } } } as AppDeps);
  closers.push(() => app.close());
  const a: Account = await login(app, store, auth.token, 'player');
  const post = (url: string, payload: unknown) => app.inject({ method: 'POST', url, headers: { ...a.headers, 'content-type': 'application/json' }, payload: JSON.stringify(payload) });
  return { sets, post, advance: (ms: number) => { now += ms; }, ask: (moves: unknown, mode = 'bot') => post(TICKETS, { version: CANONICAL_VERSION, declared: DECLARED, mode, level: 2, rules: { ...rulesOf(MOVES_STANDARD, mode), moves } }) };
}
/** A whole match with these numbers: a person who presses everything at random, against the Hard bot. */
function played(moves: MovesRules) {
  const hand = seededRng(11), idle = { axis: 0, jump: false, jumpPressed: false, dragX: null }, frames: (typeof idle)[][] = [];
  const source = { next: () => {
    const jumpPressed = hand.next() < .08;
    const f = [{ ...idle, axis: Math.round((hand.next() * 2 - 1) * 8) / 8, jump: jumpPressed || hand.next() < .3, jumpPressed, ...(hand.next() < .4 && { crouch: true }), ...(hand.next() < .05 && { dive: true }) }, idle];
    frames.push(f); return { done: false as const, value: f };
  } };
  const run = startResimulation({ seed: SEED, rules: { ...rulesOf(moves), level: 2 }, initialFrame: 0 } as never, source as never);
  let end = null; while (!end) end = run.advance(5000);
  return { log: logOf(frames.slice(0, end.ticks) as never), checksum: end.checksum >>> 0, ms: Math.ceil(end.ticks / 60 * 1000) + 1000 };
}

it('3065 AC-6 gives a ticket for every set an admin ever saved, and none for numbers nobody saved', async () => {
  const r = await setup();
  for (const mode of ['bot', 'online']) for (const moves of [1, MOVES_STANDARD, SAVED]) {
    const res = await r.ask(moves, mode);
    expect([res.statusCode, res.json().rules.moves], `${mode} ${JSON.stringify(moves)}`).toEqual([201, moves]);
  }
  await r.sets.save(MOVES_STANDARD, 2, 'admin', 1);
  expect((await r.ask(SAVED)).statusCode).toBe(201);   // a match found before the change
  expect(isMovesRules(UNSAVED)).toBe(true);
  for (const moves of [UNSAVED, { ...SAVED, spikePower: 9 }]) for (const mode of ['bot', 'online']) {
    const res = await r.ask(moves, mode);
    expect([res.statusCode, res.json().error]).toEqual([400, 'invalid-ticket']);
  }
  expect((await r.ask(SAVED, '2p')).statusCode).toBe(400);
});
it('3065 AC-6 plays a finished match again with the numbers of its ticket, also after an admin changed them', async () => {
  const r = await setup(), match = played(SAVED), other = played(MOVES_STANDARD);
  expect(other.checksum).not.toBe(match.checksum);
  const upload = async (moves: MovesRules) => {
    const ticket = (await r.ask(moves)).json<{ id: string }>();
    expect((await r.post(startUrl(ticket.id), {})).statusCode).toBe(200);
    r.advance(match.ms);
    return r.post(resultUrl(ticket.id), { ...match.log, checksum: match.checksum });
  };
  const wrong = await upload(MOVES_STANDARD);
  expect(wrong.statusCode, wrong.body).not.toBe(200);
  const ok = upload(SAVED); await r.sets.save(MOVES_STANDARD, 2, 'admin', 1);
  expect((await ok).statusCode, (await ok).body).toBe(200);
});
it('3065 a trial match settles nothing on the server: its numbers get no ticket, and without a ticket no result is taken', async () => {
  const r = await setup(), match = played(UNSAVED);
  expect((await r.ask(UNSAVED)).statusCode).toBe(400);
  expect((await r.post(resultUrl('made-up'), { ...match.log, checksum: match.checksum })).statusCode).toBe(404);
  // The same log on a ticket for real numbers is refused as well.
  const ticket = (await r.ask(SAVED)).json<{ id: string }>();
  await r.post(startUrl(ticket.id), {}); r.advance(match.ms);
  expect((await r.post(resultUrl(ticket.id), { ...match.log, checksum: match.checksum })).statusCode).not.toBe(200);
});
