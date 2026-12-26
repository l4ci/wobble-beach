import { describe, expect, it, vi } from 'vitest';
import { decodeChallengeRules, encodeChallengeRules, type TourClientMsg, type TourMatchView, type TourServerMsg } from '@wobble/shared/protocol';
import { createOnlineTournament, CUP_BACK_MS, type CupPlay } from '../../../src/app/online-tournament';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';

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
  const show = vi.fn();
  const cup = createOnlineTournament({
    now: () => now, later: (run, ms) => { const t = { at: now + ms, run }; timers.push(t); return t; }, cancel: t => { timers.splice(timers.indexOf(t as never), 1); },
    pass: () => Promise.resolve(passes.length ? passes.shift()! : `pass-${sockets.length}`), connect: () => { const s = new FakeSocket(); sockets.push(s); return s; },
    look: () => look('Anna'), seats: { get: t => seats.get(t) ?? null, set: (t, s) => { if (s) seats.set(t, s); else seats.delete(t); } },
    encodeRules: encodeChallengeRules, decodeRules: decodeChallengeRules, match, changed: () => {}, show,
  });
  const settle = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
  const pass = async (ms: number): Promise<void> => {
    now += ms;
    for (const t of [...timers]) if (t.at <= now && timers.includes(t)) { timers.splice(timers.indexOf(t), 1); t.run(); }
    await settle();
  };
  const last = () => sockets.at(-1)!;
  const room = (): TourServerMsg => ({ t: 'room', host: 0, places: 4, rules: CODE, players: names.map((n, id) => ({ id, guest: true, on: true, look: look(n) })) });
  const enter = async (): Promise<void> => {
    await settle(); last().open();
    last().say({ t: 'joined', you: 0, seat: 'seat-seat-seat-seat', token: TOKEN, code: 'ABCDEF' }); last().say(room());
  };
  /** Semi-finals of the draw 0..3, both ready to play. */
  const bracket = (...over: Partial<TourMatchView>[]): TourServerMsg => ({ t: 'bracket', seeds: names.map((_, i) => i), matches: Array.from({ length: 4 }, (_, i) => ({ ...open, ...(i < 2 ? { st: 'ready' as const, left: 90_000 } : {}), ...over[i] })) });
  return { cup, sockets, last, play, match, show, seats, settle, pass, enter, room, bracket, refuse: (...p: (string | null)[]) => { passes = p; } };
}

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
    expect(w.match.play).toHaveBeenCalledWith({ code: 'ABCD2345', seat: 'x', role: 'host', rules: RULES });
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
