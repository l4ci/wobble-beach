import { describe, expect, it, vi } from 'vitest';
import { CUSTOM_DEFAULT, TOUR_NO_SHOW_MS, TOUR_READY_MS, TOUR_RETURN_MS, encodeChallengeRules, type TourClientMsg, type TourMatchView, type TourPlaces, type TourReport, type TourServerMsg } from '@wobble/shared';
import { buildTree, newTournament } from '@wobble/shared/match';
import type { PrizeClaim, PrizeResult } from '../src/online-podium';
import { createTournamentRooms, LOBBY_IDLE_MS, LOBBY_RETURN_MS, SILENT_MS, TOUR_ROOMS_MAX, type TourConn, type TourLog, type TourWho } from '../src/tournament-rooms';

// The room of an online tournament (#2892): lobby, host, removal and ban, the draw, results of two devices, and who is gone.
const RULES = encodeChallengeRules({ custom: CUSTOM_DEFAULT, turbo: false, setsMode: 1 })!;
const look = (name: string) => ({ name, country: 'DE', color: 'orange', ball: 'ball:logo', skin: { id: 'classic', parts: [] } });
const guest = (device: string, address = `ip-${device}`): TourWho => ({ account: null, device, address });

type Of<T extends TourServerMsg['t']> = Extract<TourServerMsg, { t: T }>;
class Page implements TourConn {
  got: TourServerMsg[] = [];
  closed = false;
  send(m: TourServerMsg): void { this.got.push(structuredClone(m)); }
  close(): void { this.closed = true; }
  last<T extends TourServerMsg['t']>(t: T): Of<T> | undefined { return this.got.filter((m): m is Of<T> => m.t === t).at(-1); }
  get names(): string[] { return this.last('room')!.players.map(p => p.look.name); }
  get id(): number { return this.last('joined')!.you; }
  get end(): string | undefined { return this.last('end')?.reason; }
}

function world(options: { verify?: (log: TourLog) => Promise<0 | 1 | null>; pick?: (max: number) => number; prize?: (claim: PrizeClaim) => Promise<PrizeResult> } = {}) {
  let now = 1_000, reserved = 0;
  const rooms = createTournamentRooms({
    now: () => now, randomInt: options.pick ?? (() => 0), verify: options.verify ?? (async () => null), ...(options.prize ? { prize: options.prize } : {}),
    reserve: () => { reserved++; return { code: `C${reserved}`, hostSeat: `host-seat-${reserved}-0123456789`, guestSeat: `guest-seat-${reserved}-0123456789` }; },
  });
  const say = (page: Page, msg: TourClientMsg): void => { rooms.receive(page, msg); };
  const create = (name: string, places: TourPlaces = 4, who = guest(name)): Page => { const p = new Page(); rooms.create(p, who, look(name), { places, rules: RULES }); return p; };
  const join = (name: string, room: string, who = guest(name), seat?: string): Page => { const p = new Page(); rooms.join(p, who, look(name), room, seat); return p; };
  const pass = (ms: number): void => { for (const end = now + ms; now < end;) { now = Math.min(end, now + 1000); rooms.sweep(); } };
  /** A room of `names`, the first one is the host. */
  const lobby = (names: string[], places: TourPlaces = 4) => {
    const host = create(names[0]!, places), token = host.last('joined')!.token;
    const pages = [host, ...names.slice(1).map(n => join(n, token))];
    return { token, host, pages };
  };
  const started = (names: string[], places: TourPlaces = 4) => { const l = lobby(names, places); say(l.host, { t: 'start' }); return l; };
  const matches = (p: Page): TourMatchView[] => p.last('bracket')!.matches;
  /** Both players of a match press Ready; the answer is the pair and the run. */
  const play = (pages: Page[], match: number) => {
    const before = pages.map(p => p.got.filter(m => m.t === 'pair').length);
    for (const p of pages) say(p, { t: 'ready', match });
    const pair = pages.filter((p, i) => p.got.filter(m => m.t === 'pair').length > before[i]!);
    const host = pair.find(p => p.last('pair')!.role === 'host')!, other = pair.find(p => p.last('pair')!.role === 'guest')!;
    return { host, guest: other, run: host.last('pair')!.run };
  };
  const report = (p: Page, run: number, over: Partial<TourReport> = {}): void => { say(p, { t: 'result', run, end: 'over', winner: 0, score: [15, 9], sets: [1, 0], sum: 7, ...over }); };
  return { rooms, say, create, join, pass, lobby, started, matches, play, report, later: (ms: number) => { now += ms; }, get reserved() { return reserved; } };
}

describe('the room before the start', () => {
  it('opens for one player, who is the host, and shows everyone who joins by the link or by the code', () => {
    const w = world(), host = w.create('Anna'), { token, code } = host.last('joined')!;
    const ben = w.join('Ben', token), cem = w.join('Cem', code);
    expect(host.last('room')).toMatchObject({ host: host.id, places: 4, rules: RULES });
    for (const p of [host, ben, cem]) expect(p.names).toEqual(['Anna', 'Ben', 'Cem']);
    expect(host.last('room')!.players.every(p => p.guest && p.on)).toBe(true);
  });
  it('marks accounts and guests, and numbers equal names', () => {
    const w = world(), host = w.create('Anna', 4, { account: 'acc-1', device: 'd1', address: 'x' });
    const two = w.join('Anna', host.last('joined')!.token);
    expect(two.names).toEqual(['Anna', 'Anna 2']);
    expect(two.last('room')!.players.map(p => p.guest)).toEqual([false, true]);
  });
  it('lets only the host change places and rules, never below the players inside, and shows the change to all', () => {
    const w = world(), { host, pages } = w.lobby(['A', 'B', 'C', 'D', 'E'], 8);
    const turbo = encodeChallengeRules({ custom: CUSTOM_DEFAULT, turbo: true, setsMode: 1 })!;
    w.say(pages[1]!, { t: 'settings', places: 16, rules: turbo });
    expect(host.last('room')).toMatchObject({ places: 8, rules: RULES });
    w.say(host, { t: 'settings', places: 16, rules: turbo });
    for (const p of pages) expect(p.last('room')).toMatchObject({ places: 16, rules: turbo });
    w.say(host, { t: 'settings', places: 4, rules: turbo });
    expect(host.last('room')!.places).toBe(16);
  });
  it('refuses a player too many and an unknown room', () => {
    const w = world(), { token } = w.lobby(['A', 'B', 'C', 'D']);
    expect(w.join('E', token).end).toBe('full');
    expect(w.join('E', 'AAAAAA').end).toBe('not-found');
  });
  it('lets a removed player come back, a banned one never, on no account, device or, for guests, address', () => {
    const w = world(), { host, token, pages } = w.lobby(['A', 'B', 'C']);
    w.say(pages[1]!, { t: 'kick', id: pages[2]!.id });
    expect(host.names).toHaveLength(3);
    w.say(host, { t: 'kick', id: pages[1]!.id });
    expect([pages[1]!.end, pages[1]!.closed]).toEqual(['kicked', true]);
    expect(w.join('B', token).names).toContain('B');
    w.say(host, { t: 'ban', id: pages[2]!.id });
    expect(pages[2]!.end).toBe('banned');
    expect(w.join('C', token).end).toBe('banned');
    expect(w.join('C2', token, guest('new-device', 'ip-C')).end).toBe('banned');
    expect(w.join('D', token, { account: 'acc-9', device: 'd9', address: 'ip-C' }).end).toBeUndefined();
    const other = w.create('X');
    expect(w.join('C', other.last('joined')!.token).end).toBeUndefined();
  });
  it('makes the player who joined next the host when the host leaves, and closes an empty room', () => {
    const w = world(), { host, token, pages } = w.lobby(['A', 'B', 'C']);
    w.say(host, { t: 'leave' });
    expect(pages[1]!.last('room')).toMatchObject({ host: pages[1]!.id });
    expect(pages[1]!.names).toEqual(['B', 'C']);
    w.say(pages[1]!, { t: 'leave' }); w.say(pages[2]!, { t: 'leave' });
    expect(w.join('D', token).end).toBe('not-found');
  });
  it('keeps the place of a page that lost its connection for a while, the host included', () => {
    const w = world(), { host, token, pages } = w.lobby(['A', 'B', 'C']), seat = host.last('joined')!.seat;
    w.rooms.lost(host);
    expect(pages[1]!.last('room')!.players[0]!.on).toBe(false);
    w.pass(LOBBY_RETURN_MS - 2000);
    const back = w.join('A', token, { account: null, device: null, address: 'elsewhere' }, seat);
    expect(back.last('room')).toMatchObject({ host: host.id });
    expect(back.id).toBe(host.id);
    w.rooms.lost(back);
    w.pass(LOBBY_RETURN_MS + 1000);
    expect(pages[1]!.last('room')).toMatchObject({ host: pages[1]!.id });
  });
  it('gives the same device its place back on a new page and ends the old one', () => {
    const w = world(), { token, pages } = w.lobby(['A', 'B']);
    const again = w.join('B', token);
    expect(again.id).toBe(pages[1]!.id);
    expect([pages[1]!.end, pages[1]!.closed]).toEqual(['moved', true]);
    w.rooms.lost(pages[1]!);
    expect(again.last('room')!.players[1]!.on).toBe(true);
  });
  it('holds the limits: one room per player, two per address, and an end after a while without a start', () => {
    const w = world(), one = w.create('A', 4, guest('a', 'ip'));
    const two = w.create('A', 4, guest('a', 'ip'));
    expect([one.end, two.end]).toEqual(['left', undefined]);
    w.create('B', 4, guest('b', 'ip'));
    expect(w.create('C', 4, guest('c', 'ip')).end).toBe('limit');
    w.pass(LOBBY_IDLE_MS + 1000);
    expect([two.end, w.rooms.size]).toEqual(['closed', 0]);
  });
});

describe('the start and the bracket', () => {
  it('needs the host and three players, then nobody joins, leaves the host role behind and locks the rules', () => {
    const w = world(), { host, token, pages } = w.lobby(['A', 'B']);
    w.say(host, { t: 'start' });
    expect(host.last('bracket')).toBeUndefined();
    const c = w.join('C', token);
    w.say(pages[1]!, { t: 'start' });
    expect(host.last('bracket')).toBeUndefined();
    w.say(host, { t: 'start' });
    for (const p of [...pages, c]) expect(p.last('bracket')).toEqual(host.last('bracket'));
    expect(host.last('room')!.host).toBeNull();
    expect(w.join('D', token).end).toBe('started');
    w.say(host, { t: 'settings', places: 16, rules: RULES }); w.say(host, { t: 'kick', id: c.id });
    expect(host.last('room')).toMatchObject({ places: 4 });
    expect(c.end).toBeUndefined();
  });
  it.each([[3, 1], [4, 0], [5, 3], [6, 2], [8, 0], [9, 7], [16, 0]])('draws %i players with %i free passes, only in round 1', (n, byes) => {
    const w = world(), { host } = w.started(Array.from({ length: n }, (_, i) => `P${i}`), 16);
    const list = w.matches(host), first = host.last('bracket')!.seeds;
    expect(new Set(first).size).toBe(n);
    expect(list.filter(m => m.st === 'done')).toHaveLength(byes);
    expect(list.filter(m => m.st === 'done').every(m => m.winner !== null && m.how === null)).toBe(true);
    expect(list.filter(m => m.st === 'ready').length).toBeGreaterThan(0);
  });
  it('lets all pairs of a round play at once, each in its own room, and tells everyone the same results to the end', () => {
    const w = world(), { pages } = w.started(['A', 'B', 'C', 'D']);
    const one = w.play(pages, 0), two = w.play(pages, 1);
    expect(w.reserved).toBe(2);
    expect(new Set([one.host, one.guest, two.host, two.guest]).size).toBe(4);
    for (const m of [one, two]) { w.report(m.host, m.run); w.report(m.guest, m.run); }
    const third = w.play(pages, 2); w.report(third.host, third.run); w.report(third.guest, third.run);
    const final = w.play(pages, 3); w.report(final.host, final.run, { winner: 1, score: [3, 15], sets: [0, 1] }); w.report(final.guest, final.run, { winner: 1, score: [3, 15], sets: [0, 1] });
    for (const p of pages) expect(w.matches(p)).toEqual(w.matches(pages[0]!));
    expect(w.matches(pages[0]!).map(m => [m.st, m.how])).toEqual(Array(4).fill(['done', 'played']));
    expect(w.matches(pages[0]!)[3]).toMatchObject({ score: [3, 15], sets: [0, 1] });
    expect(new Set([one.host, two.host])).toEqual(new Set([final.host, final.guest]));
  });
  it('sends a running match nothing about the others, and everyone else the score', () => {
    const w = world(), { pages } = w.started(['A', 'B', 'C', 'D']);
    const one = w.play(pages, 0), rest = pages.filter(p => p !== one.host && p !== one.guest);
    const heard = one.host.got.length;
    w.say(one.host, { t: 'score', run: one.run, score: [4, 2], sets: [0, 0] });
    w.say(one.guest, { t: 'score', run: one.run, score: [9, 9], sets: [0, 0] });
    for (const p of rest) expect(p.last('score')).toEqual({ t: 'score', match: 0, score: [4, 2], sets: [0, 0] });
    const two = w.play(rest, 1);
    w.report(two.host, two.run); w.report(two.guest, two.run);
    expect(one.host.got.length).toBe(heard);
    w.report(one.host, one.run); w.report(one.guest, one.run);
    expect(w.matches(one.host)).toEqual(w.matches(two.host));
  });
});

describe('what two devices say about a match', () => {
  const pair = (options?: Parameters<typeof world>[0]) => { const w = world(options), { pages } = w.started(['A', 'B', 'C', 'D']); return { w, pages, m: w.play(pages, 0) }; };
  const first = (w: ReturnType<typeof world>, p: Page) => w.matches(p)[0]!;
  it('believes a device at once that says it lost', () => {
    const { w, m } = pair();
    w.report(m.guest, m.run);
    expect(first(w, m.guest)).toMatchObject({ st: 'done', how: 'played', score: [15, 9] });
  });
  it('waits for the other device when one says it won, then asks for its log and takes what the log shows', async () => {
    const logs: TourLog[] = [];
    const { w, m } = pair({ verify: async log => { logs.push(log); return 0; } });
    for (const p of [m.host, m.guest]) w.say(p, { t: 'here', run: m.run, seed: 5 });
    w.report(m.host, m.run);
    expect(m.host.last('log')).toBeUndefined();
    w.pass(SILENT_MS + 1000);
    expect(m.host.last('log')).toEqual({ t: 'log', run: m.run });
    for (const [part, body] of ['ab', 'cd'].entries()) w.say(m.host, { t: 'log', run: m.run, seed: 5, length: 100, sum: 7, part, of: 2, body });
    await Promise.resolve(); await Promise.resolve();
    expect(logs).toEqual([{ rules: RULES, seed: 5, length: 100, sum: 7, body: 'abcd' }]);
    expect(first(w, m.host)).toMatchObject({ st: 'done', how: 'played' });
  });
  it('plays a match again once when the log shows nothing or never comes', async () => {
    const { w, m } = pair();
    w.report(m.host, m.run); w.pass(2 * SILENT_MS + 2000);
    await Promise.resolve();
    expect(first(w, m.guest)).toMatchObject({ st: 'ready', again: true, ready: [false, false] });
  });
  it.each<[string, Partial<TourReport>, Partial<TourReport>]>([
    ['name two winners', { winner: 0 }, { winner: 1 }],
    ['end in two states', { sum: 1 }, { sum: 2 }],
    ['have no result', { end: 'none', winner: null }, { end: 'none', winner: null }],
    ['both say the other left', { end: 'left', winner: 0 }, { end: 'left', winner: 1 }],
  ])('plays again once when they %s, then draws the winner', (_, a, b) => {
    const { w, pages, m } = pair({ pick: max => max - 1 });
    w.report(m.host, m.run, a); w.report(m.guest, m.run, b);
    expect(first(w, m.host)).toMatchObject({ st: 'ready', again: true });
    const again = w.play(pages, 0);
    expect(again.run).not.toBe(m.run);
    w.report(again.host, m.run); w.report(again.guest, m.run);
    expect(first(w, m.host).st).toBe('ready');
    w.report(again.host, again.run, a); w.report(again.guest, again.run, b);
    expect(first(w, m.host)).toMatchObject({ st: 'done', how: 'drawn' });
    expect(first(w, m.host).winner).not.toBeNull();
  });
  it('ignores words about a match from a player who is not in it', () => {
    const { w, pages, m } = pair(), other = pages.find(p => p !== m.host && p !== m.guest)!;
    w.report(other, m.run, { winner: 1 }); w.say(other, { t: 'ready', match: 0 });
    w.report(m.host, 999);
    expect(first(w, other).st).toBe('live');
  });
});

describe('a player who is not there', () => {
  it('loses when only the opponent is ready in time, and nobody advances when neither is', () => {
    const w = world(), { pages } = w.started(['A', 'B', 'C', 'D']);
    w.say(pages[0]!, { t: 'ready', match: 0 }); w.say(pages[0]!, { t: 'ready', match: 1 });
    const mine = w.matches(pages[0]!).findIndex(m => m.ready.includes(true)), other = 1 - mine;
    w.pass(TOUR_READY_MS + TOUR_NO_SHOW_MS - 1000);
    expect(w.matches(pages[0]!)[mine]!.st).toBe('ready');
    w.pass(2000);
    const list = w.matches(pages[0]!);
    expect(list[mine]).toMatchObject({ st: 'done', how: 'gone' });
    expect(list[other]).toMatchObject({ st: 'done', winner: null, how: 'gone' });
    // The final has one player only: a free pass, and the tournament ends.
    expect(list[3]).toMatchObject({ st: 'done', winner: list[mine]!.winner });
  });
  it('has the return time from the moment the connection broke, and is as ready as before when back in time', () => {
    const w = world(), { token, pages } = w.started(['A', 'B', 'C', 'D']);
    w.later(1000);
    const away = pages[1]!, seat = away.last('joined')!.seat;
    w.rooms.lost(away);
    const seen = pages[0]!.last('room')!.players[1]!;
    expect(seen.on).toBe(false);
    w.pass(TOUR_RETURN_MS - 2000);
    const back = w.join('B', token, guest('B'), seat);
    expect([back.id, back.end, w.matches(back).length]).toEqual([away.id, undefined, 4]);
    w.rooms.lost(back);
    for (const p of [pages[0]!, pages[2]!, pages[3]!]) for (const match of [0, 1]) w.say(p, { t: 'ready', match });
    w.pass(TOUR_RETURN_MS + 1000);
    const gone = w.matches(pages[0]!).slice(0, 2).filter(m => m.how === 'gone');
    expect(gone).toHaveLength(1);
    expect(gone[0]!.winner).not.toBeNull();
  });
  it('gives the match to the player who stayed, whose device has no result', () => {
    const w = world(), { pages } = w.started(['A', 'B', 'C', 'D']), m = w.play(pages, 0);
    w.rooms.lost(m.guest);
    w.report(m.host, m.run, { end: 'none', winner: null, score: [0, 0], sets: [0, 0] });
    w.pass(TOUR_RETURN_MS - 1000);
    expect(w.matches(pages.find(p => p !== m.host && p !== m.guest)!)[0]!.st).toBe('live');
    w.pass(2000);
    expect(w.matches(m.host)[0]).toMatchObject({ st: 'done', how: 'gone' });
  });
  it('never ends a match only because a tournament connection broke', () => {
    const w = world(), { pages } = w.started(['A', 'B', 'C', 'D']), m = w.play(pages, 0);
    w.rooms.lost(m.guest);
    w.pass(3 * TOUR_RETURN_MS);
    expect(w.matches(pages.find(p => p !== m.host && p !== m.guest)!)[0]!.st).toBe('live');
  });
  it('gives the next opponent a free pass when both players of a match are gone', () => {
    const w = world(), { pages } = w.started(['A', 'B', 'C', 'D']), one = w.play(pages, 0), two = w.play(pages, 1);
    w.rooms.lost(one.host); w.rooms.lost(one.guest);
    w.report(two.host, two.run); w.report(two.guest, two.run);
    w.pass(TOUR_RETURN_MS + 1000);
    const list = w.matches(two.host);
    expect(list[0]).toMatchObject({ st: 'done', winner: null });
    expect(list[3]).toMatchObject({ st: 'done', winner: list[1]!.winner });
  });
  it('gives up for good on leaving: the running match and every later one', () => {
    const w = world(), { pages } = w.started(['A', 'B', 'C', 'D']), one = w.play(pages, 0), two = w.play(pages, 1);
    w.say(one.host, { t: 'leave' });
    expect(one.host.closed).toBe(true);
    expect(w.matches(one.guest)[0]).toMatchObject({ st: 'done', how: 'gone' });
    w.report(two.host, two.run); w.report(two.guest, two.run);
    // The match for third place is lost as well: its place is empty.
    expect(w.matches(one.guest)[2]).toMatchObject({ st: 'done', how: 'gone' });
  });
  it('draws a match about which nobody says anything for a very long time', () => {
    const w = world(), { pages } = w.started(['A', 'B', 'C', 'D']);
    w.play(pages, 0);
    w.pass(11 * 60_000);
    expect(w.matches(pages[0]!)[0]).toMatchObject({ st: 'done', how: 'drawn' });
  });
});

describe('what the review of #2892 found', () => {
  const pair = (options?: Parameters<typeof world>[0]) => { const w = world(options), l = w.started(['A', 'B', 'C', 'D']); return { w, ...l, m: w.play(l.pages, 0) }; };
  const rest = (pages: Page[], m: { host: Page; guest: Page }): Page => pages.find(p => p !== m.host && p !== m.guest)!;
  const seed = (w: ReturnType<typeof world>, p: Page, run: number, n: number | null): void => { w.say(p, { t: 'here', run, seed: n }); };

  it('lets the present player advance when the other stays away, also without Ready', () => {
    const w = world(), { pages } = w.started(['A', 'B', 'C', 'D']);
    w.rooms.lost(pages[1]!);
    w.pass(TOUR_RETURN_MS + 1000);
    const gone = w.matches(pages[0]!).slice(0, 2).filter(r => r.st === 'done');
    expect(gone).toHaveLength(1);
    expect(gone[0]).toMatchObject({ how: 'gone', winner: expect.any(Number) as number });
    expect(gone[0]!.winner).not.toBe(1);
  });
  it('gives a final a winner when one finalist was gone before the pair was formed', () => {
    const w = world(), { pages } = w.started(['A', 'B', 'C', 'D']), one = w.play(pages, 0), two = w.play(pages, 1);
    w.report(one.host, one.run); w.report(one.guest, one.run);
    w.rooms.lost(one.host);
    w.pass(TOUR_RETURN_MS + 5000);
    w.report(two.host, two.run); w.report(two.guest, two.run);
    w.pass(2000);
    expect(w.matches(two.host)[3]).toMatchObject({ st: 'done', how: 'gone', winner: w.matches(two.host)[1]!.winner });
  });
  it('waits for the second of two absent players as long as that one may come back', () => {
    const w = world(), { token, pages } = w.started(['A', 'B', 'C', 'D']);
    const watcher = pages[0]!, tour = newTournament();
    tour.players = pages.map((_, i) => ({ name: String(i) }) as (typeof tour.players)[number]);
    buildTree(tour, watcher.last('bracket')!.seeds);
    const at = tour.order.findIndex(m => typeof m.a === 'number' && typeof m.b === 'number' && m.a !== 0 && m.b !== 0), other = [tour.order[at]!.a!, tour.order[at]!.b!];
    const [x, y] = [pages[other[0]!]!, pages[other[1]!]!], seat = y.last('joined')!.seat;
    w.rooms.lost(x); w.pass(30_000); w.rooms.lost(y); w.pass(TOUR_RETURN_MS - 30_000 + 2000);
    expect(w.matches(watcher)[at]!.st).toBe('ready');
    w.join('Y', token, guest('Y'), seat); w.pass(2000);
    expect(w.matches(watcher)[at]).toMatchObject({ st: 'done', how: 'gone', winner: other[1] });
  });

  it('asks the other device about a report that it left, and waits for the reconnect time', () => {
    const { w, pages, m } = pair();
    seed(w, m.host, m.run, 5); seed(w, m.guest, m.run, 5);
    w.report(m.host, m.run, { end: 'left', winner: 0 });
    expect(m.guest.last('ask')).toEqual({ t: 'ask', run: m.run });
    seed(w, m.guest, m.run, 5);
    w.pass(SILENT_MS + 5000);
    expect(w.matches(rest(pages, m))[0]!.st).toBe('live');
    w.pass(TOUR_RETURN_MS - SILENT_MS - 3000);
    seed(w, m.guest, m.run, 5);
    expect(w.matches(rest(pages, m))[0]).toMatchObject({ st: 'ready', again: true });
  });
  it('takes the report that the other left once that one says nothing any more, or has no match on its page', () => {
    const silent = pair();
    silent.w.report(silent.m.host, silent.m.run, { end: 'left', winner: 0 });
    silent.w.pass(TOUR_RETURN_MS + SILENT_MS + 2000);
    expect(silent.w.matches(silent.m.host)[0]).toMatchObject({ st: 'done', how: 'gone' });
    const reloaded = pair();
    reloaded.w.report(reloaded.m.host, reloaded.m.run, { end: 'left', winner: 0 });
    seed(reloaded.w, reloaded.m.guest, reloaded.m.run, null);
    expect(reloaded.w.matches(reloaded.m.host)[0]).toMatchObject({ st: 'done', how: 'gone' });
  });

  it.each<[string, number | null, number]>([['another seed', 6, 7], ['another end', 5, 8], ['a match the other device never saw', null, 7]])('does not count a log of %s', async (_, theirs, sum) => {
    const { w, pages, m } = pair({ verify: async () => 0 });
    seed(w, m.host, m.run, 5); if (theirs !== null) seed(w, m.guest, m.run, theirs);
    w.report(m.host, m.run); w.pass(SILENT_MS + 1000);
    w.say(m.host, { t: 'log', run: m.run, seed: 5, length: 100, sum, part: 0, of: 1, body: 'ab' });
    await Promise.resolve(); await Promise.resolve();
    expect(w.matches(rest(pages, m))[0]).toMatchObject({ st: 'ready', again: true });
  });

  it('plays again at once when both pages lost the match, and asks a page that comes back', () => {
    const { w, token, pages, m } = pair();
    const back = [m.host, m.guest].map(p => { w.rooms.lost(p); return w.join('X', token, guest('X'), p.last('joined')!.seat); });
    for (const p of back) { expect(p.last('ask')).toEqual({ t: 'ask', run: m.run }); seed(w, p, m.run, null); }
    expect(w.matches(rest(pages, m))[0]).toMatchObject({ st: 'ready', again: true });
  });
  it('gives the match to the player who is there when the other is gone and nobody plays any more', () => {
    const { w, token, m } = pair();
    w.rooms.lost(m.host); w.rooms.lost(m.guest);
    const back = w.join('X', token, guest('X'), m.host.last('joined')!.seat);
    seed(w, back, m.run, null);
    w.pass(TOUR_RETURN_MS + 2000);
    expect(w.matches(back)[0]).toMatchObject({ st: 'done', how: 'gone', winner: expect.any(Number) as number });
  });

  it('gives one device one place, signed in or not', () => {
    const w = world(), { token, host } = w.lobby(['A']);
    const first = w.join('B', token, { account: 'acc', device: 'phone', address: 'x' });
    w.join('B', token, { account: null, device: 'phone', address: 'y' });
    expect(first.end).toBe('moved');
    expect(host.names).toEqual(['A', 'B']);
  });
  it('lets a player who is out of the tournament go to another room, and nobody else', () => {
    const { w, pages, m } = pair(), two = w.play(pages, 1);
    w.report(m.host, m.run); w.report(m.guest, m.run); w.report(two.host, two.run); w.report(two.guest, two.run);
    const next = w.create('N').last('joined')!.token, name = (p: Page): string => 'ABCD'[pages.indexOf(p)]!;
    const third = w.play(pages, 2);
    w.report(third.host, third.run); w.report(third.guest, third.run);
    expect(w.join(name(m.guest), next).end).toBeUndefined();
    expect(m.guest.end).toBe('left');
    expect(w.join(name(m.host), next).end).toBe('limit');
  });
});

describe('what the second review of #2892 found', () => {
  const four = (options?: Parameters<typeof world>[0]) => { const w = world(options), l = w.started(['A', 'B', 'C', 'D']); return { w, ...l }; };
  const nameOf = (pages: Page[], p: Page): string => 'ABCD'[pages.indexOf(p)]!;
  const seatOf = (p: Page): string => p.last('joined')!.seat;
  /** The two players of the first match, found by who may press Ready there; the first one has pressed. */
  const firstPair = (w: ReturnType<typeof world>, pages: Page[]): { a: Page; b: Page; i: number; watcher: Page } => {
    const tour = newTournament();
    tour.players = pages.map((_, i) => ({ name: String(i) }) as (typeof tour.players)[number]);
    buildTree(tour, pages[0]!.last('bracket')!.seeds);
    const m = tour.order[0]!, a = pages[m.a!]!, b = pages[m.b!]!;
    w.say(a, { t: 'ready', match: 0 });
    return { a, b, i: m.a!, watcher: pages.find(p => p !== a && p !== b)! };
  };
  const over = (w: ReturnType<typeof world>, pages: Page[]): void => { for (const i of [0, 1, 2, 3]) { const m = w.play(pages, i); w.report(m.host, m.run); w.report(m.guest, m.run); } };

  it('keeps the finished bracket for ten minutes, also when every page has closed its connection', () => {
    const { w, token, pages } = four(); over(w, pages);
    for (const p of pages) w.rooms.lost(p);
    w.pass(2 * 60_000);
    const back = w.join('A', token, guest('A'), seatOf(pages[0]!));
    expect(back.end).toBeUndefined();
    expect(w.matches(back)[3]).toMatchObject({ st: 'done', how: 'played' });
    w.pass(8 * 60_000);
    expect(w.rooms.size).toBe(0);
  });
  it('gives a finished room away when a new one needs the space', () => {
    const { w, pages } = four(); over(w, pages);
    for (const p of pages) w.rooms.lost(p);
    for (let i = 0; i < TOUR_ROOMS_MAX; i++) expect(w.create(`n${i}`).end).toBeUndefined();
    expect(w.rooms.size).toBe(TOUR_ROOMS_MAX);
    expect(w.create('late').end).toBe('limit');
  });

  it('keeps a pressed Ready over a lost connection, with the full time to come back', () => {
    const { w, token, pages } = four(), { a, i, watcher } = firstPair(w, pages);
    w.pass(TOUR_READY_MS + TOUR_NO_SHOW_MS - 3000);
    w.rooms.lost(a); w.pass(TOUR_RETURN_MS - 5000);
    expect(w.matches(watcher)[0]!.st).toBe('ready');
    w.join('X', token, guest('X'), seatOf(a)); w.pass(2000);
    expect(w.matches(watcher)[0]).toMatchObject({ st: 'done', winner: i, how: 'gone' });
  });
  it('lets the present player advance when the one who was ready does not come back', () => {
    const { w, pages } = four(), { a, b, watcher } = firstPair(w, pages);
    w.pass(TOUR_READY_MS + TOUR_NO_SHOW_MS - 3000);
    w.rooms.lost(a); w.pass(TOUR_RETURN_MS + 2000);
    expect(w.matches(watcher)[0]).toMatchObject({ st: 'done', winner: pages.indexOf(b), how: 'gone' });
  });
  it('starts the match when the ready player is back and the other has pressed meanwhile', () => {
    const { w, token, pages } = four(), { a, b, watcher } = firstPair(w, pages);
    w.rooms.lost(a); w.say(b, { t: 'ready', match: 0 });
    expect(b.last('pair')).toBeUndefined();
    const back = w.join('X', token, guest('X'), seatOf(a));
    expect(back.last('pair')!.run).toBe(b.last('pair')!.run);
    expect(w.matches(watcher)[0]!.st).toBe('live');
  });

  it('asks a winner who was away again for the log', async () => {
    const { w, token, pages } = four({ verify: async () => 0 }), m = w.play(pages, 0), watcher = pages.find(p => p !== m.host && p !== m.guest)!;
    for (const p of [m.host, m.guest]) w.say(p, { t: 'here', run: m.run, seed: 5 });
    w.report(m.host, m.run); w.rooms.lost(m.host);
    w.pass(2 * SILENT_MS + 5000);
    expect(w.matches(watcher)[0]!.st).toBe('live');
    const back = w.join(nameOf(pages, m.host), token, guest('X'), seatOf(m.host)); w.pass(1000);
    expect(back.last('log')).toEqual({ t: 'log', run: m.run });
    w.say(back, { t: 'log', run: m.run, seed: 5, length: 100, sum: 7, part: 0, of: 1, body: 'ab' });
    await Promise.resolve(); await Promise.resolve();
    expect(w.matches(watcher)[0]).toMatchObject({ st: 'done', how: 'played' });
  });

  it('keeps the old place when a new room is refused', () => {
    const w = world(), one = guest('A', 'home');
    w.create('A', 4, one); w.create('B', 4, guest('B', 'home'));
    const c = w.lobby(['C']), mine = w.join('D', c.token, guest('D', 'home'));
    expect(w.create('D', 4, guest('D', 'home')).end).toBe('limit');
    expect(mine.end).toBeUndefined(); expect(c.host.names).toEqual(['C', 'D']);
    expect(w.create('A', 4, one).end).toBeUndefined();   // it replaces the own room
  });

  it('does not draw a long match while its players say that they play', () => {
    const { w, pages } = four(), m = w.play(pages, 0), watcher = pages.find(p => p !== m.host && p !== m.guest)!;
    for (let min = 0; min < 20; min++) {
      const asked = m.host.got.filter(x => x.t === 'ask').length;
      w.pass(60_000);
      if (m.host.got.filter(x => x.t === 'ask').length > asked) w.say(m.host, { t: 'here', run: m.run, seed: 5 });
    }
    expect(w.matches(watcher)[0]!.st).toBe('live');
    for (let min = 0; min < 90; min++) { w.pass(60_000); w.say(m.host, { t: 'here', run: m.run, seed: 5 }); }
    expect(w.matches(watcher)[0]).toMatchObject({ st: 'done', how: 'drawn' });
  });
});

describe('the gold for first place', () => {
  const NAMES = ['A', 'B', 'C', 'D'], account = (n: string): TourWho => ({ account: `acc-${n}`, device: n, address: `ip-${n}` });
  const flush = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
  /** Four players through the whole bracket; the host of every pair wins. Both devices name the seed 100 + run. */
  function cup(answers: (PrizeResult | Error)[], who: (n: string) => TourWho = account, wait?: () => Promise<PrizeResult>) {
    const asked: PrizeClaim[] = [], w = world({ prize: async claim => { asked.push(structuredClone(claim)); if (wait) return wait(); const a = answers.length > 1 ? answers.shift()! : answers[0]!; if (a instanceof Error) throw a; return a; } });
    const host = w.create('A', 4, who('A')), token = host.last('joined')!.token, pages = [host, ...NAMES.slice(1).map(n => w.join(n, token, who(n)))];
    w.say(host, { t: 'start' });
    const play = (match: number) => {
      const m = w.play(pages, match);
      for (const p of [m.host, m.guest]) w.say(p, { t: 'here', run: m.run, seed: 100 + m.run });
      for (const p of [m.host, m.guest]) w.report(p, m.run);
      return m;
    };
    const semis = [play(0), play(1)], order = pages[0]!.last('bracket')!.matches;
    const rest = order.flatMap((m, i) => (m.st === 'ready' ? [i] : [])).map(play), final = rest.at(-1)!;
    const winner = semis.map(m => m.host).find(p => p === final.host)!;
    return { w, token, pages, asked, winner, name: NAMES[pages.indexOf(winner)]!, others: pages.filter(p => p !== winner) };
  }
  const paid = { kind: 'paid', gold: 60 } as const;

  it('goes to the winner only, once, and names the played matches of accounts', async () => {
    const c = cup([paid]);
    c.w.pass(1000); await flush(); c.w.pass(60_000); await flush();
    expect(c.winner.got.filter(m => m.t === 'prize')).toEqual([{ t: 'prize', gold: 60 }]);
    for (const p of c.others) expect(p.last('prize')).toBeUndefined();
    expect(c.asked).toHaveLength(1);
    expect(c.asked[0]).toMatchObject({ winner: `acc-${c.name}` });
    expect(c.asked[0]!.matches).toHaveLength(4);
    for (const m of c.asked[0]!.matches) { expect(m.winner).toBe(0); expect(m.seed).toBeGreaterThan(100); expect(m.host).toMatch(/^acc-/); expect(m.guest).toMatch(/^acc-/); }
  });
  it('asks again while a match is not settled or the store fails, always with the same end, never two at once', async () => {
    const c = cup([{ kind: 'open' }, new Error('store down'), paid]);
    c.w.pass(1000); await flush();
    expect(c.asked).toHaveLength(1);
    for (let i = 0; i < 4; i++) { c.w.pass(10_000); await flush(); }
    expect(c.asked).toHaveLength(3);
    expect(new Set(c.asked.map(a => a.at)).size).toBe(1);
    expect(c.winner.got.filter(m => m.t === 'prize')).toHaveLength(1);
  });
  it('tells a winner who comes back later, without a second booking', async () => {
    const c = cup([paid]);
    c.w.rooms.lost(c.winner); c.w.pass(1000); await flush();
    expect(c.winner.last('prize')).toBeUndefined();
    const back = c.w.join(c.name, c.token, account(c.name));
    expect(back.last('prize')).toEqual({ t: 'prize', gold: 60 });
    expect(c.asked).toHaveLength(1);
  });
  it('reports a failed booking once per room, without a name or an account', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const c = cup([new Error(`no booking for acc-A`)]);
    for (let i = 0; i < 4; i++) { c.w.pass(10_000); await flush(); }
    const lines = log.mock.calls.map(([line]) => String(line));
    log.mockRestore();
    expect(c.asked.length).toBeGreaterThan(2);
    expect(lines).toEqual([JSON.stringify({ event: 'tournament-prize-failed', error: 'Error' })]);
  });
  it('keeps a finished empty room until the answer is final, also when every room is taken', async () => {
    let answer = (_: PrizeResult): void => {};
    const c = cup([paid], account, () => new Promise(r => { answer = r; }));
    c.w.pass(1000);
    for (const p of c.pages) c.w.rooms.lost(p);
    for (let i = 1; i < TOUR_ROOMS_MAX; i++) c.w.create(`R${i}`);
    expect(c.w.create('late').end).toBe('limit');
    answer(paid); await flush();
    expect(c.w.join(c.name, c.token, account(c.name)).last('prize')).toEqual({ t: 'prize', gold: 60 });
  });
  it('says nothing when nothing is booked, and never asks for a guest', async () => {
    const none = cup([{ kind: 'none' }]);
    none.w.pass(30_000); await flush();
    expect([none.asked.length, none.winner.last('prize')]).toEqual([1, undefined]);
    const guests = cup([paid], guest);
    guests.w.pass(30_000); await flush();
    expect([guests.asked.length, guests.winner.last('prize')]).toEqual([0, undefined]);
  });
});
