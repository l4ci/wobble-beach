import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { createOnlineService } from '../../../src/app/online-service';
import { eventRuleInputs } from '../../../src/config/weekly-event';
import { createAppState } from '../../../src/game/state';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import type { ConnectOptions, PeerLink } from '../../../src/net/webrtc';
import { ConnectError } from '../../../src/net/webrtc';
import { fakeSignaling, type FakeSignaling } from '../net/fake-webrtc';
import type { Reply, TicketClient } from '../../../src/app/online/match-ticket';
import { handChannel } from '../net/fake-channel';

// The switch is off in the build; these tests show what it turns on (#2895).
vi.mock('../../../src/config/net', async original => ({ ...await original<object>(), FRIENDS_CAN_WATCH: true }));

const event = weeklyEventAt(1767571200000), time = event.startsAt + 1000;
const cos = { name: 'Player', color: 'Orange', ball: 'ball:logo' as const, country: 'XX', level: null, skin: { id: 'bumps', parts: [] } };
const flush = () => vi.advanceTimersByTimeAsync(0);
function setup(tickets?: TicketClient, spectators?: () => 'friends' | 'none') {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const sockets: FakeSignaling[] = [], attempts: { options: ConnectOptions; resolve(link: PeerLink): void; reject(error: unknown): void }[] = [];
  let mono = 0;
  const startBot = vi.fn();
  const service = createOnlineService({ app, signalUrl: 'ws://x', iceServers: [], build: () => 'b', now: () => mono, wallNow: () => 0,
    rng: seededRng(2), ...(tickets ? { tickets } : {}), ...(spectators ? { spectators } : {}), openMatch() {}, changed() {}, startBot, notify() {}, download() {},
    net: { connectSignaling: () => { const s = fakeSignaling(); sockets.push(s); return s; },
      connectPeer: options => new Promise((resolve, reject) => attempts.push({ options, resolve, reject })) } });
  return { app, service, sockets, attempts, startBot, elapsed(ms: number) { mono += ms; } };
}
function link() {
  const channel = handChannel(), closeCallbacks = new Set<() => void>();
  return { channel, close() { for (const cb of [...closeCallbacks]) cb(); }, onClose(cb: () => void) { closeCallbacks.add(cb); return () => closeCallbacks.delete(cb); },
    pairType: async () => 'host' as const, onWeak: () => () => {}, path: async () => ({ kind: 'lan' as const, transport: 'udp' as const }), silentMs: () => 0, remoteFingerprint: 'peer' };
}
function hello(playlist = event) {
  return { t: 'hello' as const, build: 'b', seed: 3, daytime: 'noon' as const, seasons: [], cosmetics: cos, rules: eventRuleInputs(playlist, 'online'), playlist };
}
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true })); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('accepts the admitted host start when delivery crosses the first-start grace boundary', async () => {
  const t = setup(), admitted = event.endsAt - 1000;
  t.service.join('ABCD');
  t.sockets[0].emit({ t: 'joined', code: 'ABCD', role: 'guest', playlist: event, serverTime: admitted });
  t.attempts[0].options.onPlaylist?.(event, admitted);
  const l = link(); t.attempts[0].resolve(l); await flush();
  l.channel.deliver(hello()); await flush();
  // The host admitted its start inside the 45-second window; transport delivery
  // reaches this already admitted guest just beyond that boundary.
  t.elapsed(46_001);
  l.channel.deliver({ t: 'start', delay: 3, maxPredictionTicks: 8 }); await flush();
  expect(t.app.session.online.phase).toBe('playing');
  expect(t.app.session.online.playlist).toEqual(event);
  t.service.leave();
});

it('refuses a host start at the grace boundary before sending start to the guest', async () => {
  const t = setup(), admitted = event.endsAt - 1000;
  t.service.host(eventRuleInputs(event, 'online'), event);
  t.sockets[0].emit({ t: 'event-info', playlist: event, serverTime: admitted }); await flush();
  t.sockets[1].emit({ t: 'room', code: 'ABCD', playlist: event, serverTime: admitted });
  t.sockets[1].emit({ t: 'peer-joined', playlist: event, serverTime: admitted });
  t.attempts[0].options.onRoom?.('ABCD');
  t.attempts[0].options.onPlaylist?.(event, admitted);
  const l = link(); t.attempts[0].resolve(l); await flush();
  l.channel.deliver({ t: 'welcome', cosmetics: cos });
  for (let n = 0; n < 5; n++) l.channel.deliver({ t: 'pong', n });
  await flush();
  t.elapsed(46_000); t.service.start();
  expect(l.channel.sent.filter(m => m.t === 'start')).toEqual([]);
  expect(t.app.session.online.conn).toMatchObject({ phase: 'failed', error: 'event-expired' });
  t.service.leave();
});

it('fails visibly against an old server without opening a Standard matchmaking attempt', async () => {
  const t = setup(); t.service.quick(event);
  expect(t.attempts).toHaveLength(0);
  t.sockets[0].emit({ t: 'error', code: 'bad-request' }); await flush();
  expect(t.app.session.online.conn).toMatchObject({ phase: 'failed', error: 'event-unavailable' });
  expect(t.attempts).toHaveLength(0); expect(t.sockets[0].closeCalled).toBe(true);
  t.service.leave();
});

it('replaces an event search with Standard only when explicitly requested', async () => {
  const t = setup(); t.service.quick(event);
  t.sockets[0].emit({ t: 'event-info', playlist: event, serverTime: time }); await flush();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(t.app.session.online.conn.alternatives).toBe(true);
  expect(t.app.session.online.playlist).toEqual(event);
  expect(t.attempts).toHaveLength(1);
  t.service.quick();
  expect(t.attempts).toHaveLength(2);
  expect(t.attempts[0].options.isCurrent?.()).toBe(false);
  expect(t.attempts[1].options.playlist).toBeUndefined();
  expect(t.app.session.online.playlist).toBeNull();
  expect(t.app.session.online.rules.custom.on).toBe(false);
  expect(t.app.session.online.conn.alternatives).toBe(false);
  t.service.leave();
});

it('retains event rules through retries and background bot play, and expires unpaired searches', async () => {
  const t = setup(); t.service.quick(event);
  t.sockets[0].emit({ t: 'event-info', playlist: event, serverTime: time }); await flush();
  expect(t.attempts[0].options.playlist).toEqual(event);
  expect(t.app.session.online.playlist).toEqual(event);
  expect(t.app.session.online.rules).toEqual(eventRuleInputs(event, 'online'));
  t.attempts[0].reject(new ConnectError('peer-left')); await flush();
  expect(t.attempts[1].options.playlist).toEqual(event);
  t.service.playBotWhileWaiting();
  expect(t.startBot).toHaveBeenCalledExactlyOnceWith(event);
  t.elapsed(event.endsAt - time);
  t.attempts[1].reject(new ConnectError('peer-left')); await flush();
  expect(t.attempts).toHaveLength(2);
  expect(t.app.session.online.conn.background).toBe(false); // failure becomes a background notice
  t.service.leave();
});

it('rejects missing signaling metadata even if an event transport resolves', async () => {
  const t = setup(); t.service.host(eventRuleInputs(event, 'online'), event);
  t.sockets[0].emit({ t: 'event-info', playlist: event, serverTime: time }); await flush();
  t.attempts[0].resolve(link()); await flush();
  expect(t.app.session.online.conn).toMatchObject({ phase: 'failed', error: 'event-unavailable' });
  t.service.leave();
});

it('sends no choice of spectators for an event room, though its rules are custom ones (#2895)', async () => {
  const t = setup(undefined, () => 'friends'), rules = eventRuleInputs(event, 'online');
  expect(rules.custom.on).toBe(true);
  t.service.host(rules, event);
  t.sockets[0].emit({ t: 'event-info', playlist: event, serverTime: time }); await flush();
  t.sockets[1].emit({ t: 'room', code: 'ABCD', seat: 'tok', spectators: true, playlist: event, serverTime: time }); t.attempts[0].options.onRoom!('ABCD');
  t.attempts[0].options.onPlaylist?.(event, time); t.attempts[0].resolve(link()); await flush();
  expect([t.app.session.online.playlist, t.app.session.online.spectators]).toEqual([event, undefined]);
  expect(t.sockets[1].sent.map(m => m.t)).toContain('match');
  expect(t.sockets[1].sent.map(m => m.t)).not.toContain('spectators');
  t.service.leave();
});

it('learns event code-room rules, retains a running snapshot across rollover, and waits for explicit guest rematch consent', async () => {
  const t = setup(); t.service.join('ABCD');
  t.sockets[0].emit({ t: 'joined', code: 'ABCD', role: 'guest', playlist: event, serverTime: time });
  t.attempts[0].options.onPlaylist?.(event, time);
  const l = link(); t.attempts[0].resolve(l); await flush();
  l.channel.deliver(hello()); await flush();
  l.channel.deliver({ t: 'start', delay: 3, maxPredictionTicks: 8 }); await flush();
  expect(t.app.session.online.phase).toBe('playing');
  const next = weeklyEventAt(event.endsAt), rules = structuredClone(t.app.session.online.rules);
  t.elapsed(event.endsAt - time + 1000);
  expect(t.app.session.online.playlist).toEqual(event); expect(t.app.session.online.rules).toEqual(rules);
  t.app.session.online.phase = 'ended';
  l.channel.deliver(hello(next)); await flush();
  expect(l.channel.sent.filter(m => m.t === 'welcome')).toHaveLength(1);
  t.service.rematch(next);
  t.sockets[1].emit({ t: 'event-info', playlist: next, serverTime: next.startsAt + 1000 }); await flush();
  expect(l.channel.sent.filter(m => m.t === 'welcome')).toHaveLength(1);
  t.sockets[0].emit({ t: 'playlist', playlist: next, serverTime: next.startsAt + 1000 }); await flush();
  expect(l.channel.sent.filter(m => m.t === 'welcome')).toHaveLength(2);
  l.channel.deliver({ t: 'start', delay: 3, maxPredictionTicks: 8 }); await flush();
  expect(t.app.session.online.phase).toBe('playing'); expect(t.app.session.online.playlist).toEqual(next);
  t.service.leave();
});

it('renews an expired host event only after explicit new-event consent and server confirmation', async () => {
  const t = setup(); t.service.host(eventRuleInputs(event, 'online'), event);
  t.sockets[0].emit({ t: 'event-info', playlist: event, serverTime: time }); await flush();
  t.sockets[1].emit({ t: 'room', code: 'ABCD', playlist: event, serverTime: time });
  t.sockets[1].emit({ t: 'peer-joined', playlist: event, serverTime: time });
  const attempt = t.attempts[0];
  attempt.options.onRoom?.('ABCD'); attempt.options.onPlaylist?.(event, time);
  const l = link(); attempt.resolve(l); await flush();
  l.channel.deliver({ t: 'welcome', cosmetics: cos });
  for (let n = 0; n < 5; n++) l.channel.deliver({ t: 'pong', n });
  await flush(); t.service.start();
  expect(t.app.session.online.phase).toBe('playing');
  t.app.session.online.phase = 'ended'; t.elapsed(event.endsAt - time + 1000);
  const next = weeklyEventAt(event.endsAt);
  t.service.rematch(next);
  expect(l.channel.sent.filter(m => m.t === 'hello')).toHaveLength(1);
  t.sockets[2].emit({ t: 'event-info', playlist: next, serverTime: next.startsAt + 1000 }); await flush();
  expect(t.sockets[1].sent).toContainEqual({ t: 'playlist', playlist: next });
  expect(l.channel.sent.filter(m => m.t === 'hello')).toHaveLength(1);
  t.sockets[1].emit({ t: 'playlist', playlist: next, serverTime: next.startsAt + 1000 }); await flush();
  expect(l.channel.sent.filter(m => m.t === 'hello')).toHaveLength(2);
  const renewedHello = l.channel.sent.filter(m => m.t === 'hello').at(-1);
  expect(renewedHello).toMatchObject({ playlist: next, rules: eventRuleInputs(next, 'online') });
  expect(t.app.session.online.phase).toBe('ended');
  l.channel.deliver({ t: 'welcome', cosmetics: cos });
  for (let n = 0; n < 5; n++) l.channel.deliver({ t: 'pong', n });
  await flush();
  expect(t.app.session.online.phase).toBe('playing'); expect(t.app.session.online.playlist).toEqual(next);
  t.service.leave();
});

it('clears pending same-week rematch consent at rollover so the new event can be chosen', async () => {
  const t = setup(), nearReset = event.endsAt - 1000;
  t.service.join('ABCD');
  t.sockets[0].emit({ t: 'joined', code: 'ABCD', role: 'guest', playlist: event, serverTime: nearReset });
  t.attempts[0].options.onPlaylist?.(event, nearReset);
  const l = link(); t.attempts[0].resolve(l); await flush();
  l.channel.deliver(hello()); await flush();
  l.channel.deliver({ t: 'start', delay: 3, maxPredictionTicks: 8 }); await flush();
  t.app.session.online.phase = 'ended';
  t.service.rematch();
  t.sockets[1].emit({ t: 'event-info', playlist: event, serverTime: nearReset }); await flush();
  expect(t.app.session.online.conn.rematch.mine).toBe(true);
  t.elapsed(1000); await vi.advanceTimersByTimeAsync(1000);
  expect(t.app.session.online.conn.rematch.mine).toBe(false);
  expect(t.app.session.online.conn.error).toBeNull();
  const next = weeklyEventAt(event.endsAt);
  t.service.rematch(next);
  expect(t.sockets[2].sent).toEqual([{ t: 'event-info' }]);
  t.service.leave();
});

const eventKey = (e: { weekId: string; eventId: string }) => ({ kind: 'event', catalogVersion: 2, weekId: e.weekId, eventId: e.eventId });
it('the event host asks for its ticket, and for the rematch ticket, with the room event (#1586)', async () => {
  const ok = <T,>(body: T): Reply<T> => ({ ok: true, status: 201, body });
  const issue = vi.fn((req: { rules: unknown }) => Promise.resolve(ok({ id: 'T', side: 0 as const, mode: 'online' as const, seed: 5, initialFrame: 0, version: 'v', expiresAt: 0, declared: {}, rules: { ...(req.rules as object), level: 1 } })));
  const tickets = { usable: () => true, issue, join: vi.fn(), rankedPass: vi.fn(), checkpoint: vi.fn(), submit: vi.fn(), status: vi.fn(), register: vi.fn(), bracket: vi.fn() } as unknown as TicketClient;
  const t = setup(tickets); t.app.session.profile = { id: 'p1' } as never;
  t.service.host(eventRuleInputs(event, 'online'), event);
  t.sockets[0].emit({ t: 'event-info', playlist: event, serverTime: time }); await flush();
  t.sockets[1].emit({ t: 'room', code: 'ABCD', playlist: event, serverTime: time });
  t.sockets[1].emit({ t: 'peer-joined', playlist: event, serverTime: time });
  const attempt = t.attempts[0];
  attempt.options.onRoom?.('ABCD'); attempt.options.onPlaylist?.(event, time);
  const l = link(); attempt.resolve(l); await flush();
  expect(issue.mock.calls[0]![0]).toMatchObject({ mode: 'online', profileId: 'p1', event: eventKey(event) });
  l.channel.deliver({ t: 'welcome', cosmetics: cos });
  for (let n = 0; n < 5; n++) l.channel.deliver({ t: 'pong', n });
  await flush(); t.service.start();
  t.app.session.online.phase = 'ended'; t.elapsed(event.endsAt - time + 1000);
  const next = weeklyEventAt(event.endsAt);
  t.service.rematch(next);
  t.sockets[2].emit({ t: 'event-info', playlist: next, serverTime: next.startsAt + 1000 }); await flush();
  t.sockets[1].emit({ t: 'playlist', playlist: next, serverTime: next.startsAt + 1000 }); await flush();
  expect(issue.mock.calls.at(-1)![0]).toMatchObject({ mode: 'online', profileId: 'p1', event: eventKey(next) });
  t.service.leave();
});
