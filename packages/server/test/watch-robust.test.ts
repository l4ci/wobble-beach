import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import { CUSTOM_DEFAULT, parseClientMsg, type WatchHead, type WatchPlayerMsg, type WatchServerMsg } from '@wobble/shared';
import { encodeInputBody, FRAME_RECORD_BYTES, writeFrameRecord, type FramePair } from '@wobble/shared/match';
import { guarded } from '../src/socket-guard';
import type { Member, RoomView } from '../src/rooms';
import { createWatchHub, type Viewer } from '../src/watch';
import { testApp } from './test-app';

// What one player, one spectator or one bad message can do to live watching (#2895): nothing to anybody else.
const look = (name: string) => ({ name, country: 'DE', color: 'orange', ball: 'ball:logo', skin: { id: 'classic', parts: [] } });
const rules = { mode: 'online', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level: 1, ballR: 22, maxTouches: 3 } as const;
const head: WatchHead = { seed: 7, sim: 7, rules, daytime: 'noon', seasons: [], looks: [look('Anna'), look('Ben')] };
const parse = (over: object) => parseClientMsg(JSON.stringify({ t: 'watch-head', signedIn: false, head: { ...head, ...over } }));
const idle = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const frames = (n: number): FramePair[] => Array.from({ length: n }, () => [idle, idle]);
const digest = (n: number): string => {
  const bytes = new DataView(new ArrayBuffer(n * 2 * FRAME_RECORD_BYTES));
  frames(n).flat().forEach((f, i) => { writeFrameRecord(bytes, i * FRAME_RECORD_BYTES, f); });
  return createHash('sha256').update(new Uint8Array(bytes.buffer)).digest('hex');
};

let now = 0;
/** A running quick match straight on the hub: `asked` holds what each side heard. */
function table(options: { showsStatus?: () => Promise<boolean> } = {}) {
  now = 0;
  const hub = createWatchHub({ now: () => now, perMatch: 9, total: 9, showsStatus: options.showsStatus ?? (async () => true) });
  const asked: { host: { on: boolean; from?: number }[]; guest: { on: boolean; from?: number }[] } = { host: [], guest: [] };
  const member = (role: 'host' | 'guest'): Member => ({ send: m => { if (m.t === 'watch') asked[role].push(m); } });
  const host = member('host'), guest = member('guest');
  const room = (over: Partial<RoomView> = {}): void => { hub.room('CODE', { host, guest, running: true, kind: 'quick', seats: { host: 's1', guest: 's2' }, ...over }); };
  room();
  const say = (from: Member, msg: WatchPlayerMsg): void => { hub.receive('CODE', from, msg); };
  const heads = (over: Partial<WatchHead> = {}): void => { for (const m of [host, guest]) say(m, { t: 'watch-head', signedIn: false, head: { ...head, ...over } }); };
  heads();
  /** `ms` of time with the server's own rhythm. */
  const pass = (ms: number): void => { for (const end = now + ms; now < end;) { now = Math.min(end, now + 250); hub.pump(); } };
  const inputs = (from: number, n: number): void => { say(host, { t: 'watch-inputs', from, n, body: encodeInputBody(frames(n)) }); };
  /** The same ticks from both sides. */
  const both = (from: number, n: number): void => { inputs(from, n); say(guest, { t: 'watch-check', from, n, digest: digest(n) }); };
  return { hub, host, guest, asked, both, room, say, heads, pass, inputs, running: () => hub.list(7).running, id: () => hub.list(7).matches[0]!.id };
}
function viewer() {
  const got: WatchServerMsg[] = [];
  const v: Viewer = { send: raw => { got.push(JSON.parse(raw) as WatchServerMsg); }, buffered: 0, close: () => {} };
  return { v, got };
}

describe('what a player may say about a match (#2895)', () => {
  it('takes the rules every online match has', () => { expect(parse({})).toMatchObject({ t: 'watch-head', head: { rules } }); });
  it.each<[string, object]>([
    ['an unknown rule', { rules: { ...rules, extra: 1 } }],
    ['a nested value', { rules: { ...rules, level: { a: [[[]]] } } }],
    ['an unknown custom rule', { rules: { ...rules, custom: { ...CUSTOM_DEFAULT, extra: {} } } }],
    ['a custom value nobody can choose', { rules: { ...rules, custom: { ...CUSTOM_DEFAULT, speed: 3 } } }],
    ['no custom rules', { rules: { ...rules, custom: undefined } }],
    ['another mode', { rules: { ...rules, mode: 'bot' } }],
    ['a ball of no size', { rules: { ...rules, ballR: 0 } }],
    ['a seed outside 32 bits', { seed: 2 ** 32 }],
    ['a sim version nobody can ask for', { sim: 1_000_000 }],
  ])('refuses %s', (_, over) => { expect(parse(over)).toBeNull(); });
});

describe('one bad message (#2895)', () => {
  it('closes only its own socket, and names nothing but the error in the log', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {}), close = vi.fn();
    guarded('signal', { close }, () => { throw new RangeError('secret text'); })();
    expect(close).toHaveBeenCalledWith(1011, 'error');
    expect(log.mock.calls.flat().join(' ')).toMatch(/signal.*RangeError/);
    expect(log.mock.calls.flat().join(' ')).not.toContain('secret');
    log.mockRestore();
  });
  it('ends only its own match when showing it fails', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {}), t = table(), first = t.id(), good = viewer();
    t.hub.open(first, { send: () => { throw new Error('gone'); }, buffered: 0, close: () => {} });
    t.both(0, 60);
    const others = [{ send: () => {} }, { send: () => {} }] as const, say = (m: Member, msg: WatchPlayerMsg): void => { t.hub.receive('OTHR', m, msg); };
    t.hub.room('OTHR', { host: others[0], guest: others[1], running: true, kind: 'quick', seats: { host: 's3', guest: 's4' } });
    for (const m of others) say(m, { t: 'watch-head', signedIn: false, head });
    t.hub.open(t.hub.list(7).matches.find(m => m.id !== first)!.id, good.v);
    say(others[0], { t: 'watch-inputs', from: 0, n: 60, body: encodeInputBody(frames(60)) }); say(others[1], { t: 'watch-check', from: 0, n: 60, digest: digest(60) });
    expect(() => { t.pass(10_000); }).not.toThrow();
    expect(good.got.map(m => m.t)).toEqual(['match', 'inputs']);
    expect(t.hub.list(7).matches.map(m => m.id)).not.toContain(first);
    log.mockRestore();
  });
});

describe('spectators and the players they watch (#2895)', () => {
  it('cost a player two messages however often they come and go', () => {
    const t = table(), id = t.id();
    for (let i = 0; i < 50; i++) { const { v } = viewer(); t.hub.open(id, v); t.pass(100); t.hub.leave(v); t.pass(100); }
    expect(t.asked.host.map(m => m.on)).toEqual([false, true]);
    t.pass(29_000);
    expect(t.asked.host, 'the stream stays on for a while').toHaveLength(2);
    t.pass(2_000);
    expect(t.asked.host.map(m => m.on)).toEqual([false, true, false]);
    expect(t.asked.guest.map(m => m.on)).toEqual([false, true, false]);
  });
});

describe('a match that is over (#2895)', () => {
  it.each(['host', 'guest'] as const)('leaves the list on the word of the %s alone', side => {
    const t = table(), id = t.id();
    t.say(t[side], { t: 'watch-end', ticks: 600 });
    expect(t.running()).toBe(0);
    expect(t.hub.open(id, viewer().v)).toBe('not-found');
  });
  it.each(['host', 'guest'] as const)('leaves the list when the %s is gone for a minute, not before', side => {
    const t = table();
    t.room({ [side]: null });
    t.pass(59_000); expect(t.running()).toBe(1);
    t.pass(1_500); expect(t.running()).toBe(0);
  });
  it('stays when the player comes back in time', () => {
    const t = table();
    t.room({ guest: null }); t.pass(50_000); t.room(); t.pass(60_000);
    expect(t.running()).toBe(1);
  });
  it('is not taken for a new one when the other player leaves before the host reports the end', () => {
    const t = table(), { v, got } = viewer();
    t.hub.open(t.id(), v); t.both(0, 60);
    t.say(t.guest, { t: 'watch-end', ticks: 60 }); t.room({ guest: null });
    expect(t.running()).toBe(0);
    t.pass(1_000);
    expect(got, 'its last ticks still have their time').toEqual([]);
    t.pass(5_000);
    expect(got.map(m => m.t)).toEqual(['match', 'inputs', 'end']);
  });
  it('gives way to the rematch in the same room', () => {
    const t = table();
    t.say(t.host, { t: 'watch-end', ticks: 60 }); t.heads({ seed: 8 });
    expect(t.running()).toBe(1);
  });
  it('waits for a long rest and says at the end that it is over', () => {
    const t = table(), { v, got } = viewer();
    t.hub.open(t.id(), v);
    for (const m of [t.host, t.guest]) t.say(m, { t: 'watch-end', ticks: 3_600 });
    // The rest takes longer than the 15 seconds a silent end may.
    for (let from = 0; from < 3_600; from += 600) { t.pass(4_000); t.both(from, 600); }
    t.pass(8_000);
    expect(got[0]).toMatchObject({ t: 'match', to: 3_600 });
    expect(got.filter(m => m.t === 'inputs')).toHaveLength(6);
    expect(got.at(-1)).toEqual({ t: 'end', reason: 'over' });
  });
});

describe('the account of a player (#2895)', () => {
  it('corrects what the head said, in both directions', () => {
    const t = table();
    t.say(t.host, { t: 'watch-account', signedIn: true }); expect(t.running()).toBe(0);
    t.say(t.host, { t: 'watch-account', signedIn: false }); expect(t.running()).toBe(1);
  });
});

describe('spectator sockets (#2895)', () => {
  let app: FastifyInstance | undefined;
  afterEach(async () => { await app?.close(); app = undefined; });
  it('lose their place when they name no match', async () => {
    app = await testApp({ watch: { openMs: 100 } }); await app.ready();
    const ws: WebSocket = await app.injectWS('/watch');
    expect(await new Promise(resolve => { ws.on('close', code => { resolve(code); }); })).toBe(1000);
  });
  it('get as many places per address when the server is nearly full as when it is empty', async () => {
    app = await testApp({ watch: { total: 10, perIp: 10 } }); await app.ready();
    for (let i = 0; i < 10; i++) await app.injectWS('/watch');
    await expect(app.injectWS('/watch')).rejects.toThrow(/429/);
  });
  it('see a tick at least 5 seconds after it was played, the last of a part too', () => {
    const t = table(), { v, got } = viewer();
    t.hub.open(t.id(), v); t.both(0, 60);   // the part arrives with its last tick
    now += 4_999; t.hub.pump(); expect(got).toEqual([]);
    now += 1; t.hub.pump(); expect(got.map(m => m.t)).toEqual(['match', 'inputs']);
  });
});
