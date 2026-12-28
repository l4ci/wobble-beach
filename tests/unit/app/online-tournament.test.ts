import { describe, expect, it, vi } from 'vitest';
import { TOUR_RETURN_MS, decodeChallengeRules, encodeChallengeRules, parseTourServerMsg, type TourClientMsg, type TourMatchView, type TourServerMsg } from '@wobble/shared/protocol';
import { createOnlineTournament, CUP_BACK_MS, type CupPlay } from '../../../src/app/online-tournament';
import { SILENT_MS } from '../../../packages/server/src/tournament-rooms';
import { RECONNECT_MS } from '../../../src/config/net';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { SIM_VERSION } from '../../../src/sim/version';

const RULES = { custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 as const }, CODE = encodeChallengeRules(RULES)!;
const look = (name: string) => ({ name, country: 'DE', color: 'orange', ball: 'ball:logo', skin: { id: 'classic', parts: [] } });
const TOKEN = 'room-token-room-token', settings = { places: 4 as const, rules: RULES };
const open: TourMatchView = { st: 'wait', ready: [false, false], left: 0, score: [0, 0], sets: [0, 0], winner: null, how: null, again: false };

function world(names = ['Anna', 'Ben', 'Cem', 'Dan']) {
  let now = 0, passes: (string | null)[] = [];
  const timers: { at: number; run: () => void }[] = [], sockets: FakeSocket[] = [], seats = new Map<string, string>();
  const play: CupPlay = { phase: 'idle', score: [0, 0], sets: [0, 0] };
  class FakeSocket {
    sent: TourClientMsg[] = []; closed = false; private opened = () => {}; private heard: (m: TourServerMsg) => void = () => {}; private ended = () => {};
    send(m: TourClientMsg) { this.sent.push(m); }
    onOpen(cb: () => void) { this.opened = cb; }
    onMessage(cb: (m: TourServerMsg) => void) { this.heard = cb; }
    onClose(cb: () => void) { this.ended = cb; }
    close() { this.closed = true; }
    open() { this.opened(); }
    say(m: TourServerMsg) { this.heard(m); }
    lose() { this.ended(); }
  }
  const match = { taken: vi.fn(() => false), play: vi.fn(() => { play.phase = 'busy'; }), state: () => play, log: vi.fn(() => ({ seed: 7, length: 9, sum: 3, body: 'x'.repeat(20_000) })), quit: vi.fn(() => { play.phase = 'idle'; }) };
  const show = vi.fn(), paid = vi.fn(), watch = vi.fn();
  let knows = false;
  const cup = createOnlineTournament({
    now: () => now, later: (run, ms) => { const t = { at: now + ms, run }; timers.push(t); return t; }, cancel: t => { timers.splice(timers.indexOf(t as never), 1); },
    pass: () => Promise.resolve(passes.length ? passes.shift()! : `pass-${sockets.length}`), connect: () => { const s = new FakeSocket(); sockets.push(s); return s; },
    look: () => look('Anna'), paid, seats: { get: t => seats.get(t) ?? null, set: (t, s) => { if (s) seats.set(t, s); else seats.delete(t); } },
    encodeRules: encodeChallengeRules, decodeRules: decodeChallengeRules, mayOpen: () => knows, match, watch, changed: () => {}, show,
  });
  const settle = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
  const pass = async (ms: number): Promise<void> => {
    now += ms;
    for (const t of [...timers]) if (t.at <= now && timers.includes(t)) { timers.splice(timers.indexOf(t), 1); t.run(); }
    await settle();
  };
  const last = () => sockets.at(-1)!;
  const room = (): TourServerMsg => ({ t: 'room', host: 0, places: 4, rules: CODE, players: names.map((n, id) => ({ id, guest: true, on: true, look: look(n) })) });
  const enter = async (pass?: string): Promise<void> => {
    await settle(); last().open();
    last().say({ t: 'joined', you: 0, seat: 'seat-seat-seat-seat', token: TOKEN, code: 'ABCDEF', ...(pass && { watch: pass }) }); last().say(room());
  };
  /** Semi-finals of the draw 0..3, both ready to play. */
  const bracket = (...over: Partial<TourMatchView>[]): TourServerMsg => ({ t: 'bracket', seeds: names.map((_, i) => i), matches: Array.from({ length: 4 }, (_, i) => ({ ...open, ...(i < 2 ? { st: 'ready' as const, left: 90_000 } : {}), ...over[i] })) });
  return { paid, cup, sockets, last, play, match, show, watch, seats, settle, pass, enter, room, bracket, knows: (on: boolean) => { knows = on; }, refuse: (...p: (string | null)[]) => { passes = p; } };
}

describe('from one room to another', () => {
  const NEXT = 'n'.repeat(22);
  const inRoom = async () => { const w = world(); w.cup.create(settings); await w.enter(); return { w, old: w.last() }; };
  for (const [way, go] of [['join', (w: ReturnType<typeof world>) => { w.cup.join(NEXT); }], ['create', (w: ReturnType<typeof world>) => { w.cup.create(settings); }]] as const) {
    it(`keeps the old room when the server refuses to ${way}, and says why`, async () => {
      const { w, old } = await inRoom(); go(w); await w.settle(); w.last().open();
      expect(old.closed).toBe(false); expect(old.sent.some(m => m.t === 'leave')).toBe(false); expect(w.seats.get(TOKEN)).toBe('seat-seat-seat-seat');
      w.last().say({ t: 'end', reason: 'full' });
      await w.settle(); w.last().open();
      expect(w.last().sent[0]).toMatchObject({ t: 'join', room: TOKEN, seat: 'seat-seat-seat-seat' });
      expect(w.cup.view()).toMatchObject({ page: 'list', reason: 'full', token: TOKEN });
      w.last().say({ t: 'joined', you: 0, seat: 'seat-seat-seat-seat', token: TOKEN, code: 'ABCDEF' }); w.last().say(w.room());
      expect(w.cup.view()).toMatchObject({ phase: 'room', page: 'list', reason: 'full', token: TOKEN });
      expect(old.sent.some(m => m.t === 'leave')).toBe(false); expect(old.closed).toBe(true);
      w.cup.join(TOKEN); expect(w.cup.view()).toMatchObject({ phase: 'room', page: 'room', reason: null });
    });
  }
  it('leaves the old room once the new one took the player', async () => {
    const { w, old } = await inRoom(); w.cup.join(NEXT); await w.settle(); w.last().open();
    w.last().say({ t: 'joined', you: 1, seat: 'next-next-next-next', token: NEXT, code: 'ABCDEG' }); w.last().say(w.room());
    expect(old.sent.at(-1)).toEqual({ t: 'leave' }); expect(old.closed).toBe(true);
    expect(w.seats.has(TOKEN)).toBe(false); expect(w.seats.get(NEXT)).toBe('next-next-next-next');
    expect(w.cup.view()).toMatchObject({ phase: 'room', page: 'room', token: NEXT });
  });
  it('goes back to the old room when the player stops waiting or the new one never answers', async () => {
    const { w } = await inRoom(); w.cup.join(NEXT); await w.settle(); w.cup.leave(); await w.settle(); w.last().open();
    expect(w.last().sent[0]).toMatchObject({ t: 'join', room: TOKEN }); expect(w.seats.has(TOKEN)).toBe(true);
    w.cup.join(NEXT); await w.settle();
    for (let i = 0; i < 3; i++) { w.last().lose(); await w.pass(10_000); }
    w.last().open(); expect(w.last().sent[0]).toMatchObject({ t: 'join', room: TOKEN }); expect(w.cup.view()).toMatchObject({ page: 'list', reason: 'offline' });
    w.last().say({ t: 'joined', you: 0, seat: 'seat-seat-seat-seat', token: TOKEN, code: 'ABCDEF' }); w.last().say(w.room());
    expect(w.cup.view()).toMatchObject({ phase: 'room', page: 'list', reason: null });
  });
  it('drops "not reachable" once the list answers, and keeps why a room refused', async () => {
    for (const [reason, left] of [['offline', null], ['full', 'full']] as const) {
      const { w } = await inRoom(); w.cup.join(NEXT); await w.settle();
      if (reason === 'full') { w.last().open(); w.last().say({ t: 'end', reason }); }
      else for (let i = 0; i < 3; i++) { w.last().lose(); await w.pass(10_000); }
      expect(w.cup.view().reason).toBe(reason); w.cup.answered(); expect(w.cup.view().reason).toBe(left);
    }
    const lost = world(); lost.cup.join(TOKEN); await lost.settle();
    for (let i = 0; i < 3; i++) { lost.last().lose(); await lost.pass(10_000); }
    lost.cup.answered(); expect(lost.cup.view()).toMatchObject({ phase: 'ended', reason: 'offline' });
  });
});

describe('the way into a room', () => {
  it('creates one, keeps its place and shows who is there', async () => {
    const w = world(); w.cup.create(settings);
    expect(w.cup.view().phase).toBe('connecting');
    await w.enter();
    expect(w.last().sent[0]).toMatchObject({ t: 'create', pass: 'pass-0', places: 4, rules: CODE });
    expect(w.cup.view()).toMatchObject({ phase: 'room', linked: true, token: TOKEN });
    expect(w.cup.view().players.map(p => [p.look.name, p.host, p.me])).toEqual([['Anna', true, true], ['Ben', false, false], ['Cem', false, false], ['Dan', false, false]]);
    expect(w.seats.get(TOKEN)).toBe('seat-seat-seat-seat');
  });
  it('comes back to the place this tab held before a reload', async () => {
    const w = world(); w.seats.set(TOKEN, 'old-seat-old-seat'); w.cup.join(TOKEN);
    await w.settle(); w.last().open();
    expect(w.last().sent[0]).toMatchObject({ t: 'join', room: TOKEN, seat: 'old-seat-old-seat' });
  });
  it('says so when the server does not answer three times', async () => {
    const w = world(); w.refuse(null, null, null); w.cup.join(TOKEN);
    await w.pass(0); await w.pass(500); await w.pass(1_000);
    expect(w.cup.view()).toMatchObject({ phase: 'ended', reason: 'offline' });
    w.cup.retry(); await w.enter();
    expect(w.cup.view().phase).toBe('room');
  });
  it('shows why the room is closed to this player', async () => {
    const w = world(); w.cup.join(TOKEN); await w.enter();
    w.last().say({ t: 'end', reason: 'kicked' });
    expect(w.cup.view()).toMatchObject({ phase: 'ended', reason: 'kicked' });
    expect(w.seats.has(TOKEN)).toBe(false);
  });
  it('lets a removed player come back with the token of the same room', async () => {
    const w = world(); w.cup.join(TOKEN); await w.enter();
    w.cup.join(TOKEN); expect(w.cup.view().phase).toBe('room');
    w.last().say({ t: 'end', reason: 'kicked' }); w.cup.join(TOKEN);
    expect(w.cup.view()).toMatchObject({ phase: 'connecting', reason: null, token: TOKEN });
  });
});

describe('a public room and the list (#2892 AC-2)', () => {
  const sent = (w: ReturnType<typeof world>) => w.last().sent.at(-1);
  it('says `open` only when it is true and the server is known to understand it', async () => {
    for (const [knows, open, there] of [[false, true, false], [true, true, true], [true, false, false]] as const) {
      const w = world(); w.knows(knows); w.cup.create({ ...settings, open });
      await w.settle(); w.last().open();
      expect('open' in w.last().sent[0]!, `${knows} ${open}`).toBe(there);
      await w.enter(); w.cup.change({ ...settings, open });
      expect(sent(w)).toEqual({ t: 'settings', places: 4, rules: CODE, ...(there ? { open: true } : {}) });
    }
  });
  it('keeps a public room public in the hands of a host who never saw the list, and lets that host close it', async () => {
    const w = world(); w.cup.join(TOKEN); await w.enter();
    expect(w.cup.view().settings.open).toBeUndefined();
    w.last().say({ ...w.room(), open: true } as TourServerMsg);
    expect(w.cup.view().settings.open).toBe(true);
    w.cup.change({ ...settings, open: true }); expect(sent(w)).toMatchObject({ open: true });
    w.cup.change(settings); expect(sent(w)).not.toHaveProperty('open');
    w.last().say(w.room()); expect(w.cup.view().settings.open).toBeUndefined();
  });
  it('starts at the list, goes to the form and into the room, and back to the list without losing the place', async () => {
    const w = world(); expect(w.cup.view().page).toBe('list');
    w.cup.go('form'); expect(w.cup.view().page).toBe('form');
    w.cup.create(settings); expect(w.cup.view().page).toBe('room');
    await w.enter(); w.cup.go('list');
    expect(w.cup.view()).toMatchObject({ page: 'list', phase: 'room', token: TOKEN });
    w.cup.join(TOKEN); expect(w.cup.view().page).toBe('room');
    expect(w.sockets).toHaveLength(1);
    w.cup.leave(); expect(w.cup.view()).toMatchObject({ page: 'list', phase: 'new' });
  });
  it('comes to the room from the list when the tournament starts or the place is gone, and forgets an end on the way to the list', async () => {
    const w = world(); w.cup.join(TOKEN); await w.enter(); w.cup.go('list');
    w.last().say({ t: 'end', reason: 'kicked' });
    expect(w.cup.view()).toMatchObject({ page: 'room', phase: 'ended' });
    w.cup.go('list'); expect(w.cup.view()).toMatchObject({ page: 'list', phase: 'new', token: null, reason: null });
    w.cup.join(TOKEN); await w.enter(); w.cup.go('list'); w.last().say(w.bracket());
    expect(w.cup.view()).toMatchObject({ page: 'room', phase: 'running' });
    w.cup.go('list'); expect(w.cup.view().page).toBe('room');
  });
});

describe('a lost connection', () => {
  it('asks for the same place again until it is back', async () => {
    const w = world(); w.cup.join(TOKEN); await w.enter(); w.last().say(w.bracket());
    w.last().lose();
    expect(w.cup.view()).toMatchObject({ phase: 'running', linked: false });
    for (let i = 0; i < 6; i++) { w.refuse(null); await w.pass(4_000); }
    expect(w.cup.view().phase).toBe('running');
    await w.pass(4_000); w.last().open();
    expect(w.last().sent[0]).toMatchObject({ t: 'join', room: TOKEN, seat: 'seat-seat-seat-seat' });
  });
  it('takes a new socket when the page shows again after a while, and not after a glance away', async () => {
    const w = world(); w.cup.join(TOKEN); await w.enter();
    w.cup.visible(false); await w.pass(2_000); w.cup.visible(true); await w.settle();
    expect(w.sockets).toHaveLength(1);
    w.cup.visible(false); await w.pass(30_000); w.cup.visible(true); await w.settle();
    expect(w.sockets).toHaveLength(2);
    expect(w.sockets[0]!.closed).toBe(true);
  });
  it('tells a result again that the broken connection may have swallowed', async () => {
    const w = world(); w.cup.join(TOKEN); await w.enter(); w.last().say(w.bracket());
    w.last().say({ t: 'pair', match: 0, run: 5, code: 'ABCD2345', seat: 'x', role: 'host' });
    w.last().lose();
    Object.assign(w.play, { phase: 'ended', score: [15, 9], result: { end: 'over', winner: 0, sum: 3 } }); w.cup.update();
    await w.pass(500); await w.enter();
    expect(w.last().sent).toContainEqual({ t: 'result', run: 5, end: 'over', winner: 0, sum: 3, score: [15, 9], sets: [0, 0] });
  });
});

describe('the bracket', () => {
  it('puts every result into the tree, so later matches know their players', async () => {
    const w = world(); w.cup.join(TOKEN); await w.enter();
    w.last().say(w.bracket({ st: 'done', left: 0, winner: 0, how: 'played', score: [15, 3] }, { st: 'done', left: 0, winner: 3, how: 'gone' }, { st: 'ready', left: 90_000 }, { st: 'ready', left: 90_000 }));
    const { tour, matches } = w.cup.view(), final = tour!.rounds[1]![0]!, at = tour!.order.indexOf(final);
    expect(new Set([final.a, final.b]).size).toBe(2);
    expect(matches[at]!.until).toBe(90_000);
  });
  it('opens once per match that asks for this player', async () => {
    const w = world(); w.cup.join(TOKEN); await w.enter();
    w.last().say(w.bracket()); w.last().say(w.bracket({ ready: [false, true] }));
    expect(w.show).toHaveBeenCalledTimes(1);
  });
});

describe('a match of this player', () => {
  const started = async (role: 'host' | 'guest' = 'host') => {
    const w = world(); w.cup.join(TOKEN); await w.enter(); w.last().say(w.bracket());
    w.last().say({ t: 'pair', match: 0, run: 5, code: 'ABCD2345', seat: 'x', role });
    w.last().sent.length = 0;
    return w;
  };
  it('plays with the rules of the room', async () => {
    const w = await started();
    expect(w.match.play).toHaveBeenCalledWith({ code: 'ABCD2345', seat: 'x', role: 'host', rules: RULES, pays: false });
    expect(w.cup.view().playing).toBe(true);
  });
  it.each([['host', 2], ['guest', 0]] as const)('the %s sends %i messages for two points', async (role, n) => {
    const w = await started(role);
    for (const score of [[0, 0], [0, 0], [1, 0], [1, 0], [1, 1]] as [number, number][]) { w.play.score = score; w.cup.update(); }
    expect(w.last().sent).toHaveLength(n);
  });
  it('reports its end once, hands over the log on request and goes back to the bracket', async () => {
    const w = await started();
    Object.assign(w.play, { phase: 'ended', score: [15, 9], result: { end: 'over', winner: 0, sum: 3 } }); w.cup.update(); w.cup.update();
    expect(w.last().sent).toEqual([{ t: 'result', run: 5, end: 'over', winner: 0, sum: 3, score: [15, 9], sets: [0, 0] }]);
    w.last().say({ t: 'log', run: 5 });
    const parts = w.last().sent.slice(1) as Extract<TourClientMsg, { t: 'log' }>[];
    expect(parts.map(p => [p.part, p.of, p.body.length])).toEqual([[0, 2, 16_384], [1, 2, 3_616]]);
    await w.pass(CUP_BACK_MS);
    expect(w.match.quit).toHaveBeenCalledOnce();
    expect(w.cup.view().playing).toBe(false);
  });
  it('counts leaving as a loss and a failed connection as no result', async () => {
    const left = await started('guest'); left.play.phase = 'idle'; left.cup.update();
    expect(left.last().sent).toMatchObject([{ t: 'result', end: 'left', winner: 0 }]);
    const failed = await started(); failed.play.phase = 'failed'; failed.cup.update();
    expect(failed.last().sent).toMatchObject([{ t: 'result', end: 'none', winner: null }]);
    expect(failed.match.quit).toHaveBeenCalledOnce();
  });
  it('does not break into another match of this page', async () => {
    const w = world(); w.cup.join(TOKEN); await w.enter(); w.last().say(w.bracket()); w.match.taken.mockReturnValue(true);
    w.last().say({ t: 'pair', match: 0, run: 5, code: 'ABCD2345', seat: 'x', role: 'host' });
    expect(w.match.play).not.toHaveBeenCalled();
    expect(w.last().sent.at(-1)).toMatchObject({ t: 'result', end: 'none' });
  });
});

describe('what the review of #2892 found', () => {
  const live = { st: 'live' as const }, pair: TourServerMsg = { t: 'pair', match: 0, run: 3, code: 'ABCD', seat: 'seat-seat-seat-seat', role: 'host' };
  const playing = async () => { const w = world(); w.cup.create(settings); await w.enter(); w.last().say(w.bracket()); w.last().say(pair); w.last().say(w.bracket(live)); return w; };
  const won = (w: Awaited<ReturnType<typeof playing>>): void => { Object.assign(w.play, { phase: 'ended', score: [15, 3], result: { end: 'over', winner: 0, sum: 3 } }); w.cup.update(); };
  const sent = (w: Awaited<ReturnType<typeof playing>>, t: TourClientMsg['t']): TourClientMsg[] => w.last().sent.filter(m => m.t === t);

  it('still has the log when the server asks after its own waiting time, and until the match is settled', async () => {
    const w = await playing(); won(w);
    expect(SILENT_MS).toBeGreaterThan(CUP_BACK_MS);
    await w.pass(CUP_BACK_MS); await w.pass(SILENT_MS + 1000 - CUP_BACK_MS);
    expect(w.match.quit).toHaveBeenCalled();
    w.last().say({ t: 'log', run: 3 });
    expect(sent(w, 'log').length).toBeGreaterThan(1);
    w.last().say(w.bracket({ st: 'done', winner: 0, how: 'played' }));
    const before = sent(w, 'log').length;
    w.last().say({ t: 'log', run: 3 });
    expect(sent(w, 'log')).toHaveLength(before);
  });
  it('gives the reconnect of a match no more time than the server waits for it', () => { expect(TOUR_RETURN_MS).toBeGreaterThanOrEqual(RECONNECT_MS); });
  it('knows that its result waits, which is not a lost page', async () => {
    const w = await playing(); won(w); await w.pass(CUP_BACK_MS);
    expect(w.cup.view()).toMatchObject({ playing: false, told: true });
    w.last().say(w.bracket({ st: 'done', winner: 0, how: 'played' }));
    expect(w.cup.view().told).toBe(false);
  });
  it('lets a running match end when the server does not know the tournament any more, then shows why', async () => {
    const w = await playing();
    w.last().lose(); await w.pass(500); w.last().open(); w.last().say({ t: 'end', reason: 'not-found' });
    expect(w.match.quit).not.toHaveBeenCalled();
    expect(w.cup.view()).toMatchObject({ phase: 'ended', reason: 'not-found', playing: true });
    won(w); w.show.mockClear(); await w.pass(CUP_BACK_MS);
    expect(w.match.quit).toHaveBeenCalledOnce(); expect(w.show).toHaveBeenCalled();
    expect(w.cup.view()).toMatchObject({ phase: 'ended', reason: 'not-found', playing: false });
  });
  it('names the seed of its match once, and answers the question whether it still plays', async () => {
    const w = await playing();
    w.cup.update(); expect(sent(w, 'here')).toEqual([]);
    w.play.seed = 9; w.cup.update(); w.cup.update();
    expect(sent(w, 'here')).toEqual([{ t: 'here', run: 3, seed: 9 }]);
    w.last().say({ t: 'ask', run: 3 }); w.last().say({ t: 'ask', run: 2 });
    expect(sent(w, 'here').slice(1)).toEqual([{ t: 'here', run: 3, seed: 9 }, { t: 'here', run: 2, seed: null }]);
  });
  it('never closes a new match with the timer of an old end board', async () => {
    const w = await playing(); won(w);
    w.play.phase = 'idle'; w.cup.update();   // Back on the end board
    w.play.phase = 'busy'; await w.pass(CUP_BACK_MS + 1000);
    expect(w.match.quit).not.toHaveBeenCalled();
  });
  it('pays only a match of two players with an account', async () => {
    const w = await playing();
    expect(w.match.play).toHaveBeenLastCalledWith(expect.objectContaining({ pays: false }));
  });
  it('shows a player who lost the connection the time to come back', async () => {
    const w = world(); w.cup.create(settings); await w.enter(); w.last().say(w.bracket());
    w.last().lose();
    expect(w.cup.view().matches[0]!.until).toBe(TOUR_RETURN_MS);
  });
  it('goes to another room once it is out of the tournament', async () => {
    const w = await playing();
    w.cup.join('other-room-other-room'); expect(w.cup.view().phase).toBe('running');
    const lost = { st: 'done' as const, winner: 1, how: 'played' as const };
    won(w); await w.pass(CUP_BACK_MS);
    w.last().say(w.bracket(lost, lost, lost)); w.cup.join('other-room-other-room');
    expect(w.cup.view()).toMatchObject({ phase: 'connecting', token: 'other-room-other-room' });
  });
});

describe('watching the matches of the others (#2895)', () => {
  const PASS = 'watch-pass-watch-pass', live = { st: 'live' as const, left: 0 }, done = { st: 'done' as const, left: 0, winner: 0 };
  const watch = (over: object = {}) => [{ match: 1, id: 'm1', sim: SIM_VERSION, full: false, ...over }];
  const waiting = async (list?: object[], pass: string | undefined = PASS) => {
    const w = world(); w.cup.create(settings); await w.enter(pass);
    w.last().say({ ...w.bracket(done, live), ...(list && { watch: list }) } as TourServerMsg);
    return w;
  };
  it('marks the running matches the server names, and opens one with the pass of this player', async () => {
    const w = await waiting(watch());
    expect(w.cup.view().matches.map(m => m.watch)).toEqual([undefined, 'open', undefined, undefined]);
    w.last().say({ t: 'score', match: 1, score: [3, 1], sets: [0, 0] });
    expect(w.cup.view().matches[1]).toMatchObject({ watch: 'open', score: [3, 1] });
    w.cup.watch(1); expect(w.watch.mock.calls).toEqual([['m1', PASS]]);
    w.cup.watch(0); expect(w.watch).toHaveBeenCalledTimes(1);
  });
  it('knows in the waiting room whether the server lets players watch at all', async () => {
    for (const pass of [PASS, undefined]) {
      const w = world(); w.cup.create(settings); await w.enter(pass);
      expect(w.cup.view()).toMatchObject({ phase: 'room', watchable: pass !== undefined });
    }
  });
  it('opens no match without a free place', async () => {
    const w = await waiting(watch({ full: true }));
    expect(w.cup.view().matches[1]!.watch).toBe('full');
    w.cup.watch(1); expect(w.watch).not.toHaveBeenCalled();
  });
  it.each([['of another simulation', watch({ sim: SIM_VERSION + 1 })], ['of a server that names none', undefined]])('offers nothing %s', async (_, list) => {
    const w = await waiting(list);
    expect(w.cup.view().matches.every(m => m.watch === undefined)).toBe(true);
    w.cup.watch(1); expect(w.watch).not.toHaveBeenCalled();
  });
  it('forgets a match whose result is in', async () => {
    const w = await waiting(watch());
    w.last().say(w.bracket(done, { ...done, winner: 2 }));
    expect(w.cup.view().matches[1]!.watch).toBeUndefined();
  });
  it('calls the player back once the next opponent is known, with the full time to press Ready', async () => {
    const w = await waiting(watch()); w.show.mockClear();
    w.last().say(w.bracket(done, { ...done, winner: 2 }, {}, { st: 'ready', left: 90_000 }));
    expect(w.show).toHaveBeenCalledTimes(1);
  });
  const offered = (w: Awaited<ReturnType<typeof waiting>>) => w.cup.view().matches.map(m => m.watch);
  const own = (ready: [boolean, boolean]) => ({ st: 'ready' as const, left: 60_000, ready });
  it.each([[false, 'nobody is ready'], [true, 'the opponent is']] as const)('offers and opens nothing while the own match waits for this player (%s: %s)', async (theirs, _) => {
    const w = world(); w.cup.create(settings); await w.enter(PASS);
    w.last().say({ ...w.bracket(own([false, theirs]), live), watch: watch() } as TourServerMsg);
    expect(offered(w)).toEqual([undefined, undefined, undefined, undefined]);
    w.cup.watch(1); expect(w.watch).not.toHaveBeenCalled();
  });
  it('lets a player who is ready watch until the opponent is ready too, then starts the own match', async () => {
    const w = world(); w.cup.create(settings); await w.enter(PASS);
    w.last().say({ ...w.bracket(own([true, false]), live), watch: watch() } as TourServerMsg);
    expect(offered(w)[1]).toBe('open');
    w.cup.watch(1); expect(w.watch).toHaveBeenCalledTimes(1);
    w.last().say({ t: 'pair', match: 0, run: 1, code: 'ABCD', seat: 's', role: 'host' } as never);
    expect(w.match.play).toHaveBeenCalledTimes(1);
    expect(offered(w), 'not beside the own match').toEqual([undefined, undefined, undefined, undefined]);
    w.cup.watch(1); expect(w.watch).toHaveBeenCalledTimes(1);
  });
  it('calls a player who was ready back when the match asks again', async () => {
    const w = world(); w.cup.create(settings); await w.enter(PASS);
    w.last().say({ ...w.bracket(own([true, false]), live), watch: watch() } as TourServerMsg); w.show.mockClear();
    w.last().say({ ...w.bracket({ ...own([true, true]) }, live), watch: watch() } as TourServerMsg); expect(w.show).not.toHaveBeenCalled();
    w.last().say({ ...w.bracket({ ...own([false, false]), again: true }, live), watch: watch() } as TourServerMsg);
    expect(w.show).toHaveBeenCalledTimes(1);
  });
  it('does not offer the own match to a page that was loaded again during it', async () => {
    const w = world(); w.seats.set(TOKEN, 'old-seat-old-seat'); w.cup.join(TOKEN); await w.enter(PASS);
    w.last().say({ ...w.bracket(live, live), watch: [{ ...watch()[0], match: 0, id: 'own' }, ...watch()] } as TourServerMsg);
    expect(offered(w)).toEqual([undefined, 'open', undefined, undefined]);
    w.cup.watch(0); expect(w.watch).not.toHaveBeenCalled();
  });
});

describe('the gold for first place', () => {
  it('is a whole amount above zero on the wire', () => {
    expect(parseTourServerMsg('{"t":"prize","gold":60}')).toEqual({ t: 'prize', gold: 60 });
    for (const gold of ['0', '-60', '1.5', '"60"', 'null']) expect(parseTourServerMsg(`{"t":"prize","gold":${gold}}`)).toBeNull();
  });
  const done = (winner: number): TourMatchView => ({ ...open, st: 'done', score: [15, 9], sets: [1, 0], winner, how: 'played' });
  /** The page of Anna after the final; accounts everywhere unless `guest`. */
  async function finished(first: number, guest = false) {
    const w = world(); w.cup.create(settings); await w.enter();
    const room = { ...(w.room() as Extract<TourServerMsg, { t: 'room' }>), host: null };
    w.last().say({ ...room, players: room.players.map(p => ({ ...p, guest })) });
    w.last().say({ t: 'bracket', seeds: [0, 1, 2, 3], matches: [done(0), done(2), done(1), done(first)] });
    expect(w.cup.view()).toMatchObject({ phase: 'over', prize: null });
    return w;
  }
  it('comes to the winner after the end, who then reads the new balance', async () => {
    const w = await finished(0);
    expect(w.last().closed).toBe(false);
    w.show.mockClear();
    w.last().say({ t: 'bracket', seeds: [0, 1, 2, 3], matches: [done(0), done(2), done(1), done(0)] });
    expect(w.show).not.toHaveBeenCalled();
    w.last().say({ t: 'prize', gold: 60 });
    expect(w.cup.view()).toMatchObject({ phase: 'over', prize: 60 });
    expect(w.paid).toHaveBeenCalledTimes(1);
    expect(w.last().closed).toBe(true);
  });
  it('keeps no connection open for the others and for a guest', async () => {
    expect((await finished(2)).last().closed).toBe(true);
    expect((await finished(0, true)).last().closed).toBe(true);
  });
  it('leaves the podium alone when the connection of the winner breaks or the room closes', async () => {
    const w = await finished(0), n = w.sockets.length;
    w.last().say({ t: 'end', reason: 'closed' }); w.last().lose();
    await w.pass(60_000);
    expect(w.cup.view()).toMatchObject({ phase: 'over', reason: null, prize: null });
    expect(w.sockets).toHaveLength(n);
  });
  it('stays with the bracket when the same room is opened again', async () => {
    const w = await finished(0), n = w.sockets.length, tour = w.cup.view().tour;
    w.cup.join(TOKEN);
    expect(w.cup.view()).toMatchObject({ phase: 'over', token: TOKEN }); expect(w.cup.view().tour).toBe(tour); expect(w.sockets).toHaveLength(n);
  });
  it('is gone in the next tournament', async () => {
    const w = await finished(0); w.last().say({ t: 'prize', gold: 60 });
    w.cup.create(settings); await w.enter();
    expect(w.cup.view().prize).toBeNull();
  });
});
