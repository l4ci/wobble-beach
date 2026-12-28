import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { weekendBonusAt } from '@wobble/shared';
import { weeklyEventAt, type MatchTicket } from '@wobble/shared/protocol';
import { createFxState } from '../../../src/fx/state';
import { createOnlineService } from '../../../src/app/online-service';
import type { Reply, TicketClient } from '../../../src/app/online/match-ticket';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { onlineMatch } from '../../../src/game/online-match';
import { newGame, ruleInputs } from '../../../src/game/session';
import { createSettlement } from '../../../src/app/settlement';
import { newProfileStats } from '../../../src/profile/model';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { normProfile } from '../../../src/storage/profile-codec';
import { economyPortOf } from './support/economy-port';
import { createAppState, type AppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import type { NetMsg } from '../../../src/net/protocol';
import type { ConnectOptions, PeerLink } from '../../../src/net/webrtc';
import { fakeSignaling, type FakeSignaling } from '../net/fake-webrtc';
import { handChannel } from '../net/fake-channel';
import type { createMatchSeat } from '../../../src/app/online/match-ticket';
import { marks } from './ticket-reply';

// Every seat the service creates, with the deps it got: a test can play the seat's end without running the sim to frames.
const seats = vi.hoisted(() => [] as Parameters<typeof createMatchSeat>[0][]);
const made = vi.hoisted(() => [] as ReturnType<typeof createMatchSeat>[]);
vi.mock('../../../src/app/online/match-ticket', async load => {
  const real = await load<typeof import('../../../src/app/online/match-ticket')>();
  return { ...real, createMatchSeat: (d: Parameters<typeof createMatchSeat>[0]) => { seats.push(d); const seat = real.createMatchSeat(d); made.push(seat); return seat; } };
});

// #1329: online matches take a server ticket (seat 0 issues, seat 1 joins) before the handshake; without the routes
// (`MATCH_VERIFY` off: 404) or a signed-in account, the handshake is exactly the one from before.

const RULES = { mode: 'online' as const, turbo: false, setsMode: 1 as const, custom: { ...CUSTOM_DEFAULT } };
const DECLARED = { loadout: { skin: 'plain', parts: [], color: 'Blau', ball: 'standard' }, questPeriod: { daily: '2026-11-21', weekly: '2026-11-16' } };
const ticket = (side: 0 | 1, seed = 777, id = 'T1'): MatchTicket => ({ id, side, mode: 'online', seed, rules: { ...RULES, custom: { ...RULES.custom }, level: 1 }, initialFrame: 0, version: 'v', expiresAt: 0, declared: DECLARED });
const ok = <T>(body: T, status = 200): Reply<T> => ({ ok: true, status, body });
const refused = (status: number, error: string | null = null): Reply<never> => ({ ok: false, status, error, reason: null, retryAfterMs: null });
const HOST_COSMETICS = { name: 'Hal', color: 'Blau', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo' as const, country: 'XX', level: null };

function fakeTickets(over: Partial<TicketClient> = {}) {
  return {
    usable: vi.fn(() => true),
    issue: vi.fn(() => Promise.resolve(ok(ticket(0), 201))),
    join: vi.fn(() => Promise.resolve(ok(ticket(1)))),
    rankedPass: vi.fn(() => Promise.resolve(ok({ pass: 'PASS1', expiresAt: 0 }, 201))),
    checkpoint: vi.fn(() => Promise.resolve(ok(null, 204))),
    submit: vi.fn(() => Promise.resolve(ok({ status: 'pending' as const }, 202))),
    status: vi.fn(() => Promise.resolve(ok({ status: 'open' as const, verdict: { status: 'pending' as const } }))),
    ...marks(), register: vi.fn(() => Promise.resolve(ok({ status: 'booked' as const }))),
    bracket: vi.fn(() => Promise.resolve(ok({ bracketId: 'br-1', format: 'single' as const, players: 4 }))),
    publicId: vi.fn(() => Promise.resolve(ok({ confirmed: true }))),
    ...over,
  } satisfies TicketClient;
}

function fakeLink() {
  const cbs: Array<() => void> = [];
  const channel = handChannel();
  return {
    channel, close: vi.fn(() => { for (const cb of cbs.splice(0)) cb(); }),
    onClose(cb: () => void) { cbs.push(cb); return () => {}; },
    pairType: (): Promise<'host'> => Promise.resolve('host'),
    path: async () => ({ kind: 'lan' as const, transport: 'udp' as const }),
    onWeak: () => () => {}, heard: Promise.resolve(), silentMs: () => 0, remoteFingerprint: 'sha-256 PEER',
    drop() { for (const cb of cbs.splice(0)) cb(); },
  };
}

function setup(tickets: TicketClient | undefined, extra: Pick<Parameters<typeof createOnlineService>[0], 'account' | 'unsent' | 'ticketPlayed'> = {}) {
  const attempts: { opts: ConnectOptions; resolve(l: PeerLink): void }[] = [];
  const sockets: FakeSignaling[] = [];
  const app: AppState = createAppState({ createFxState, rng: seededRng(1) });
  const log = { info: vi.fn(), warn: vi.fn() };
  const svc = createOnlineService({
    app, signalUrl: 'ws://x', build: () => 'b', now: () => Date.now(), rng: seededRng(2),
    openMatch() {}, changed() {}, download() {}, startBot() {}, notify() {}, tickets, log, ...extra,
    net: {
      connectSignaling: () => { const s = fakeSignaling(); sockets.push(s); return s; },
      connectPeer: opts => new Promise<PeerLink>(resolve => { attempts.push({ opts, resolve }); }),
    },
  });
  return { app, svc, attempts, sockets, log };
}
const flush = () => vi.advanceTimersByTimeAsync(0);
const helloOf = (link: ReturnType<typeof fakeLink>) => link.channel.sent.find(m => m.t === 'hello') as Extract<NetMsg, { t: 'hello' }> | undefined;

async function hostLinked(t: ReturnType<typeof setup>) {
  t.svc.host(RULES);
  t.attempts.at(-1)!.opts.onRoom!('ABCD');
  const link = fakeLink();
  t.attempts.at(-1)!.resolve(link);
  await flush();
  return link;
}

async function guestHello(t: ReturnType<typeof setup>, hello: Record<string, unknown> = {}) {
  t.svc.join('ABCD');
  t.sockets.at(-1)!.emit({ t: 'joined', code: 'ABCD', role: 'guest' });
  const link = fakeLink();
  t.attempts.at(-1)!.resolve(link);
  await flush();
  link.channel.deliver({ t: 'hello', build: 'b', rules: RULES, seed: 777, daytime: 'dusk', seasons: [], cosmetics: HOST_COSMETICS, ...hello } as NetMsg);
  await flush();
  return link;
}

beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true })); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('host: the ticket comes before hello', () => {
  it('a signed-in host issues an online ticket and plays with its seed; hello names the ticket', async () => {
    const tickets = fakeTickets(), t = setup(tickets);
    const link = await hostLinked(t);
    expect(tickets.issue).toHaveBeenCalledTimes(1);
    expect(vi.mocked(tickets.issue).mock.calls[0]![0]).toMatchObject({ mode: 'online', rules: { mode: 'online', turbo: false, setsMode: 1, custom: RULES.custom } });
    expect(helloOf(link)).toMatchObject({ seed: 777, ticket: 'T1' });
  });

  it('MATCH_VERIFY off (404): hello as before, no ticket key, seed from the rng; asked again only after 10 minutes', async () => {
    const tickets = fakeTickets({ issue: vi.fn(() => Promise.resolve(refused(404, 'not-found'))) }), t = setup(tickets);
    const first = helloOf(await hostLinked(t));
    expect(first).toBeDefined();
    expect(first).not.toHaveProperty('ticket');
    expect(first!.seed).not.toBe(777);
    helloOf(await hostLinked(t));
    expect(tickets.issue).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    await hostLinked(t);
    expect(tickets.issue).toHaveBeenCalledTimes(2);
  });

  it('#1599 AC-1: an issue that does not answer is aborted at its deadline; hello goes out without a ticket', async () => {
    const signals: AbortSignal[] = [];
    const tickets = fakeTickets({ issue: vi.fn((_req: unknown, o?: { signal?: AbortSignal }) => { if (o?.signal) signals.push(o.signal); return new Promise<Reply<MatchTicket>>(() => {}); }) }), t = setup(tickets);
    const link = await hostLinked(t);
    expect(signals).toHaveLength(1);
    expect(signals[0]!.aborted).toBe(false);
    expect(helloOf(link)).toBeUndefined();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(signals[0]!.aborted).toBe(true);
    expect(helloOf(link)).toBeDefined();
    expect(helloOf(link)).not.toHaveProperty('ticket');
  });

  it('a signed-out host never asks: hello as before', async () => {
    const tickets = fakeTickets({ usable: vi.fn(() => false) }), t = setup(tickets);
    const hello = helloOf(await hostLinked(t));
    expect(tickets.issue).not.toHaveBeenCalled();
    expect(hello).not.toHaveProperty('ticket');
  });

  it('an issue refusal (too many open tickets) makes the match unverified, never fails it', async () => {
    const tickets = fakeTickets({ issue: vi.fn(() => Promise.resolve(refused(429, 'too-many-tickets'))) }), t = setup(tickets);
    const hello = helloOf(await hostLinked(t));
    expect(hello).toBeDefined();
    expect(hello).not.toHaveProperty('ticket');
    expect(t.app.session.online.conn.error).toBeFalsy();
  });
});

describe('rematch', () => {
  it('a rematch is a new match on a new ticket', async () => {
    let n = 0;
    const tickets = fakeTickets({ issue: vi.fn(() => Promise.resolve(ok({ ...ticket(0, 700 + ++n, `T${n}`), weekendFactor: n === 1 ? 2 : 1 }, 201))) }), t = setup(tickets);
    t.app.session.profile = { id: 'p1' } as never;
    const link = await hostLinked(t);
    const hello = helloOf(link)!;
    link.channel.deliver({ t: 'welcome', cosmetics: hello.cosmetics });
    for (let i = 0; i < 5; i++) link.channel.deliver({ t: 'pong', n: i });
    await flush();
    t.svc.start();
    expect(t.app.session.online.seed).toBe(701);
    expect(t.app.session.weekendFactor).toBe(2);
    link.channel.deliver({ t: 'leave', match: 701 });
    expect(t.app.session.online.phase).toBe('ended');
    const before = link.channel.sent.length;
    t.svc.rematch();
    await flush();
    // Both matches are booked for the profile that plays (#2886).
    expect(vi.mocked(tickets.issue).mock.calls).toEqual([[expect.objectContaining({ profileId: 'p1' }), expect.anything()], [expect.objectContaining({ profileId: 'p1' }), expect.anything()]]);
    const rematchHello = link.channel.sent.slice(before).find(m => m.t === 'hello')!;
    expect(rematchHello).toMatchObject({ seed: 702, ticket: 'T2' });
    link.channel.deliver({ t: 'welcome', cosmetics: hello.cosmetics });
    for (let i = 0; i < 5; i++) link.channel.deliver({ t: 'pong', n: i });
    await flush();
    t.svc.start();
    expect(t.app.session.online.seed).toBe(702);
    expect(t.app.session.weekendFactor).toBe(1);
  });
});

describe('guest: joins before welcome', () => {
  it('pins the joined ticket factor against the device clock through the match and rematch', async () => {
    vi.setSystemTime(new Date('2026-11-30T00:00:01Z'));
    let factor = 2;
    const tickets = fakeTickets({ join: vi.fn(() => Promise.resolve(ok({ ...ticket(1), weekendFactor: factor }))) });
    const t = setup(tickets);
    const link = await guestHello(t, { ticket: 'T1' });
    link.channel.deliver({ t: 'start', maxPredictionTicks: 8, delay: 3 });
    await flush();
    expect(t.app.session.weekendFactor).toBe(2);
    factor = 1;
    vi.setSystemTime(new Date('2026-12-05T00:00:01Z'));
    expect(t.app.session.weekendFactor).toBe(2);
    link.channel.deliver({ t: 'leave', match: 777 });
    t.svc.rematch();
    link.channel.deliver({ t: 'hello', build: 'b', rules: RULES, seed: 777, daytime: 'dusk', seasons: [], cosmetics: HOST_COSMETICS, ticket: 'T1' } as NetMsg);
    await flush();
    link.channel.deliver({ t: 'start', maxPredictionTicks: 8, delay: 3 });
    await flush();
    expect(t.app.session.weekendFactor).toBe(1);
  });

  it('pins the device UTC factor for a guest match without a ticket', async () => {
    vi.setSystemTime(new Date('2026-11-29T23:59:59Z'));
    const t = setup(undefined), link = await guestHello(t);
    link.channel.deliver({ t: 'start', maxPredictionTicks: 8, delay: 3 });
    await flush();
    expect(t.app.session.weekendFactor).toBe(2);
    vi.setSystemTime(new Date('2026-11-30T00:00:01Z'));
    expect(t.app.session.weekendFactor).toBe(2);
  });

  it('#1827: a match without a ticket pays by the known server time, the clock the weekend notice reads', async () => {
    vi.setSystemTime(new Date('2026-11-27T22:00:01Z'));   // device two hours behind: still Friday
    const serverTime = Date.parse('2026-11-28T00:00:01Z'), t = setup(undefined);
    const known = t.svc.currentEvent();
    t.sockets.at(-1)!.emit({ t: 'event-info', playlist: weeklyEventAt(serverTime), serverTime });
    await known;
    expect(weekendBonusAt(t.svc.eventNow()).factor).toBe(2);
    const link = await guestHello(t);
    link.channel.deliver({ t: 'start', maxPredictionTicks: 8, delay: 3 });
    await flush();
    expect(t.app.session.weekendFactor).toBe(2);
  });

  it('joins the named ticket and only then sends welcome; its seat reads status while the link is down', async () => {
    let answer!: (r: Reply<MatchTicket>) => void;
    const tickets = fakeTickets({ join: vi.fn(() => new Promise<Reply<MatchTicket>>(resolve => { answer = resolve; })) }), t = setup(tickets);
    t.app.session.profile = { id: 'p1' } as never;
    const link = await guestHello(t, { ticket: 'T1' });
    expect(tickets.join).toHaveBeenCalledWith('T1', expect.objectContaining({ profileId: 'p1', declared: expect.any(Object) }), { signal: expect.any(AbortSignal) });
    expect(link.channel.sent.some(m => m.t === 'welcome')).toBe(false);
    answer(ok(ticket(1)));
    await flush();
    expect(link.channel.sent.some(m => m.t === 'welcome')).toBe(true);
    link.channel.deliver({ t: 'start', maxPredictionTicks: 8, delay: 3 });
    await flush();
    expect(t.app.session.online.phase).toBe('playing');
    link.drop();
    onlineMatch(t.app).tick({} as never);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(tickets.status).toHaveBeenCalledWith('T1');
  });

  it('a played ticket is reported for the account and profile that held the seat when the match began (#2794)', async () => {
    let who: string | null = 'acc-A';
    const ticketPlayed = vi.fn(), t = setup(fakeTickets(), { account: () => who, ticketPlayed });
    t.app.session.profile = { id: 'p1' } as never;
    const link = await guestHello(t, { ticket: 'T1' });
    link.channel.deliver({ t: 'start', maxPredictionTicks: 8, delay: 3 });
    await flush();
    expect(ticketPlayed, 'no tick ran yet').not.toHaveBeenCalled();
    who = 'acc-B';
    seats.at(-1)!.onPlayed?.();
    expect(ticketPlayed.mock.calls).toEqual([[{ account: 'acc-A', profiles: ['p1'], expiresAt: ticket(1).expiresAt }]]);
  });

  it('a log the server never took is queued under the account that held the seat when the match began', async () => {
    let who: string | null = 'acc-A';
    const unsent = vi.fn();
    const tickets = fakeTickets(), t = setup(tickets, { account: () => who, unsent });
    t.app.session.profile = { id: 'p1' } as never;
    const link = await guestHello(t, { ticket: 'T1' });
    link.channel.deliver({ t: 'start', maxPredictionTicks: 8, delay: 3 });
    await flush();
    expect(t.app.session.online.phase).toBe('playing');
    who = 'acc-B';   // an account switch (or a sign-out) while the match runs
    seats.at(-1)!.onEnded!(); seats.at(-1)!.onUnsent!({ length: 1, body: 'AA', checksum: 0 });
    expect(unsent).toHaveBeenCalledTimes(1);
    expect(unsent.mock.calls[0]![0], 'expected the account captured at seat creation').toMatchObject({ accountId: 'acc-A', participants: [expect.objectContaining({ profileId: 'p1' })], ticketId: 'T1' });
  });

  describe('#2716: a log the server never took keeps the reward of its own match', () => {
    const idle = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
    /** A guest whose match ends while every upload fails; `settleWith` settles the match on court with that many points of this side (the guest's). */
    async function failingMatch() {
      const unsent = vi.fn(), submit = vi.fn(() => Promise.resolve(refused(0, 'network')));
      const t = setup(fakeTickets({ submit }), { account: () => 'acc-A', unsent }), S = t.app.session;
      const mine = normProfile({ name: 'Ada', color: 'Blau', country: 'DE' }, () => 'p1')!;
      S.profile = mine; S.profiles = [mine]; S.stats[mine.id] = newProfileStats();
      const noop = () => {};
      const settlement = createSettlement({ session: S, repo: new MemoryRepository(() => 'p1'), hour: () => 12, reportSave: noop, saveProfile: noop, announceUnlocks: noop, refreshProfileButton: noop, economy: economyPortOf({ S, persistence: { saveProfile: noop, saveStatsOf: noop } }) });
      const settleWith = (points: number) => {
        const booked = settlement.settle([{ p: mine, side: 1, input: { kind: 'departure', winner: 1, end: { sets: [0, 0], score: [0, points], setScores: [], smashes: [0, 0] }, rules: ruleInputs(S), stats: S.match.stats, playSeconds: 30, receiptId: `${points}:departure` } }]);
        booked.publish();
        return { gold: booked.views[1]!.gold, xp: booked.views[1]!.xp };
      };
      const link = await guestHello(t, { ticket: 'T1' });
      link.channel.deliver({ t: 'start', maxPredictionTicks: 8, delay: 3 });
      await flush();
      expect(S.online.phase).toBe('playing');
      const ended = () => made.at(-1)!.ended({ frames: [[idle, idle]], checksum: 1, leaving: false });
      const nextMatch = () => {
        onlineMatch(t.app).leave(); S.mode = 'bot';
        newGame(t.app, { rng: seededRng(3), profileOf: () => null, generateBot: () => ({ name: 'Bot', skin: { id: 'bumps', parts: [] } }) } as unknown as Parameters<typeof newGame>[1]);
        expect(S.lastAwards).toEqual([null, null]);
      };
      const giveUpUpload = async () => {
        expect(unsent).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(15_000);
        expect(submit).toHaveBeenCalledTimes(4);
        expect(unsent).toHaveBeenCalledTimes(1);
        return unsent.mock.calls[0]![0].participants;
      };
      return { settleWith, ended, nextMatch, giveUpUpload };
    }

    it('after the next match started', async () => {
      const m = await failingMatch();
      const first = m.settleWith(8);
      m.ended(); await flush();
      m.nextMatch();
      expect(first.gold).toBeGreaterThan(0);
      expect(await m.giveUpUpload()).toEqual([{ profileId: 'p1', estimate: first }]);
    });

    it('after the next match settled too, with a first result that settled after its log went out', async () => {
      const m = await failingMatch();
      m.ended(); await flush();
      const first = m.settleWith(8);
      m.nextMatch();
      const second = m.settleWith(3);
      expect(second).not.toEqual(first);
      expect(await m.giveUpUpload()).toEqual([{ profileId: 'p1', estimate: first }]);
    });
  });

  it('2370 asks the server about the host\'s hello public id on the seat\'s ticket, and never without a ticket', async () => {
    const publicId = 'AbCdEfGhIjKlMnOpQrSt_-';
    const tickets = fakeTickets(), t = setup(tickets);
    const link = await guestHello(t, { ticket: 'T1', cosmetics: { ...HOST_COSMETICS, publicId } });
    link.channel.deliver({ t: 'start', maxPredictionTicks: 8, delay: 3 });
    await flush();
    expect(t.app.session.online.phase).toBe('playing');
    expect(tickets.publicId).toHaveBeenCalledWith('T1', { publicId });
    const untracked = fakeTickets({ usable: vi.fn(() => false) }), u = setup(untracked);
    const plain = await guestHello(u, { ticket: 'T1', cosmetics: { ...HOST_COSMETICS, publicId } });
    plain.channel.deliver({ t: 'start', maxPredictionTicks: 8, delay: 3 });
    await flush();
    expect(u.app.session.online.phase).toBe('playing');
    expect(untracked.publicId).not.toHaveBeenCalled();
  });

  it('a seat that began signed out queues nothing', async () => {
    const unsent = vi.fn();
    const tickets = fakeTickets(), t = setup(tickets, { account: () => null, unsent });
    t.app.session.profile = { id: 'p1' } as never;
    const link = await guestHello(t, { ticket: 'T1' });
    link.channel.deliver({ t: 'start', maxPredictionTicks: 8, delay: 3 });
    await flush();
    seats.at(-1)!.onEnded!(); seats.at(-1)!.onUnsent!({ length: 1, body: 'AA', checksum: 0 });
    expect(unsent).not.toHaveBeenCalled();
  });

  it('a joined ticket whose seed differs from hello gets no seat: the match plays unverified', async () => {
    const tickets = fakeTickets({ join: vi.fn(() => Promise.resolve(ok(ticket(1, 778)))) }), t = setup(tickets);
    const link = await guestHello(t, { ticket: 'T1' });
    link.channel.deliver({ t: 'start', maxPredictionTicks: 8, delay: 3 });
    await flush();
    link.drop();
    onlineMatch(t.app).tick({} as never);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(tickets.status).not.toHaveBeenCalled();
    expect(t.log.warn).toHaveBeenCalled();
  });

  it('a join that never answers is aborted and lets welcome go out after its deadline', async () => {
    const signals: AbortSignal[] = [];
    const tickets = fakeTickets({ join: vi.fn((_id: string, _req: unknown, o?: { signal?: AbortSignal }) => { if (o?.signal) signals.push(o.signal); return new Promise<Reply<MatchTicket>>(() => {}); }) }), t = setup(tickets);
    const link = await guestHello(t, { ticket: 'T1' });
    expect(link.channel.sent.some(m => m.t === 'welcome')).toBe(false);
    expect(signals).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(signals[0]!.aborted).toBe(true);
    expect(link.channel.sent.some(m => m.t === 'welcome')).toBe(true);
  });

  it('hello without a ticket: no join, welcome at once', async () => {
    const tickets = fakeTickets(), t = setup(tickets);
    const link = await guestHello(t);
    expect(tickets.join).not.toHaveBeenCalled();
    expect(link.channel.sent.some(m => m.t === 'welcome')).toBe(true);
  });
});
