import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { weeklyEventAt, type MatchTicket, type WeeklyEventDescriptor } from '@wobble/shared/protocol';
import { createEventSession } from '../../../src/app/online/event-session';
import { createRematch, type AgreedRematch, type EndedMatch } from '../../../src/app/online/rematch';
import { BRACKET, RANKED, UNRATED, type MatchPolicy } from '../../../src/config/match-policy';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import { eventRuleInputs } from '../../../src/config/weekly-event';
import { createFxState } from '../../../src/fx/state';
import { onlineConn } from '../../../src/game/online-conn';
import { createAppState } from '../../../src/game/state';
import type { Channel } from '../../../src/net/channel';
import { guestHandshake, hostHandshake } from '../../../src/net/connection';
import { bufferHello } from '../../../src/net/hello-inbox';
import type { Cosmetics, NetMsg } from '../../../src/net/protocol';
import type { PeerLink } from '../../../src/net/webrtc';
import { seededRng } from '../../../src/sim/rng';
import { fakeLink, handChannel } from '../net/fake-channel';
import { fakeSignaling, type FakeSignaling } from '../net/fake-webrtc';

const RULES: RuleInputs = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } };
const WEEK = weeklyEventAt(1767571200000), NEXT = weeklyEventAt(WEEK.endsAt);
const look = (name: string): Cosmetics => ({ name, color: 'Orange', ball: 'ball:logo', country: 'XX', level: null, skin: { id: 'bumps', parts: [] } });
const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

interface Setup {
  channel?: Channel; policy?: MatchPolicy; event?: WeeklyEventDescriptor; build?: string; rules?: RuleInputs;
  /** The server's answer to the host's ask for a ticket; absent: no ticket is asked for. */
  ticket?: Promise<MatchTicket | null>;
  /** The match was taken up after a reload: the connection view never got to `found`. */
  returned?: boolean;
  /** Server time when the match is over. */
  serverTime?: number;
}
/** One player after a match, with the real connection view, handshake and event session; the channel and the sockets are fakes. */
function player(role: 'host' | 'guest', { channel = handChannel(), policy = UNRATED, event, build = 'b', rules = RULES, ticket, returned = false, serverTime = WEEK.startsAt + 1000 }: Setup = {}) {
  const app = createAppState({ createFxState, rng: seededRng(1) }), { conn } = app.session.online, ops = onlineConn(app);
  ops.apply(role === 'host' ? { type: 'hosting', policy } : { type: 'joining', code: 'ABCD', policy });
  ops.apply({ type: 'connecting' }); if (!returned) ops.apply({ type: 'found' });
  const began: AgreedRematch[] = [], order: string[] = [], room = fakeSignaling(), probes: FakeSignaling[] = [];
  const started = Date.now();
  const events = createEventSession({ connect: () => { const s = fakeSignaling(); probes.push(s); return s; }, now: () => Date.now() - started, wallNow: () => 0 });
  events.adopt(serverTime);
  const attempt = events.fresh();
  if (event) attempt.setRoom(event);
  const inbox = role === 'guest' ? bufferHello(channel) : null;
  const signal = { playlist: null as WeeklyEventDescriptor | null, socket: room as FakeSignaling | null, announce: () => { order.push('announce'); } };
  const rematch = createRematch({
    conn: ops, view: conn, events,
    signal: () => ({ session: { current: () => signal.socket, get playlist() { return signal.playlist; } }, announce: () => { signal.announce(); } }),
    freeLink: () => { order.push('freeLink'); },
    ticket: () => { if (!ticket) return null; order.push('ticket'); return ticket; },
    hostShake: (l, r, t, e) => { order.push('hello'); return hostHandshake({ channel: l.channel, build, rules: r, seed: t?.seed ?? 7, daytime: 'noon', seasons: [], cosmetics: look('Host'), now: () => Date.now(), playlist: e, ...(t ? { ticket: t.id } : {}) }); },
    guestShake: (_, r, e) => guestHandshake({ channel: inbox!.channel, build, cosmetics: look('Guest'), expectRules: r, expectPlaylist: e }),
    begin: agreed => { if (agreed.role === 'host') agreed.shake.start(); rematch.began(); began.push(agreed); },
  }, attempt);
  const ended: EndedMatch = { link: { channel } as PeerLink, rules, event: event ?? null };
  return {
    conn, began, order, attempt, room, probes, signal, rematch, channel,
    ask: (chose?: WeeklyEventDescriptor) => { rematch.ask(ended, chose); },
    /** The server says which event runs, on the socket opened for the question. */
    eventIs: async (e: WeeklyEventDescriptor, at = e.startsAt + 1000) => { probes.at(-1)!.emit({ t: 'event-info', playlist: e, serverTime: at }); await flush(); },
    roomIs: async (e: WeeklyEventDescriptor, at = e.startsAt + 1000) => { room.emit({ t: 'playlist', playlist: e, serverTime: at }); await flush(); },
  };
}
type Hand = ReturnType<typeof handChannel>;
/** One player whose opponent is the test. */
function alone(role: 'host' | 'guest', setup: Setup = {}) {
  const channel: Hand = handChannel(), p = player(role, { ...setup, channel });
  const hello = (rules = RULES, playlist?: WeeklyEventDescriptor): NetMsg => ({ t: 'hello', build: 'b', rules, seed: 7, daytime: 'noon', seasons: [], cosmetics: look('Host'), ...(playlist ? { playlist } : {}) });
  return {
    ...p, sent: () => channel.sent.map(m => m.t), messages: channel.sent, hello,
    hear: async (...msgs: NetMsg[]) => { for (const m of msgs) channel.deliver(m); await flush(); },
    /** The guest's whole answer to a hello. */
    answer: async () => { channel.deliver({ t: 'welcome', cosmetics: look('Guest') }); for (let n = 0; n < 5; n++) channel.deliver({ t: 'pong', n }); await flush(); },
  };
}
/** Both players over one link. */
function pair(setup: Setup = {}) {
  const link = fakeLink({ seed: 3, jitter: 0 });
  const host = player('host', { ...setup, channel: link.ends[0] }), guest = player('guest', { ...setup, channel: link.ends[1] });
  return { host, guest, run: async (ms = 6_000) => { for (let t = 0; t < ms; t += 100) { await vi.advanceTimersByTimeAsync(100); link.advance(); } } };
}
const START: NetMsg = { t: 'start', delay: 3, maxPredictionTicks: 8 };

describe('both ask', () => {
  it.each([['host', 'guest'], ['guest', 'host']] as const)('the %s asks first, and nothing starts before the %s asks too', async (first, second) => {
    const p = pair();
    p[first].ask(); await p.run();
    expect(p[first].conn.rematch.mine).toBe(true);
    expect([p.host.began, p.guest.began]).toEqual([[], []]);
    p[second].ask(); await p.run();
    expect([p.host.began, p.guest.began]).toEqual([[expect.objectContaining({ role: 'host' })], [expect.objectContaining({ role: 'guest' })]]);
    expect(p.guest.began[0]!.result).toEqual(p.host.began[0]!.result);
    expect([p.host.conn.rematch.mine, p.guest.conn.rematch.mine]).toEqual([false, false]);
  });

  it('one rematch follows another: the old handshake hears nothing of the next one', async () => {
    const p = pair();
    for (let n = 1; n <= 3; n++) {
      p.host.ask(); p.guest.ask(); await p.run();
      expect([p.host.began.length, p.guest.began.length]).toEqual([n, n]);
    }
  });

  it('sends exactly hello, pings and start as host, and welcome and pongs as guest', async () => {
    const host = alone('host'), guest = alone('guest');
    host.ask(); await host.answer();
    expect(host.sent()).toEqual(['hello', 'ping', 'ping', 'ping', 'ping', 'ping', 'start']);
    guest.ask(); await guest.hear(guest.hello()); await guest.hear({ t: 'ping', n: 0 }, START);
    expect(guest.sent()).toEqual(['welcome', 'pong']);
    expect(guest.began).toHaveLength(1);
  });

  it('a second press changes nothing, and the link is free before the hello goes out', () => {
    const t = alone('host'); t.ask(); t.ask();
    expect(t.order).toEqual(['freeLink', 'hello']); expect(t.sent()).toEqual(['hello']);
  });

  it.each([['ranked', RANKED], ['tournament', BRACKET]] as const)('a %s match has no rematch', (_, policy) => {
    const t = alone('host', { policy }); t.ask();
    expect([t.conn.rematch.mine, t.order, t.sent()]).toEqual([false, [], []]);
  });
});

describe('one leaves, or the connection ends', () => {
  it('the one who asked leaves: late answers do nothing', async () => {
    const host = alone('host'), guest = alone('guest');
    host.ask(); guest.ask();
    host.rematch.release(); guest.rematch.release();
    await host.answer(); await guest.hear(guest.hello(), START);
    expect([host.sent(), guest.sent()]).toEqual([['hello'], []]);
    expect([host.began, guest.began]).toEqual([[], []]);
  });

  it('the end of the connection says nothing about the rematch; the wish of the other side stands without an answer', async () => {
    const p = pair();
    p.guest.ask(); p.host.rematch.release(); await p.run(60_000);
    expect(p.guest.conn).toMatchObject({ phase: 'found', error: null, rematch: { mine: true } });
    expect(p.guest.began).toEqual([]);
  });

  it.each(['host', 'guest'] as const)('a refused handshake shows its error to the %s and stands until the attempt ends', async role => {
    const t = alone(role); t.ask();
    await t.hear({ t: 'reject', reason: 'version' });
    expect(t.conn).toMatchObject({ error: 'version', rematch: { mine: true } });
    const sent = t.sent().length; t.ask();
    expect(t.sent()).toHaveLength(sent);
  });

  it('a guest refuses other rules than those of the ended match', async () => {
    const t = alone('guest'); t.ask();
    await t.hear(t.hello({ ...RULES, turbo: true }));
    expect(t.messages).toEqual([{ t: 'reject', reason: 'invalid' }]);
    expect(t.conn.error).not.toBeNull(); expect(t.began).toEqual([]);
  });
});

describe('after a reload', () => {
  it('both ask and play', async () => {
    const p = pair({ returned: true });
    p.host.ask(); p.guest.ask(); await p.run();
    expect([p.host.began.length, p.guest.began.length]).toEqual([1, 1]);
  });
  it('the view shows no wish, so the player can ask again; only the last wish counts', async () => {
    const t = alone('host', { returned: true }); t.ask(); t.ask();
    expect([t.conn.rematch.mine, t.sent()]).toEqual([false, ['hello', 'hello']]);
    await t.answer();
    expect([t.sent().filter(x => x === 'start'), t.began.length]).toEqual([['start'], 1]);
  });
});

describe('the ticket', () => {
  const ticket = { id: 'T2', seed: 702 } as MatchTicket;
  it('comes before the hello, which carries its seed and id', async () => {
    const t = alone('host', { ticket: Promise.resolve(ticket) }); t.ask();
    expect(t.sent()).toEqual([]);
    await flush();
    expect(t.messages[0]).toMatchObject({ t: 'hello', seed: 702, ticket: 'T2' });
  });
  it('a ticket that comes after the player left sends no hello', async () => {
    let give!: (t: MatchTicket | null) => void;
    const t = alone('host', { ticket: new Promise(resolve => { give = resolve; }) }); t.ask();
    t.rematch.release(); give(ticket); await flush();
    expect(t.sent()).toEqual([]);
  });
});

describe('in a weekly event', () => {
  const late = { event: WEEK, serverTime: WEEK.endsAt - 1000 };

  it('asks the server first, and plays the rules of the event', async () => {
    const t = alone('host', { event: WEEK }); t.ask();
    expect([t.probes[0]!.sent, t.sent()]).toEqual([[{ t: 'event-info' }], []]);
    await t.eventIs(WEEK);
    expect(t.messages).toEqual([expect.objectContaining({ t: 'hello', playlist: WEEK, rules: eventRuleInputs(WEEK, 'online') })]);
    expect([t.order, t.room.sent]).toEqual([['freeLink', 'hello'], []]);
  });

  it.each(['host', 'guest'] as const)('time runs out: the wish of the %s ends, late answers do nothing, and the new event can be chosen', async role => {
    const t = alone(role, late); t.ask(); await t.eventIs(WEEK, late.serverTime);
    await vi.advanceTimersByTimeAsync(999);
    expect(t.conn.rematch.mine).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.conn).toMatchObject({ error: null, rematch: { mine: false } });
    const sent = t.sent();
    if (role === 'host') await t.answer(); else await t.hear(t.hello(eventRuleInputs(WEEK, 'online'), WEEK), START);
    expect([t.sent(), t.began]).toEqual([sent, []]);
    t.ask(NEXT);
    expect(t.conn.rematch.mine).toBe(true); expect(t.probes).toHaveLength(2);
  });

  it('time runs out before the server answers: its answer sends no hello', async () => {
    const t = alone('host', late); t.ask(); await vi.advanceTimersByTimeAsync(1000);
    await t.eventIs(NEXT);
    expect([t.conn.error, t.conn.rematch.mine, t.sent()]).toEqual([null, false, []]);
  });

  it('a question to the server that fails after the wish ran out says nothing about the next wish', async () => {
    const t = alone('guest', late); t.ask(); await vi.advanceTimersByTimeAsync(1000);
    t.ask(NEXT); await vi.advanceTimersByTimeAsync(4500);   // the first question ends after 5 seconds, the second has 500 ms left
    expect(t.probes.map(s => s.closeCalled)).toEqual([true, false]);
    expect(t.conn).toMatchObject({ error: null, rematch: { mine: true } });
  });

  it('time runs out after a failure: the error goes too', async () => {
    const t = alone('host', late); t.ask(); t.signal.socket = null; await t.eventIs(WEEK, late.serverTime);
    expect(t.conn.error).toBe('event-unavailable');
    await vi.advanceTimersByTimeAsync(1000);
    expect(t.conn).toMatchObject({ error: null, rematch: { mine: false } });
  });

  it.each([['host', [{ t: 'playlist', playlist: NEXT }]], ['guest', []]] as const)('the next event renews the room first, as %s', async (role, sent) => {
    const t = alone(role, { event: WEEK, serverTime: NEXT.startsAt + 1000 }); t.ask(NEXT);
    await t.eventIs(NEXT);
    expect([t.order, t.room.sent, t.sent()]).toEqual([['freeLink', 'announce'], sent, []]);
    await t.roomIs(NEXT);
    if (role === 'host') await t.answer(); else await t.hear(t.hello(eventRuleInputs(NEXT, 'online'), NEXT), START);
    expect(t.began).toHaveLength(1); expect(t.began[0]!.result.playlist).toMatchObject({ weekId: NEXT.weekId, eventId: NEXT.eventId });
  });

  it('a room that the socket already knows as renewed is not asked for again', async () => {
    const t = alone('guest', { event: WEEK, serverTime: NEXT.startsAt + 1000 }); t.signal.playlist = NEXT; t.ask(NEXT);
    await t.eventIs(NEXT); await t.hear(t.hello(eventRuleInputs(NEXT, 'online'), NEXT));
    expect([t.order, t.sent()]).toEqual([['freeLink'], ['welcome']]);
  });

  it.each(['the announcement', 'the renewed room', 'the handshake'] as const)('an error in %s shows as a failure of the wish', async at => {
    const t = alone('guest', { event: WEEK, serverTime: NEXT.startsAt + 1000 }), broken = () => { throw new Error('broken'); };
    if (at === 'the announcement') t.signal.announce = broken;
    if (at === 'the renewed room') t.attempt.setRoom = broken;
    if (at === 'the handshake') t.channel.onMessage = broken;
    t.rematch.ask({ link: { channel: t.channel } as PeerLink, rules: RULES, event: WEEK }, NEXT);
    await t.eventIs(NEXT); await t.roomIs(NEXT);
    expect(t.conn).toMatchObject({ error: 'other', rematch: { mine: true } });
  });

  it('refuses an event that is over, one the server no longer runs, and one chosen outside an event', async () => {
    const over = alone('host', { event: WEEK, serverTime: NEXT.startsAt + 1000 }); over.ask();
    expect([over.conn.error, over.probes]).toEqual(['event-expired', []]);
    const moved = alone('host', { event: WEEK }); moved.ask(); await moved.eventIs(NEXT);
    expect(moved.conn.error).toBe('event-expired');
    const plain = alone('host'); plain.ask(WEEK);
    expect(plain.conn.error).toBe('event-unavailable');
    for (const t of [over, moved, plain]) expect(t.sent()).toEqual([]);
  });
});
