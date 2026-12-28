import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RANKED_RULES, rankedRules, type MatchTicket, type RankedMode } from '@wobble/shared/protocol';
import { createFxState } from '../../../src/fx/state';
import { createOnlineService, TICKET_DEADLINE_MS } from '../../../src/app/online-service';
import { QUICK_START_MS } from '../../../src/app/online/quick-match';
import type { Reply, TicketClient } from '../../../src/app/online/match-ticket';
import { RANKED, UNRATED } from '../../../src/config/match-policy';
import type { OnlineRating } from '../../../src/config/online-view';
import { QUICK_ALTERNATIVES_MS } from '../../../src/config/net';
import { ONLINE_LEVEL, QUICK_RULES } from '../../../src/config/rules';
import { createAppState, type AppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import type { NetMsg } from '../../../src/net/protocol';
import { ConnectError, type ConnectOptions, type PeerLink } from '../../../src/net/webrtc';
import { connectingSignaling, fakeSignaling, type FakeSignaling } from '../net/fake-webrtc';
import { handChannel } from '../net/fake-channel';
import { marks } from './ticket-reply';
import { statusModel } from '../../../src/ui/screens/online-status';

/** The real seat; the test keeps its ports, so it can hand over the rating step the server sends after the match. */
const seats = vi.hoisted(() => [] as { onRating?: (r: OnlineRating) => void }[]);
vi.mock('../../../src/app/online/match-ticket', async original => {
  const real = await original<typeof import('../../../src/app/online/match-ticket')>();
  return { ...real, createMatchSeat: (deps: Parameters<typeof real.createMatchSeat>[0]) => { seats.push(deps); return real.createMatchSeat(deps); } };
});

// #1330: Ranked is a quick-style pairing whose ticket is the server's: no issue, no join, a pass instead.

const DECLARED = { loadout: { skin: 'plain', parts: [], color: 'Blau', ball: 'standard' }, questPeriod: { daily: '2026-11-21', weekly: '2026-11-16' } };
const ticket = (side: 0 | 1, seed = 888, id = 'R1'): MatchTicket => ({ id, side, mode: 'online', seed, rules: structuredClone(RANKED_RULES), initialFrame: 0, version: 'v', expiresAt: 0, declared: DECLARED });
const ok = <T>(body: T, status = 200): Reply<T> => ({ ok: true, status, body });
const refused = (status: number): Reply<never> => ({ ok: false, status, error: null, reason: null, retryAfterMs: null });
const HOST_COSMETICS = { name: 'Hal', color: 'Blau', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo' as const, country: 'XX', level: null };
const HELLO_RULES = { mode: 'online' as const, turbo: false, setsMode: 1 as const, custom: { ...QUICK_RULES.custom } };

function fakeTickets(over: Partial<TicketClient> = {}) {
  return {
    usable: vi.fn(() => true),
    issue: vi.fn(() => Promise.resolve(ok(ticket(0), 201))),
    join: vi.fn(() => Promise.resolve(ok(ticket(1)))),
    rankedPass: vi.fn(() => Promise.resolve(ok({ pass: 'PASS1', expiresAt: 0 }, 201))),
    checkpoint: vi.fn(() => Promise.resolve(ok(null, 204))),
    submit: vi.fn(() => Promise.resolve(ok({ status: 'pending' as const }, 202))),
    status: vi.fn(() => Promise.resolve(ok({ status: 'open' as const, verdict: { status: 'pending' as const } }))),
    publicId: vi.fn(() => Promise.resolve(ok({ confirmed: false }))),
    ...marks(), register: vi.fn(() => Promise.resolve(ok({ status: 'booked' as const }))),
    bracket: vi.fn(() => Promise.resolve(ok({ bracketId: 'br-1', format: 'single' as const, players: 4 }))),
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
  };
}

/** `opens` false: signalling sockets never open, as against a server that is down. */
function setup(tickets: TicketClient | undefined, opens = true, rankedStarted?: (mode: string) => void, over: Partial<Parameters<typeof createOnlineService>[0]> = {}) {
  const attempts: { opts: ConnectOptions; resolve(l: PeerLink): void; reject(e: unknown): void }[] = [];
  const sockets: FakeSignaling[] = [];
  const app: AppState = createAppState({ createFxState, rng: seededRng(1) });
  const log = { info: vi.fn(), warn: vi.fn() };
  const changed = vi.fn();
  const svc = createOnlineService({
    app, signalUrl: 'ws://x', build: () => 'b', now: () => Date.now(), rng: seededRng(2),
    openMatch() {}, changed, download() {}, startBot() {}, notify() {}, tickets, log, ...(rankedStarted ? { rankedStarted } : {}), ...over,
    net: {
      connectSignaling: () => { const s = (opens ? fakeSignaling() : connectingSignaling()); sockets.push(s); return s; },
      connectPeer: opts => new Promise<PeerLink>((resolve, reject) => { attempts.push({ opts, resolve, reject }); }),
    },
  });
  return { app, svc, attempts, sockets, log, changed, conn: () => app.session.online.conn };
}
type Setup = ReturnType<typeof setup>;
const flush = () => vi.advanceTimersByTimeAsync(0);
const helloOf = (link: ReturnType<typeof fakeLink>) => link.channel.sent.find(m => m.t === 'hello') as Extract<NetMsg, { t: 'hello' }> | undefined;
const welcomed = (link: ReturnType<typeof fakeLink>) => link.channel.sent.some(m => m.t === 'welcome');
const rankedOf = (t: Setup) => (t.attempts.at(-1)!.opts as Extract<ConnectOptions, { role: 'ranked' }>).ranked;

/** The ranked pairing as the server runs it: `room` (host) or `joined` (guest), the link, and the ticket at `ticketAt`. */
async function paired(t: Setup, as: 'host' | 'guest', ticketOf: MatchTicket | null = ticket(as === 'host' ? 0 : 1), mode?: RankedMode) {
  t.svc.ranked(mode);
  await flush();
  const opts = t.attempts.at(-1)!.opts as Extract<ConnectOptions, { role: 'ranked' }>;
  opts.ranked.onSeat(as, 'ABCD');
  if (ticketOf) opts.ranked.onTicket(ticketOf);
  const link = fakeLink();
  t.attempts.at(-1)!.resolve(link);
  await flush();
  return link;
}

beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true })); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('the ranked rules', () => {
  it('QUICK_RULES is what the server issues every ranked ticket with', () => {
    expect(RANKED_RULES).toMatchObject({ mode: QUICK_RULES.mode, turbo: QUICK_RULES.turbo, setsMode: QUICK_RULES.setsMode, level: ONLINE_LEVEL });
    expect(RANKED_RULES.custom).toEqual(QUICK_RULES.custom);
  });
});

describe('ranked(): signed out', () => {
  it('fails with signin and makes no ticket or signal call at all', async () => {
    const tickets = fakeTickets({ usable: vi.fn(() => false) }), t = setup(tickets);
    t.svc.ranked();
    await flush();
    expect(t.conn()).toMatchObject({ phase: 'failed', error: 'signin' });
    expect(tickets.rankedPass).not.toHaveBeenCalled();
    expect(tickets.issue).not.toHaveBeenCalled();
    expect(t.attempts).toHaveLength(0);
    expect(t.sockets).toHaveLength(0);
  });

  it('without a ticket client (no account API) it is signin too', () => {
    const t = setup(undefined);
    t.svc.ranked();
    expect(t.conn()).toMatchObject({ phase: 'failed', error: 'signin' });
  });
});

describe('ranked(): the search', () => {
  it('takes a pass, marks the search ranked and connects with it; no alternatives offer', async () => {
    const tickets = fakeTickets(), t = setup(tickets);
    t.app.session.profile = { id: 'p1' } as never;
    t.svc.ranked();
    expect(t.conn()).toMatchObject({ phase: 'waiting', policy: RANKED, quick: true, searchSince: Date.now() });
    await flush();
    expect(tickets.rankedPass).toHaveBeenCalledWith(expect.objectContaining({ version: expect.any(String), profileId: 'p1', declared: expect.any(Object) }), expect.anything());
    expect(rankedOf(t).pass).toBe('PASS1');
    await vi.advanceTimersByTimeAsync(QUICK_ALTERNATIVES_MS * 2);
    expect(t.conn().alternatives).toBe(false);
  });

  it.each(['host', 'guest'] as const)('asks the status screen to redraw once a second while unpaired, and stops when it is paired as %s', async as => {
    const t = setup(fakeTickets());
    t.svc.ranked();
    await flush();
    t.changed.mockClear();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(t.changed).toHaveBeenCalledTimes(3);
    rankedOf(t).onSeat(as, 'ABCD');
    if (as === 'host') {
      // `room`: this seat waits in the queue. The clock and the offer after 30 s need the redraw until somebody comes.
      t.changed.mockClear();
      await vi.advanceTimersByTimeAsync(3_000);
      expect(t.changed).toHaveBeenCalledTimes(3);
      t.attempts.at(-1)!.opts.onNegotiating!();   // `peer-joined`: somebody came
    }
    t.changed.mockClear();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(t.changed).not.toHaveBeenCalled();
  });

  it('stops the ticker on leave', async () => {
    const t = setup(fakeTickets());
    t.svc.ranked();
    await flush();
    t.svc.leave();
    t.changed.mockClear();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(t.changed).not.toHaveBeenCalled();
    expect(t.conn().policy).toBe(UNRATED);
  });

  it.each([['a refused pass', () => Promise.resolve(refused(404))], ['a pass that never answers', () => new Promise<Reply<never>>(() => {})]])('%s ends in ranked, with no socket', async (_n, rankedPass) => {
    const t = setup(fakeTickets({ rankedPass: vi.fn(rankedPass) as never }));
    t.svc.ranked();
    await vi.advanceTimersByTimeAsync(TICKET_DEADLINE_MS);
    expect(t.conn()).toMatchObject({ phase: 'failed', error: 'ranked' });
    expect(t.attempts).toHaveLength(0);
  });

  it('a failed pairing is not retried: ranked, one attempt only', async () => {
    const t = setup(fakeTickets());
    t.svc.ranked();
    await flush();
    t.attempts[0]!.reject(new ConnectError('ranked-failed'));
    await flush();
    expect(t.conn()).toMatchObject({ phase: 'failed', error: 'ranked' });
    expect(t.attempts).toHaveLength(1);
  });

  it('a lone socket that closes (nobody came) is ranked, not a quick nobody', async () => {
    const t = setup(fakeTickets());
    t.svc.ranked();
    await flush();
    t.attempts[0]!.reject(new ConnectError('signaling-closed'));
    await flush();
    expect(t.conn()).toMatchObject({ phase: 'failed', error: 'ranked' });
    expect(t.app.session.online.reach).toBe('ok');
  });

  it('a socket that never opened is an unreachable server, not a generic ranked failure', async () => {
    const t = setup(fakeTickets(), false);
    t.svc.ranked();
    await flush();
    t.attempts[0]!.reject(new ConnectError('signaling-closed'));
    await flush();
    expect(t.conn()).toMatchObject({ phase: 'failed', error: 'unreachable' });
    expect(t.app.session.online.reach).toBe('unreachable');
    expect(t.attempts).toHaveLength(1);
  });

  it('offers no rematch to a ranked match that ended over a live link', async () => {
    const tickets = fakeTickets(), t = setup(tickets);
    const link = await paired(t, 'host');
    link.channel.deliver({ t: 'welcome', cosmetics: helloOf(link)!.cosmetics });
    for (let i = 0; i < 5; i++) link.channel.deliver({ t: 'pong', n: i });
    link.channel.deliver({ t: 'accept' });
    await vi.advanceTimersByTimeAsync(QUICK_START_MS);
    expect(t.app.session.online.seed).toBe(888);
    link.channel.deliver({ t: 'leave', match: 888 });
    expect(t.app.session.online.phase).toBe('ended');
    const before = link.channel.sent.length;
    t.svc.rematch();
    await flush();
    expect(t.conn().rematch.mine).toBe(false);
    expect(link.channel.sent.slice(before).some(m => m.t === 'hello')).toBe(false);
    expect(tickets.issue).not.toHaveBeenCalled();
  });
});

describe('ranked host: the server ticket replaces issue', () => {
  it('plays with the ticket seed and names its id in hello; no issue, no join', async () => {
    const tickets = fakeTickets(), t = setup(tickets);
    const link = await paired(t, 'host');
    expect(helloOf(link)).toMatchObject({ seed: 888, ticket: 'R1' });
    expect(tickets.issue).not.toHaveBeenCalled();
    expect(tickets.join).not.toHaveBeenCalled();
  });

  it('waits for a ticket that comes after the link, within the deadline', async () => {
    const t = setup(fakeTickets());
    const link = await paired(t, 'host', null);
    expect(helloOf(link)).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1_000);
    rankedOf(t).onTicket(ticket(0, 889, 'R2'));
    await flush();
    expect(helloOf(link)).toMatchObject({ seed: 889, ticket: 'R2' });
  });

  it('2581 a ticket that comes long after the link is not part of the reported time to link', async () => {
    const t = setup(fakeTickets());
    t.svc.ranked(); await flush();
    const opts = t.attempts.at(-1)!.opts as Extract<ConnectOptions, { role: 'ranked' }>;
    opts.ranked.onSeat('host', 'ABCD'); opts.onNegotiating?.();
    await vi.advanceTimersByTimeAsync(900);
    const link = fakeLink();
    t.attempts.at(-1)!.resolve(link); await flush();
    await vi.advanceTimersByTimeAsync(2_500);   // the slow ticket, still inside the ticket deadline
    opts.ranked.onTicket(ticket(0, 889, 'R2')); await flush();
    const hello = helloOf(link)!;
    link.channel.deliver({ t: 'welcome', cosmetics: hello.cosmetics } as NetMsg);
    for (let n = 0; n < 5; n++) link.channel.deliver({ t: 'pong', n });
    await flush(); link.channel.deliver({ t: 'accept' });
    await vi.advanceTimersByTimeAsync(5_000);
    const calls = vi.mocked(fetch).mock.calls.filter(c => String(c[0]).endsWith('/connect-successes'));
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0][1]!.body as string)).toEqual({ path: 'host', elapsedMs: 900 });
  });

  it('no ticket in time: ranked failed, no hello, the link is closed', async () => {
    const t = setup(fakeTickets());
    const link = await paired(t, 'host', null);
    await vi.advanceTimersByTimeAsync(TICKET_DEADLINE_MS);
    expect(t.conn()).toMatchObject({ phase: 'failed', error: 'ranked' });
    expect(helloOf(link)).toBeUndefined();
    expect(link.close).toHaveBeenCalled();
  });

  it('a ticket with other rules or the wrong seat never runs a match', async () => {
    for (const bad of [{ ...ticket(0), rules: { ...RANKED_RULES, turbo: true } }, ticket(1)]) {
      const t = setup(fakeTickets());
      const link = await paired(t, 'host', bad);
      expect(t.conn()).toMatchObject({ phase: 'failed', error: 'ranked' });
      expect(helloOf(link)).toBeUndefined();
    }
  });
});

/** A server with Ranked Turbo on repeats the mode of the pass; one without it names none, whatever was asked. */
const turboServer = () => fakeTickets({ rankedPass: vi.fn(req => Promise.resolve(ok({ pass: 'PASS1', expiresAt: 0, mode: req.mode ?? 'classic' as const }, 201))) });
const turboTicket = (side: 0 | 1): MatchTicket => ({ ...ticket(side), rules: rankedRules('turbo') });

describe('2926 the mode played last', () => {
  it.each(['classic', 'turbo'] as const)('is told once, when a ranked match starts on its %s ticket', async mode => {
    const started = vi.fn(), t = setup(turboServer(), true, started);
    const link = await paired(t, 'host', { ...ticket(0), rules: rankedRules(mode) }, mode);
    expect(started).not.toHaveBeenCalled();
    link.channel.deliver({ t: 'welcome', cosmetics: helloOf(link)!.cosmetics });
    for (let i = 0; i < 5; i++) link.channel.deliver({ t: 'pong', n: i });
    link.channel.deliver({ t: 'accept' });
    await vi.advanceTimersByTimeAsync(QUICK_START_MS);
    expect(started.mock.calls).toEqual([[mode]]);
  });
  it.each(['classic', 'turbo'] as const)('the rating step of a %s match is handed over for this mode', async mode => {
    const rated = vi.fn(), t = setup(turboServer(), true, undefined, { rated });
    const link = await paired(t, 'host', { ...ticket(0), rules: rankedRules(mode) }, mode);
    link.channel.deliver({ t: 'welcome', cosmetics: helloOf(link)!.cosmetics });
    for (let i = 0; i < 5; i++) link.channel.deliver({ t: 'pong', n: i });
    link.channel.deliver({ t: 'accept' });
    await vi.advanceTimersByTimeAsync(QUICK_START_MS);
    const step: OnlineRating = { kind: 'rated', before: 1012, after: 1031, provisional: false };
    seats.at(-1)!.onRating!(step);
    expect(rated.mock.calls).toEqual([[step, mode]]);
  });
});

describe('2926 a search in a chosen mode', () => {
  it.each(['classic', 'turbo'] as const)('%s: the pass asks for the mode, and the search names it', async mode => {
    const tickets = turboServer(), t = setup(tickets);
    t.svc.ranked(mode);
    expect(t.conn()).toMatchObject({ phase: 'waiting', rankedMode: mode });
    await flush();
    expect(tickets.rankedPass).toHaveBeenCalledWith(expect.objectContaining({ mode }), expect.anything());
    expect(rankedOf(t).pass).toBe('PASS1');
    expect(t.conn().rankedMode).toBe(mode);
  });

  it('shows whether somebody waits in the other mode, until this search ends or pairs', async () => {
    const t = setup(turboServer());
    t.svc.ranked('turbo');
    await flush();
    rankedOf(t).onSeat('host', 'ABCD');
    expect(t.conn().otherWaits).toBe(false);
    rankedOf(t).onOtherMode!(true);
    expect(t.conn().otherWaits).toBe(true);
    rankedOf(t).onOtherMode!(false);
    expect(t.conn().otherWaits).toBe(false);
    rankedOf(t).onOtherMode!(true);
    const left = rankedOf(t);
    t.svc.ranked('classic');
    expect(t.conn()).toMatchObject({ phase: 'waiting', rankedMode: 'classic', otherWaits: false });
    left.onOtherMode!(true);   // a late word on the search that was left
    expect(t.conn().otherWaits).toBe(false);
  });

  it('a found opponent takes both offers away at once, also when the link is slow and 30 s pass before it opens', async () => {
    const t = setup(turboServer());
    t.svc.ranked('turbo');
    await flush();
    rankedOf(t).onSeat('host', 'ABCD');
    await vi.advanceTimersByTimeAsync(29_000);
    rankedOf(t).onOtherMode!(true);
    const card = () => statusModel(t.app.session.online, true, Date.now());
    expect(card()).toMatchObject({ kind: 'waiting', switchTo: 'classic', canQuickInstead: false });
    t.attempts.at(-1)!.opts.onNegotiating!();
    const connecting = { kind: 'connecting', switchTo: null, canQuickInstead: false, busy: true };
    expect(card()).toMatchObject(connecting);
    rankedOf(t).onOtherMode!(true);   // sent before the server paired us, read after
    await vi.advanceTimersByTimeAsync(10_000);
    expect(card()).toMatchObject(connecting);
    rankedOf(t).onTicket(turboTicket(0));
    const link = fakeLink();
    t.attempts.at(-1)!.resolve(link);
    await flush();
    expect(helloOf(link)!.rules).toMatchObject({ turbo: true });
  });

  it('a link that never opens after the pairing ends in the ranked error with its choices', async () => {
    const t = setup(turboServer());
    t.svc.ranked('turbo');
    await flush();
    rankedOf(t).onSeat('host', 'ABCD');
    rankedOf(t).onOtherMode!(true);
    t.attempts.at(-1)!.opts.onNegotiating!();
    t.attempts.at(-1)!.reject(new ConnectError('timeout'));
    await flush();
    expect(statusModel(t.app.session.online, true, Date.now())).toMatchObject({ kind: 'failed', canRetry: true, switchTo: null });
    expect(t.attempts).toHaveLength(1);
  });

  it('an unranked host that waits stays on its search card until the link opens, as before', async () => {
    const t = setup(turboServer());
    t.svc.quick();
    await flush();
    const opts = t.attempts.at(-1)!.opts as Extract<ConnectOptions, { role: 'quick' }>;
    opts.quick.onSeat('host', 'ABCD');
    opts.onNegotiating!();
    expect(t.conn().phase).toBe('waiting');
  });

  it('Turbo: the host sends the Turbo rules in its hello, and a Classic ticket never runs', async () => {
    const t = setup(turboServer()), link = await paired(t, 'host', turboTicket(0), 'turbo');
    expect(helloOf(link)!.rules).toMatchObject({ turbo: true, setsMode: 1 });
    const other = setup(turboServer()), refusedLink = await paired(other, 'host', ticket(0), 'turbo');
    expect(helloOf(refusedLink)).toBeUndefined();
    expect(other.conn()).toMatchObject({ phase: 'failed', error: 'ranked' });
  });

  it.each([['turbo', true], ['classic', false]] as const)('a %s guest admits only a hello of its own mode', async (mode, turbo) => {
    for (const helloTurbo of [true, false]) {
      const t = setup(turboServer()), link = await paired(t, 'guest', { ...ticket(1), rules: rankedRules(mode) }, mode);
      link.channel.deliver({ t: 'hello', build: 'b', rules: { ...HELLO_RULES, turbo: helloTurbo }, seed: 888, daytime: 'dusk', seasons: [], cosmetics: HOST_COSMETICS, ticket: 'R1' } as NetMsg);
      await flush();
      expect(welcomed(link)).toBe(helloTurbo === turbo);
    }
  });

  it('Turbo with a server that does not repeat it: no search opens, and the player is told', async () => {
    const tickets = fakeTickets(), t = setup(tickets);
    t.svc.ranked('turbo');
    await flush();
    expect(t.attempts).toHaveLength(0);
    expect(t.conn()).toMatchObject({ phase: 'failed', error: 'ranked-turbo' });
  });

  it('a pass for the other mode is not redeemed', async () => {
    const t = setup(fakeTickets({ rankedPass: vi.fn(() => Promise.resolve(ok({ pass: 'PASS1', expiresAt: 0, mode: 'turbo' as const }, 201))) }));
    t.svc.ranked('classic');
    await flush();
    expect(t.attempts).toHaveLength(0);
    expect(t.conn()).toMatchObject({ phase: 'failed', error: 'ranked' });
  });

  it('Classic with a server without the modes searches as before, and names no mode', async () => {
    const t = setup(fakeTickets());
    t.svc.ranked('classic');
    await flush();
    expect(rankedOf(t).pass).toBe('PASS1');
    expect(t.conn()).toMatchObject({ phase: 'waiting', rankedMode: null });
  });

  it('Try again keeps the mode', async () => {
    const tickets = fakeTickets({ rankedPass: vi.fn(() => Promise.resolve(refused(500))) }), t = setup(tickets);
    t.svc.ranked('turbo');
    await flush();
    t.svc.retry();
    await flush();
    expect(tickets.rankedPass).toHaveBeenLastCalledWith(expect.objectContaining({ mode: 'turbo' }), expect.anything());
  });
});

describe('2926 a search without a choice', () => {
  it('switch off: asks as before the modes, searches at once and never asks for a choice', async () => {
    const chooseRanked = vi.fn(), tickets = fakeTickets(), t = setup(tickets, true, undefined, { chooseRanked } as never);
    t.svc.ranked();
    await flush();
    expect(vi.mocked(tickets.rankedPass).mock.calls[0]).toEqual([expect.not.objectContaining({ mode: expect.anything() }), expect.anything()]);
    expect(rankedOf(t).pass).toBe('PASS1');
    expect(t.conn()).toMatchObject({ phase: 'waiting', rankedMode: null });
    expect(chooseRanked).not.toHaveBeenCalled();
  });

  it('switch on, not known yet: the pass reply names a mode, so the search ends and the player chooses', async () => {
    const chooseRanked = vi.fn((end: () => void) => { end(); return true; }), t = setup(turboServer(), true, undefined, { chooseRanked });
    t.svc.ranked();
    await flush();
    expect(t.attempts).toHaveLength(0);
    expect(t.conn().phase).toBe('idle');
    expect(chooseRanked).toHaveBeenCalledOnce();
  });

  it('the player has left the search card: nothing opens, and the card offers to try again', async () => {
    const t = setup(turboServer(), true, undefined, { chooseRanked: () => false });
    t.svc.ranked();
    await flush();
    expect(t.attempts).toHaveLength(0);
    expect(t.conn()).toMatchObject({ phase: 'failed', error: 'ranked' });
  });

  it('an older reply named a mode the server no longer has: the card is written again without it', async () => {
    const t = setup(fakeTickets());
    t.svc.ranked('classic');
    expect(t.conn().rankedMode).toBe('classic');
    t.changed.mockClear();
    let named: unknown;
    t.changed.mockImplementation(() => { named ??= [t.conn().rankedMode]; });
    await flush();
    expect(named).toEqual([null]);
  });
});

describe('ranked guest: checks the server ticket against hello', () => {
  async function guest(t: Setup, ticketOf: MatchTicket | null, hello: Record<string, unknown> = {}) {
    const link = await paired(t, 'guest', ticketOf);
    link.channel.deliver({ t: 'hello', build: 'b', rules: HELLO_RULES, seed: 888, daytime: 'dusk', seasons: [], cosmetics: HOST_COSMETICS, ticket: 'R1', ...hello } as NetMsg);
    await flush();
    return link;
  }

  it('a matching ticket: welcome, no join call', async () => {
    const tickets = fakeTickets(), t = setup(tickets);
    const link = await guest(t, ticket(1));
    expect(welcomed(link)).toBe(true);
    expect(tickets.join).not.toHaveBeenCalled();
    expect(t.conn().error).toBeNull();
  });

  it.each([
    ['another ticket id', ticket(1, 888, 'OTHER'), {}],
    ['the host seat', ticket(0), {}],
    ['another seed', ticket(1, 999), {}],
    ['hello without a ticket', ticket(1), { ticket: undefined }],
  ])('%s: ranked failed, no welcome, no join', async (_n, mine, hello) => {
    const tickets = fakeTickets(), t = setup(tickets);
    const link = await guest(t, mine, hello);
    expect(t.conn()).toMatchObject({ phase: 'failed', error: 'ranked' });
    expect(welcomed(link)).toBe(false);
    expect(tickets.join).not.toHaveBeenCalled();
  });

  it('no ticket from the server in time: ranked failed, no welcome', async () => {
    const t = setup(fakeTickets());
    const link = await guest(t, null);
    expect(welcomed(link)).toBe(false);
    await vi.advanceTimersByTimeAsync(TICKET_DEADLINE_MS);
    expect(t.conn()).toMatchObject({ phase: 'failed', error: 'ranked' });
    expect(welcomed(link)).toBe(false);
  });

  it('a ticket that arrives while hello waits lets welcome go out', async () => {
    const t = setup(fakeTickets());
    const link = await guest(t, null);
    rankedOf(t).onTicket(ticket(1));
    await flush();
    expect(welcomed(link)).toBe(true);
  });
});
