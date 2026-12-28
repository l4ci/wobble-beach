import { afterEach, describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT, encodeChallengeRules, ROUTES, type TourPass, type TourServerMsg, type WatchList, type WatchServerMsg } from '@wobble/shared';
import { encodeInputBody } from '@wobble/shared/match';
import type { AppDeps } from '../src/app';
import { testApp } from './test-app';
import { digest, frames, head, table, viewer } from './watch-table';

// The players of a tournament between devices watch its running matches (#2895 AC-4), over the real routes.
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });
const pause = (ms = 60) => new Promise(r => setTimeout(r, ms));
async function until(check: () => boolean, why = '', ms = 4_000): Promise<void> {
  for (const end = Date.now() + ms; Date.now() < end && !check();) await pause(5);
  expect(check(), why).toBe(true);
}
const RULES = encodeChallengeRules({ custom: CUSTOM_DEFAULT, turbo: false, setsMode: 1 })!;
const look = (name: string) => ({ name, country: 'DE', color: 'orange', ball: 'ball:logo', skin: { id: 'classic', parts: [] } });
type Of<T extends TourServerMsg['t']> = Extract<TourServerMsg, { t: T }>;

/** Four players and their started tournament: `pair` plays the first semi-final, `rest` waits. */
async function world(watch?: AppDeps['watch'], beside?: { app: Awaited<ReturnType<typeof testApp>> }) {
  let now = 1_000_000;
  const app = beside?.app ?? await testApp({ now: () => now, watch } as Partial<AppDeps>);
  if (!beside) { await app.ready(); closers.push(() => app.close()); }
  const socket = async <M extends { t: string }>(path: string) => {
    const ws = await app.injectWS(path), inbox: M[] = [];
    let closed = false;
    ws.on('message', raw => { inbox.push(JSON.parse(String(raw)) as M); }); ws.on('close', () => { closed = true; });
    return { ws, inbox, closed: () => closed, send: (m: unknown) => { ws.send(JSON.stringify(m)); } };
  };
  const player = async (first: object) => {
    const s = await socket<TourServerMsg>('/tournament');
    s.send({ pass: (await app.inject({ method: 'POST', url: ROUTES.tournamentPass.path })).json<TourPass>().pass, ...first });
    const last = <T extends TourServerMsg['t']>(t: T): Of<T> | undefined => s.inbox.filter((m): m is Of<T> => m.t === t).at(-1);
    await until(() => !!last('joined') || !!last('end'));
    return { ...s, last, pass: () => last('joined')?.watch, watch: () => last('bracket')?.watch ?? [] };
  };
  const anna = await player({ t: 'create', look: look('Anna'), places: 4, rules: RULES }), room = anna.last('joined')!.token, all = [anna];
  for (const name of ['Ben', 'Cem', 'Dan']) all.push(await player({ t: 'join', look: look(name), room }));
  anna.send({ t: 'start' }); await until(() => all.every(p => !!p.last('bracket')));
  for (const p of all) p.send({ t: 'ready', match: 0 });
  await until(() => all.filter(p => p.last('pair')).length === 2);
  const pair = all.filter(p => p.last('pair')).sort(p => (p.last('pair')!.role === 'host' ? -1 : 1)), rest = all.filter(p => !p.last('pair'));
  /** The two devices of the pair start their match; `who` and `guest` are the choices of its two sides, null from a client that sends none. */
  const play = async (signedIn = false, who: 'friends' | 'none' | null = 'friends', guest: 'friends' | 'none' | null = null) => {
    const seats = [];
    for (const p of pair) { const s = await socket<{ t: string }>('/signal'); s.send({ t: 'join', code: p.last('pair')!.code, seat: p.last('pair')!.seat }); await until(() => s.inbox.some(m => m.t === 'joined')); seats.push(s); }
    if (who) seats[0]!.send({ t: 'spectators', who });
    if (guest) seats[1]!.send({ t: 'spectators', who: guest });
    seats[0]!.send({ t: 'match', running: true }); await pause();
    for (const s of seats) s.send({ t: 'watch-head', signedIn, head });
    return seats;
  };
  const open = async (id: string, pass?: string) => { const s = await socket<WatchServerMsg>('/watch'); s.send({ t: 'open', id, ...(pass && { pass }) }); await pause(); return s; };
  const list = async (pass?: string) => (await app.inject({ url: `${ROUTES.watchMatches.path}?sim=7`, headers: pass ? { authorization: `Watch ${pass}` } : {} })).json<WatchList>();
  return { app, all, pair, rest, play, open, list, later: (ms: number) => { now += ms; } };
}

describe('the choice of both players of a tournament match', () => {
  const taken = (s: { inbox: { t: string }[] }) => (s.inbox.find(m => m.t === 'joined') as { spectators?: true }).spectators;
  it.each([['friends', 'none', 0], ['none', 'friends', 0], ['none', 'none', 0], ['friends', 'friends', 1], ['friends', null, 1], ['none', null, 0], [null, 'friends', 0]] as const)('host %s, guest %s: %i match to watch', async (host, guest, n) => {
    const w = await world(), seats = await w.play(false, host, guest);
    expect(seats.map(taken), 'both sides hear that their word counts').toEqual([true, true]);
    if (n) await until(() => w.rest.every(p => p.watch().length === 1), 'the bracket names the match');
    else { await pause(1_300); expect(w.rest.map(p => p.watch())).toEqual([[], []]); }
    expect(w.rest[0]!.last('bracket')!.matches[0]!.st).toBe('live');
  });
  it('ends the views when the guest says none during the match', async () => {
    const w = await world(), [, guest] = await w.play(false, 'friends', 'friends'), [one] = w.rest;
    await until(() => one!.watch().length === 1);
    const id = one!.watch()[0]!.id, s = await w.open(id, one!.pass());
    guest!.send({ t: 'spectators', who: 'none' });
    await until(() => s.inbox.some(m => m.t === 'end'), 'the view ends');
    expect(s.inbox.at(-1)).toEqual({ t: 'end', reason: 'unavailable' });
    expect((await w.open(id, one!.pass())).inbox).toEqual([{ t: 'error', code: 'not-found' }]);
  });
  it('takes no word from the guest of a private match of two friends', async () => {
    const app = await testApp({} as Partial<AppDeps>); await app.ready(); closers.push(() => app.close());
    const socket = async () => { const ws = await app.injectWS('/signal'), inbox: { t: string; code?: string }[] = []; ws.on('message', raw => { inbox.push(JSON.parse(String(raw)) as { t: string }); }); return { ws, inbox, send: (m: unknown) => { ws.send(JSON.stringify(m)); } }; };
    const host = await socket(), guest = await socket();
    host.send({ t: 'create' }); await until(() => host.inbox.some(m => m.t === 'room'));
    guest.send({ t: 'join', code: host.inbox.find(m => m.t === 'room')!.code }); await until(() => guest.inbox.some(m => m.t === 'joined'));
    expect(taken(guest)).toBeUndefined();
  });
});

describe('a match of a tournament between devices', () => {
  it('is named in the bracket to the players who wait, and opens for them with their pass', async () => {
    const w = await world(), [a, b] = await w.play(), [first] = w.rest;
    await until(() => w.rest.every(p => p.watch().length === 1), 'the bracket names the running match');
    expect(first!.watch()).toEqual([{ match: 0, id: expect.any(String), sim: 7, full: false }]);
    const s = await w.open(first!.watch()[0]!.id, first!.pass());
    await until(() => a!.inbox.some(m => m.t === 'watch' && (m as { on?: boolean }).on === true), 'the players are asked for the match');
    a!.send({ t: 'watch-inputs', from: 0, n: 60, body: encodeInputBody(frames(60)) }); b!.send({ t: 'watch-check', from: 0, n: 60, digest: digest(60) });
    await pause(400); expect(s.inbox, 'not before 5 seconds').toEqual([]);
    w.later(5_000);
    await until(() => s.inbox.some(m => m.t === 'inputs'));
    expect(s.inbox[0]).toMatchObject({ t: 'match', kind: 'private', to: 60 });
  });
  it('is closed to everybody else: no list has it, and its id alone opens nothing', async () => {
    const w = await world(), other = await world(undefined, w); await w.play();
    await until(() => w.rest[0]!.watch().length === 1);
    expect(other.rest[0]!.last('joined')!.token, 'two tournaments on one server').not.toBe(w.rest[0]!.last('joined')!.token);
    expect(other.rest[0]!.watch()).toEqual([]);
    const { id } = w.rest[0]!.watch()[0]!;
    expect(await w.list()).toEqual({ running: 0, matches: [] });
    expect((await w.list(w.rest[0]!.pass())).running, 'the list is no way in either').toBe(0);
    for (const pass of [undefined, 'x'.repeat(22), other.rest[0]!.pass()]) expect((await w.open(id, pass)).inbox).toEqual([{ t: 'error', code: 'not-found' }]);
  });
  it('holds no pass, room code, seat or link of the tournament', async () => {
    const w = await world(); await w.play();
    await until(() => w.rest[0]!.watch().length === 1);
    const text = JSON.stringify(w.rest[0]!.last('bracket')), { code, seat } = w.pair[0]!.last('pair')!;
    for (const secret of [code, seat, w.rest[0]!.last('joined')!.token, w.rest[0]!.pass()!]) expect(text).not.toContain(secret);
  });
  it('is not named while one of its players may hide the online status', async () => {
    const w = await world(); await w.play(true);
    await pause(1_300);   // the bracket is looked at once a second
    expect(w.rest[0]!.watch()).toEqual([]);
  });
  it.each([['none'], [null]] as const)('shows its score but cannot be watched when its host said %s', async who => {
    const w = await world(), seats = await w.play(false, who), [one, two] = w.rest;
    const { run } = w.pair[0]!.last('pair')!;
    for (const p of w.pair) p.send({ t: 'score', run, score: [3, 1], sets: [0, 0] });
    await until(() => w.rest.every(p => p.last('score')?.score[0] === 3), 'who waits hears the score');
    await pause(1_300);   // the bracket is looked at once a second
    for (const p of [one!, two!]) expect([p.last('bracket')!.matches[0]!.st, p.watch()]).toEqual(['live', []]);
    for (const s of seats) expect(s.inbox.filter(m => m.t === 'watch'), 'no player is asked for the match').toEqual([]);
  });
  it('ends watching and takes the match out of the bracket when its host says none meanwhile', async () => {
    const w = await world(), [host] = await w.play(), [one] = w.rest;
    await until(() => one!.watch().length === 1);
    const { id } = one!.watch()[0]!, s = await w.open(id, one!.pass());
    host!.send({ t: 'spectators', who: 'none' });
    await until(() => s.closed() && one!.watch().length === 0);
    expect(s.inbox).toEqual([{ t: 'end', reason: 'unavailable' }]);
    expect((await w.open(id, one!.pass())).inbox, 'a known id opens nothing').toEqual([{ t: 'error', code: 'not-found' }]);
  });
  it('ends for a player who gives the tournament up', async () => {
    const w = await world(); await w.play();
    await until(() => w.rest[0]!.watch().length === 1);
    const s = await w.open(w.rest[0]!.watch()[0]!.id, w.rest[0]!.pass());
    w.rest[0]!.send({ t: 'leave' });
    await until(() => s.inbox.some(m => m.t === 'end') && s.closed());
    expect(s.inbox).toEqual([{ t: 'end', reason: 'unavailable' }]);
  });
  it('says that it is full, and when a place is free again', async () => {
    const w = await world({ perMatch: 1 }), [one, two] = w.rest; await w.play();
    await until(() => two!.watch().length === 1);
    const { id } = two!.watch()[0]!, s = await w.open(id, one!.pass());
    await until(() => two!.watch()[0]?.full === true);
    expect((await w.open(id, two!.pass())).inbox).toEqual([{ t: 'error', code: 'full' }]);
    s.ws.terminate();
    await until(() => two!.watch()[0]?.full === false);
  });
  it('leaves the bracket when its result is in', async () => {
    const w = await world(); await w.play();
    await until(() => w.rest[0]!.watch().length === 1);
    const { run } = w.pair[0]!.last('pair')!;
    for (const p of w.pair) p.send({ t: 'result', run, end: 'over', winner: 0, score: [15, 9], sets: [1, 0], sum: 7 });
    await until(() => w.rest[0]!.last('bracket')!.matches[0]!.st === 'done');
    expect(w.rest[0]!.watch()).toEqual([]);
  });
  it('cannot be watched on a server without live watching, and nobody gets a pass', async () => {
    const w = await world({ enabled: false }); await w.play();
    await pause(1_300);
    expect(w.rest[0]!.pass()).toBeUndefined(); expect(w.rest[0]!.watch()).toEqual([]);
  });
});

describe('a match of a tournament on the watch hub', () => {
  const setup = (friends?: Record<string, string[]>) => { const w = table({ kind: null, tour: 'cup', friends }); w.room({ spectators: 'friends' }); w.heads(); return { ...w, key: w.hub.tourPass('cup'), found: () => w.hub.tourMatches('cup') }; };
  it('ends for good: no rematch is promised, as every repeat has a room of its own', () => {
    const w = setup(), s = viewer();
    expect(w.found()).toMatchObject([{ code: 'CODE', sim: 7, full: false }]);
    expect(w.hub.open(w.found()[0]!.id, s.v, w.key)).toBe('ok');
    w.both(0, 60); w.say(w.host, { t: 'watch-end', ticks: 60 }); w.say(w.guest, { t: 'watch-end', ticks: 60 });
    w.pass(6_000);
    expect(s.got.at(-1)).toEqual({ t: 'end', reason: 'over' }); expect(s.state.closed).toBe(true);
  });
  it('is on one view per pass: a second one closes the first, also when the match is full', () => {
    const w = table({ kind: null, tour: 'cup', perMatch: 1 }); w.room({ spectators: 'friends' }); w.heads();
    const key = w.hub.tourPass('cup'), id = w.hub.tourMatches('cup')[0]!.id, [first, second, other] = [viewer(), viewer(), viewer()];
    expect(w.hub.open(id, first.v, key)).toBe('ok');
    expect(w.hub.open(id, other.v, w.hub.tourPass('cup')), 'the only place is taken').toBe('full');
    expect(first.state.closed).toBe(false);
    expect(w.hub.open(id, second.v, key), 'a page that loads again').toBe('ok');
    expect([first.kinds(), first.state.closed, second.state.closed]).toEqual([['end'], true, false]);
    w.hub.leave(first.v); w.both(0, 60); w.pass(5_250);
    expect(second.ticks()).toBe(60); expect(first.ticks()).toBe(0);
  });
  it('keeps the old view when the next match has no place left', () => {
    const w = table({ kind: null, tour: 'cup', perMatch: 1 }); w.room({ spectators: 'friends' }); w.heads();
    const id = w.hub.tourMatches('cup')[0]!.id, [first, second, other] = [viewer(), viewer(), viewer()];
    // The second match of the same tournament, whose only place another player holds.
    w.hub.room('WXYZ', { host: w.host, guest: w.guest, running: true, kind: null, seats: { host: 's3', guest: 's4' }, tour: 'cup', spectators: 'friends' });
    for (const m of [w.host, w.guest]) w.hub.receive('WXYZ', m, { t: 'watch-head', signedIn: false, head });
    const next = w.hub.tourMatches('cup').find(m => m.id !== id)!.id, key = w.hub.tourPass('cup');
    expect([w.hub.open(id, first.v, key), w.hub.open(next, other.v, w.hub.tourPass('cup'))]).toEqual(['ok', 'ok']);
    expect(w.hub.open(next, second.v, key)).toBe('full');
    expect([first.kinds(), first.state.closed]).toEqual([[], false]);
    w.hub.leave(other.v);
    expect(w.hub.open(next, second.v, key)).toBe('ok');
    expect([first.kinds(), first.state.closed]).toEqual([['end'], true]);
  });
  it('is not for friends of its players', async () => {
    const w = setup({ ann: ['eve'] });
    w.hub.claim(w.asked.host[0]!.key, 'ann', 's'); await Promise.resolve(); await Promise.resolve();
    expect(w.found()).toHaveLength(1);
    expect(w.hub.matches().size).toBe(0);
    expect(w.hub.open(w.found()[0]!.id, viewer().v, w.hub.pass('eve', 'e'))).toBe('not-found');
  });
  it('closes at once when a player hides the online status', async () => {
    const w = setup(), s = viewer();
    w.hub.claim(w.asked.host[0]!.key, 'ann', 's'); await Promise.resolve(); await Promise.resolve();
    expect(w.hub.open(w.found()[0]!.id, s.v, w.key)).toBe('ok');
    w.hub.showStatus('ann', false); w.pass(250);
    expect(s.got).toEqual([{ t: 'end', reason: 'unavailable' }]); expect(w.found()).toEqual([]);
  });
});
