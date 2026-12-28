import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { CUSTOM_DEFAULT, ROUTES, encodeChallengeRules, type TourPass, type TourServerMsg } from '@wobble/shared';
import type { AppDeps } from '../src/app';
import { memoryWorld } from '../src/memory-world';
import { createVerifier, DEFAULT_MATCH_LIMITS } from '../src/match-verifier';
import { winnerOfLog } from '../src/tournament-log';
import { authDeps, checksumOf, fixtureOf, login, submissionOf } from './match-http';
import { testApp } from './test-app';

// The tournament socket (#2892): who a pass names, what a message may be, and a start with real match rooms.
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); vi.restoreAllMocks(); });
const RULES = encodeChallengeRules({ custom: CUSTOM_DEFAULT, turbo: false, setsMode: 1 })!;
const look = (name: string) => ({ name, country: 'DE', color: 'orange', ball: 'ball:logo', skin: { id: 'classic', parts: [] } });
type Of<T extends TourServerMsg['t']> = Extract<TourServerMsg, { t: T }>;

async function until(check: () => boolean, why = ''): Promise<void> {
  for (let i = 0; i < 400 && !check(); i++) await new Promise(r => setTimeout(r, 5));
  expect(check(), why).toBe(true);
}
async function start(deps: Partial<AppDeps> = {}): Promise<FastifyInstance> {
  const app = await testApp(deps);
  await app.ready();
  closers.push(() => app.close());
  return app;
}
async function page(app: FastifyInstance, first?: object, headers: Record<string, string> = {}) {
  const ws = await app.injectWS('/tournament'), inbox: TourServerMsg[] = [];
  let code: number | null = null;
  ws.on('message', raw => { inbox.push(JSON.parse(String(raw)) as TourServerMsg); });
  ws.on('close', c => { code = c; });
  const send = (m: unknown): void => { ws.send(typeof m === 'string' ? m : JSON.stringify(m)); };
  const last = <T extends TourServerMsg['t']>(t: T): Of<T> | undefined => inbox.filter((m): m is Of<T> => m.t === t).at(-1);
  if (first) send({ pass: await passOf(app, headers), ...first });
  return { ws, inbox, send, last, get closed() { return code; } };
}
const passOf = async (app: FastifyInstance, headers: Record<string, string> = {}): Promise<string> => {
  const res = await app.inject({ method: 'POST', url: ROUTES.tournamentPass.path, headers });
  expect(res.statusCode).toBe(201);
  return res.json<TourPass>().pass;
};
const create = (name: string, over: object = {}) => ({ t: 'create', look: look(name), places: 4, rules: RULES, ...over });

describe('the first message', () => {
  it('opens a room with a pass, which works once', async () => {
    const app = await start(), a = await page(app, create('Anna')), pass = await passOf(app);
    await until(() => !!a.last('room'));
    const token = a.last('joined')!.token;
    const b = await page(app); b.send({ t: 'join', pass, look: look('Ben'), room: token });
    await until(() => a.last('room')!.players.length === 2);
    const c = await page(app); c.send({ t: 'join', pass, look: look('Cem'), room: token });
    await until(() => c.last('end')?.reason === 'pass' && c.closed !== null);
  });
  it('knows an account from a guest', async () => {
    const now = () => 1_000_000, { store, auth: authStore } = memoryWorld(now), auth = authDeps(authStore, now);
    const app = await start({ store, ...auth.deps, now } as Partial<AppDeps>);
    const ann = await login(app, store, auth.token, 'ann');
    const a = await page(app, create('Anna'), ann.headers);
    await until(() => !!a.last('room'));
    const b = await page(app, { t: 'join', look: look('Ben'), room: a.last('joined')!.token });
    await until(() => b.last('room')?.players.length === 2);
    expect(b.last('room')!.players.map(p => p.guest)).toEqual([false, true]);
  });
  it('ends a socket that says nothing', async () => {
    const app = await start({ tournamentRooms: { openMs: 20 } }), a = await page(app);
    await until(() => a.last('end')?.reason === 'bad-request' && a.closed !== null);
  });
});

describe('a message no page of ours sends', () => {
  const bad: [string, unknown][] = [
    ['no JSON', '{'], ['null', 'null'], ['a list', '[]'], ['a number', '7'], ['an unknown word', { t: 'constructor' }], ['no word', {}],
    ['a word that is a list', { t: ['start'] }], ['a match outside the bracket', { t: 'ready', match: 99 }], ['a match that is no number', { t: 'ready', match: '__proto__' }],
    ['an unknown field', { t: 'start', extra: 1 }], ['a score below zero', { t: 'score', run: 1, score: [-1, 0], sets: [0, 0] }],
    ['a result without a winner field', { t: 'result', run: 1, end: 'over', score: [1, 0], sets: [0, 0], sum: 1 }],
    ['a third winner', { t: 'result', run: 1, end: 'over', winner: 2, score: [1, 0], sets: [0, 0], sum: 1 }],
    ['five places', { t: 'settings', places: 5, rules: RULES }], ['rules nobody can choose', { t: 'settings', places: 4, rules: '1zzzzzzzzzzzzzzzzzz' }],
    ['best of three with 16 places', { t: 'settings', places: 16, rules: encodeChallengeRules({ custom: CUSTOM_DEFAULT, turbo: false, setsMode: 3 }) }],
    ['custom rules with three sets and 16 places', { t: 'settings', places: 16, rules: encodeChallengeRules({ custom: { ...CUSTOM_DEFAULT, on: true, sets: 3 }, turbo: false, setsMode: 1 }) }],
    ['a second first message', create('Again', { pass: 'a'.repeat(22) })], ['far too many bytes', { t: 'log', run: 1, seed: 1, length: 1, sum: 1, part: 0, of: 1, body: 'x'.repeat(40_000) }],
  ];
  it('ends only the socket that sent it: the room and the server go on', async () => {
    const app = await start(), host = await page(app, create('Anna'));
    await until(() => !!host.last('room'));
    const token = host.last('joined')!.token;
    for (const [name, msg] of bad) {
      const p = await page(app, { t: 'join', look: look('Ben'), room: token });
      await until(() => p.last('room')?.players.length === 2, name);
      p.send(msg);
      await until(() => p.closed !== null, name);
      expect(p.last('end')?.reason, name).toBe('bad-request');
      host.send({ t: 'kick', id: p.last('joined')!.you });
      await until(() => host.last('room')!.players.length === 1, name);
    }
    expect(host.closed).toBeNull();
    expect((await app.inject('/healthz')).statusCode).toBe(200);
  });
  it.each<[string, object]>([
    ['no look', { look: null }], ['no name', { look: { ...look('x'), name: ' \u202e ' } }], ['parts that are objects', { look: { ...look('x'), skin: { id: 'a', parts: [{}] } } }],
  ])('refuses a player with %s', async (_, over) => {
    const app = await start(), p = await page(app, create('Anna', over));
    await until(() => p.last('end')?.reason === 'bad-request');
  });
  it('ends a socket that says too much', async () => {
    const app = await start({ tournamentRooms: { messagesPerMinute: 5 } }), p = await page(app, create('Anna'));
    await until(() => !!p.last('room'));
    for (let i = 0; i < 6; i++) p.send({ t: 'start' });
    await until(() => p.closed !== null);
  });
  it('holds the sockets of one address to its bound', async () => {
    const app = await start({ tournamentRooms: { perIp: 1 } });
    await page(app);
    await expect(app.injectWS('/tournament')).rejects.toThrow(/429/);
  });
});

describe('a started tournament', () => {
  it('gives a ready pair two seats of one match room, counts as running, and keeps the place of a lost socket', async () => {
    const app = await start(), host = await page(app, create('Anna'));
    await until(() => !!host.last('room'));
    const token = host.last('joined')!.token, all = [host];
    for (const n of ['Ben', 'Cem', 'Dan']) all.push(await page(app, { t: 'join', look: look(n), room: token }));
    await until(() => host.last('room')!.players.length === 4);
    host.send({ t: 'start' });
    await until(() => all.every(p => !!p.last('bracket')));
    for (const p of all) p.send({ t: 'ready', match: 0 });
    await until(() => all.filter(p => p.last('pair')).length === 2);
    const pair = all.filter(p => p.last('pair')).map(p => p.last('pair')!);
    expect(pair[0]!.code).toBe(pair[1]!.code);
    const seats: { t: string; role?: string }[][] = [];
    for (const { code, seat } of pair) {
      const ws = await app.injectWS('/signal'), got: { t: string; role?: string }[] = [];
      ws.on('message', raw => { got.push(JSON.parse(String(raw)) as { t: string; role?: string }); });
      ws.send(JSON.stringify({ t: 'join', code, seat }));
      seats.push(got);
    }
    await until(() => seats.every(s => s.some(m => m.t === 'joined')));
    expect(seats.map(s => s.find(m => m.t === 'joined')!.role).sort()).toEqual(['guest', 'host']);
    const gone = all[3]!, id = gone.last('joined')!.you, seat = gone.last('joined')!.seat;
    gone.ws.terminate();
    await until(() => all.some(p => p.last('room')!.players.some(q => q.id === id && !q.on)));
    const back = await page(app, { t: 'join', look: look('Dan'), room: token, seat });
    await until(() => !!back.last('bracket'));
    expect(back.last('joined')!.you).toBe(id);
  });
});

describe('a match played again from its log', () => {
  const name = 'online-modifiers', verifier = createVerifier(DEFAULT_MATCH_LIMITS, Date.now);
  const log = () => { const fx = fixtureOf(name), { body, length } = submissionOf(fx); return { rules: encodeChallengeRules({ ...fx.rules, custom: { ...CUSTOM_DEFAULT, ...fx.rules.custom } })!, seed: fx.seed, length, sum: checksumOf(fx), body }; };
  it('shows its winner', async () => { expect(await winnerOfLog(verifier, log())).toBe(fixtureOf(name).expected.winner); });
  it.each<[string, object]>([['another end state', { sum: 1 }], ['another seed', { seed: 1 }], ['a length that does not fit', { length: 10 }], ['a body that is none', { body: '!!' }], ['no rules', { rules: '' }]])('shows none with %s', async (_, over) => {
    expect(await winnerOfLog(verifier, { ...log(), ...over })).toBeNull();
  });
});

describe('passes of one network (#2892)', () => {
  it('counts all addresses of a subscriber together, so the table stays free for others', async () => {
    const app = await start();
    const ask = async (remoteAddress: string): Promise<number> => (await app.inject({ method: 'POST', url: ROUTES.tournamentPass.path, remoteAddress })).statusCode;
    for (let i = 0; i < 60; i++) expect(await ask(`2001:db8:0:${(i % 4).toString(16)}::1`)).toBe(201);
    expect(await ask('2001:db8:0:9::1')).toBe(429);
    expect(await ask('2001:db8:1:0::1')).toBe(201);
  });
});

describe('the gold for first place on the wire', () => {
  /** Four signed-in players through a whole bracket; the host of every pair wins, and the tickets say the same. */
  async function cup(enabled: boolean) {
    const { store, auth: authStore } = memoryWorld(), auth = authDeps(authStore, Date.now);
    const played = vi.fn<typeof store.matches.playedOnline>(async () => ({ status: 'settled', rules: { custom: CUSTOM_DEFAULT }, result: { winner: 0 }, profileId: 'p1' }) as never);
    const book = vi.fn<typeof store.tournaments.bookOnline>(async () => ({ kind: 'paid', gold: 60 }));
    const watched = { ...store, matches: { ...store.matches, playedOnline: played }, tournaments: { ...store.tournaments, bookOnline: book } };
    const app = await start({ store: watched, ...auth.deps, matches: { enabled } } as Partial<AppDeps>);
    const pages = [await page(app, create('P0'), (await login(app, store, auth.token, 'p0')).headers)];
    await until(() => !!pages[0]!.last('room'));
    const room = pages[0]!.last('joined')!.token;
    for (const n of [1, 2, 3]) pages.push(await page(app, { t: 'join', look: look(`P${n}`), room }, (await login(app, store, auth.token, `p${n}`)).headers));
    await until(() => pages[0]!.last('room')!.players.length === 4);
    pages[0]!.send({ t: 'start' });
    await until(() => pages.every(p => !!p.last('bracket')));
    for (const match of [0, 1, 2, 3]) {
      const before = pages.map(p => p.inbox.filter(m => m.t === 'pair').length);
      await until(() => pages.some(p => p.last('bracket')!.matches[match]!.st === 'ready'));
      for (const p of pages) p.send({ t: 'ready', match });
      const pair = () => pages.filter((p, i) => p.inbox.filter(m => m.t === 'pair').length > before[i]!);
      await until(() => pair().length === 2);
      const { run } = pair()[0]!.last('pair')!;
      for (const p of pair()) p.send({ t: 'here', run, seed: 100 + run });
      await new Promise(r => setTimeout(r, 20));   // two sockets have no common order
      for (const p of pair()) p.send({ t: 'result', run, end: 'over', winner: 0, score: [15, 9], sets: [1, 0], sum: 7 });
    }
    await until(() => pages.some(p => p.last('bracket')!.matches.every(m => m.st === 'done')));
    return { pages, played, book };
  }
  it('is booked for the winner when the server checks matches', async () => {
    const { pages, played, book } = await cup(true), told = () => pages.filter(p => !!p.last('prize'));
    await until(() => told().length > 0);
    expect(told().map(p => p.last('prize'))).toEqual([{ t: 'prize', gold: 60 }]);
    expect(book).toHaveBeenCalledTimes(1);
    expect(played).toHaveBeenCalledTimes(4);
    // The names on the tickets are accounts of the server, never what a page sent.
    expect(new Set(played.mock.calls.flatMap(([host, guest]) => [host, guest])).size).toBe(4);
  }, 20_000);
  it('is never asked for when the server does not check matches', async () => {
    const { played, pages } = await cup(false);
    await new Promise(r => setTimeout(r, 1_500));   // longer than one sweep
    expect([played.mock.calls.length, pages.some(p => !!p.last('prize'))]).toEqual([0, false]);
  }, 20_000);
});
