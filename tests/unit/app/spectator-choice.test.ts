import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSignalLifecycle } from '../../../src/app/online/signal-lifecycle';
import { createOnlineService, type OnlineDeps } from '../../../src/app/online-service';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import type { PeerLink } from '../../../src/net/webrtc';
import type { ConnectOptions } from '../../../src/net/webrtc';
import { seededRng } from '../../../src/sim/rng';
import { fakeLink } from '../net/fake-channel';
import { fakeSignaling, type FakeSignaling } from '../net/fake-webrtc';

// Who may watch a private match (#2895): the host's choice on its way to the server and to the guest.
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true })); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

type Who = 'friends' | 'none' | undefined;
const seat = (s: FakeSignaling, spectators = true): void => { s.emit({ t: 'room', code: 'ABCD', seat: 'tok', ...(spectators ? { spectators: true } : {}) } as never); };
const told = (s: FakeSignaling) => s.sent.filter(m => m.t !== 'event-info').map(m => (m.t === 'spectators' ? m.who : m.t === 'match' ? `match ${m.running}` : m.t));

describe('the choice on the signalling socket', () => {
  function setup(who: Who, host = true) {
    const sockets: FakeSignaling[] = [];
    const life = createSignalLifecycle({ connect: () => { const s = fakeSignaling(); sockets.push(s); return s; }, isHost: () => host, running: () => true, spectators: () => who });
    life.open();
    return { life, sockets };
  }

  it.each(['friends', 'none'] as const)('goes to the server once, before it hears of the match (%s)', who => {
    const { life, sockets } = setup(who);
    seat(sockets[0]!); life.announce(); life.announce();
    expect(told(sockets[0]!)).toEqual([who, 'match true']);
  });

  it('goes out again on a new socket', () => {
    const { life, sockets } = setup('none');
    seat(sockets[0]!); life.announce();
    life.open(); seat(sockets[1]!); life.announce();
    expect(told(sockets[1]!)).toEqual(['none', 'match true']);
  });

  it.each([
    ['a server that does not know it', 'none', true, false], ['a match without the choice', undefined, true, true], ['a guest whom the server does not ask', 'none', false, false], ['a guest without the choice', undefined, false, true],
  ] as const)('is not sent by %s', (_, who, host, knows) => {
    const { life, sockets } = setup(who, host);
    seat(sockets[0]!, knows); life.announce();
    expect(told(sockets[0]!)).toEqual(host ? ['match true'] : []);
  });

  it('goes out once from a guest whom the server asks, who still says nothing about the match', () => {
    const { life, sockets } = setup('none', false);
    seat(sockets[0]!); life.announce(); life.announce();
    expect(told(sockets[0]!)).toEqual(['none']);
  });
});

/** Two real services in one code room over one fake link. */
async function room(rules: RuleInputs, choice: { who: Who }) {
  const link = fakeLink({ seed: 7, minLatency: 1, maxLatency: 1, jitter: 0 }), hellos: unknown[] = [];
  const make = (seed: number, extra: Partial<OnlineDeps> = {}) => {
    const attempts: { opts: ConnectOptions; resolve(l: PeerLink): void }[] = [], sockets: FakeSignaling[] = [];
    const app = createAppState({ createFxState, rng: seededRng(seed) });
    const svc = createOnlineService({
      app, signalUrl: 'ws://x', build: () => 'b', now: () => Date.now(), rng: seededRng(seed + 1), openMatch() {}, changed() {}, download() {}, startBot() {}, notify() {}, ...extra,
      net: { connectSignaling: () => { const s = fakeSignaling(); sockets.push(s); return s; }, connectPeer: opts => new Promise(resolve => { attempts.push({ opts, resolve }); }) },
    });
    return { app, svc, attempts, sockets, o: app.session.online };
  };
  const host = make(1, { spectators: () => choice.who }), guest = make(11, { spectators: () => 'friends' });
  link.ends[1].onMessage(m => { if (m.t === 'hello') hellos.push((m as { spectators?: unknown }).spectators); });
  const end = (i: 0 | 1): PeerLink => ({ channel: link.ends[i], close() {}, onClose: () => () => {}, pairType: () => Promise.resolve('host'), onWeak: () => () => {}, path: async () => ({ kind: 'lan' as const, transport: 'udp' as const }), heard: Promise.resolve(), silentMs: () => 0, remoteFingerprint: `sha-256 END${i}` });
  const run = async (ms: number) => { for (let t = 0; t < ms; t += 100) { await vi.advanceTimersByTimeAsync(100); link.advance(); } };
  host.svc.host(rules); await run(100);
  seat(host.sockets[0]!); host.attempts[0]!.opts.onRoom!('ABCD');
  guest.svc.join('ABCD'); await run(100);
  host.attempts[0]!.resolve(end(0)); guest.attempts[0]!.resolve(end(1));
  await run(3_000);
  return { host, guest, run, hellos };
}
const CUSTOM: RuleInputs = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT, on: true } };

describe('the choice of a room (#2895)', () => {
  it.each(['friends', 'none'] as const)('reaches the server and both boards before the match (%s)', async who => {
    const { host, guest } = await room(CUSTOM, { who });
    expect(told(host.sockets[0]!)[0]).toBe(who);
    expect([host.o.conn.phase, host.o.spectators, guest.o.conn.phase, guest.o.spectators]).toEqual(['found', who, 'found', who]);
  });

  it('stays what it was when the room was made, also for the rematch', async () => {
    const choice: { who: Who } = { who: 'none' }, { host, guest, run, hellos } = await room(CUSTOM, choice);
    choice.who = 'friends';
    host.svc.start(); await run(1_000);
    guest.svc.giveUp(); await run(1_000);
    guest.svc.rematch(); await run(300); host.svc.rematch(); await run(3_000);
    expect([host.o.phase, guest.o.phase]).toEqual(['playing', 'playing']);
    expect([hellos, guest.o.spectators]).toEqual([['none', 'none'], 'none']);
    expect(told(host.sockets[0]!).filter(m => m === 'friends')).toEqual([]);
  });

  it.each(['friends', 'none'] as const)('counts for standard rules too, where the room does not ask for it (%s)', async who => {
    const { host, guest } = await room({ ...CUSTOM, custom: { ...CUSTOM_DEFAULT } }, { who });
    expect(told(host.sockets[0]!)[0]).toBe(who);
    expect([host.o.spectators, guest.o.spectators]).toEqual([who, who]);
  });

  it('is not there in a game without the setting', async () => {
    const { host, guest, hellos } = await room(CUSTOM, { who: undefined });
    expect(guest.o.conn.phase).toBe('found');
    expect([hellos, host.o.spectators, guest.o.spectators]).toEqual([[undefined], undefined, undefined]);
    expect(told(host.sockets[0]!)).toEqual(['match false']);
  });

  it.each([['host', undefined, ['none']], ['guest', undefined, []], ['host', 'paid', ['none']], ['host', 'unpaid', ['none']], ['guest', 'paid', ['none']]] as const)('goes out from the host, and from both players of a tournament match (%s, %s)', async (role, bracket, said) => {
    const sockets: FakeSignaling[] = [], app = createAppState({ createFxState, rng: seededRng(1) });
    const svc = createOnlineService({ app, signalUrl: 'ws://x', build: () => 'b', now: () => Date.now(), rng: seededRng(2), openMatch() {}, changed() {}, download() {}, startBot() {}, notify() {}, spectators: () => 'none',
      net: { connectSignaling: () => { const s = fakeSignaling(); sockets.push(s); return s; }, connectPeer: () => new Promise(() => {}) } });
    svc.challenge({ code: 'ABCD', seat: 's', role, ...(bracket ? { bracket } : {}) }); await vi.advanceTimersByTimeAsync(100);
    sockets[0]!.emit({ t: 'joined', code: 'ABCD', role, seat: 'tok', ...(role === 'host' || bracket ? { spectators: true } : {}) } as never); await vi.advanceTimersByTimeAsync(2_000);
    expect(told(sockets[0]!).filter(m => m === 'none' || m === 'friends')).toEqual(said);
  });
  it('stays with a guest when the server is older and does not ask for it', async () => {
    const sockets: FakeSignaling[] = [], app = createAppState({ createFxState, rng: seededRng(1) });
    const svc = createOnlineService({ app, signalUrl: 'ws://x', build: () => 'b', now: () => Date.now(), rng: seededRng(2), openMatch() {}, changed() {}, download() {}, startBot() {}, notify() {}, spectators: () => 'none',
      net: { connectSignaling: () => { const s = fakeSignaling(); sockets.push(s); return s; }, connectPeer: () => new Promise(() => {}) } });
    svc.challenge({ code: 'ABCD', seat: 's', role: 'guest', bracket: 'unpaid' }); await vi.advanceTimersByTimeAsync(100);
    sockets[0]!.emit({ t: 'joined', code: 'ABCD', role: 'guest', seat: 'tok' } as never); await vi.advanceTimersByTimeAsync(2_000);
    expect(told(sockets[0]!)).not.toContain('none');
  });
});
