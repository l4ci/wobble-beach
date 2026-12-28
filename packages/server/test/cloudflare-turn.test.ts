import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { isIceReply, isStunUrls, type IceServerEntry, type ServerMsg } from '@wobble/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testApp } from './test-app';
import {
  loadStunUrls, loadTurnConfig, CLOUDFLARE_REUSE_SECONDS, CLOUDFLARE_SPARES, CLOUDFLARE_TTL_SECONDS, RELAY_BUDGET_BYTES, RELAY_BYTES_PER_SECOND, SEAT_HOLD_MS, TURN_SEATS_PER_ADDRESS, TURN_SEATS_PER_NETWORK, TURN_SEATS_TOTAL,
  TURN_ADDRESSES_PER_NETWORK, TURN_ADDRESSES_TOTAL, TURN_RELAY_ALLOCATIONS_MAX, TURN_REQUESTS_PER_ADDRESS, TURN_TTL_SECONDS,
} from '../src/config';
import { createRelayAccess } from '../src/relay-access';
import { memoryRelayMonthStore } from '../src/relay-month-store';
import { createRooms, type Member, type RoomsOptions } from '../src/rooms';

const KEY = 'test-key-id', SECRET = 'test-key-secret-0123456789';
const env = { TURN_PROVIDER: 'cloudflare', CLOUDFLARE_TURN_KEY_ID: KEY, CLOUDFLARE_TURN_KEY_SECRET: SECRET };

/** A local double of the Cloudflare endpoint: counts what it issued and revoked, and can fail or stay silent. */
let double: { server: Server; url: string; issued: { ttl: number; body: Record<string, unknown> }[]; revoked: string[]; auth: Set<string | undefined>; mode: 'ok' | 'refuse' | 'silent' | 'garbage'; open: number; revokeFails: boolean; };
let lines: string[];
/** Calls the server has started and not finished, body included. */
let calls = { open: 0 };
const quiet = async () => { await vi.waitFor(() => { expect(calls.open).toBe(0); }, { interval: 1 }); await new Promise(done => { setTimeout(done, 0); }); };
beforeEach(async () => {
  const server = createServer((req, res) => {
    let raw = '';
    const own = double; own.open++; res.on('close', () => { own.open--; });
    req.on('data', part => { raw += part; });
    req.on('end', () => {
      double.auth.add(req.headers.authorization);
      const revoke = /^\/v1\/turn\/keys\/test-key-id\/credentials\/([^/]+)\/revoke$/.exec(req.url!);
      if (revoke && double.revokeFails) { res.writeHead(500).end(); return; }
      if (revoke) { double.revoked.push(decodeURIComponent(revoke[1]!)); res.writeHead(204).end(); return; }
      if (req.method !== 'POST' || req.url !== '/v1/turn/keys/test-key-id/credentials/generate-ice-servers') { res.writeHead(404).end(); return; }
      if (double.mode === 'silent') return;
      if (double.mode === 'refuse') { res.writeHead(403).end(`no access for ${SECRET}`); return; }
      if (double.mode === 'garbage') { res.writeHead(201).end('{"iceServers":[]}'); return; }
      const body = JSON.parse(raw) as { ttl: number };
      double.issued.push({ ttl: body.ttl, body });
      res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({ iceServers: [
        { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.cloudflare.com:443'] },
        { urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turn:turn.cloudflare.com:80?transport=tcp'], username: `opaque-${double.issued.length}`, credential: 'c'.repeat(64) },
      ] }));
    });
  });
  await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve); });
  double = { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, issued: [], revoked: [], auth: new Set(), mode: 'ok', open: 0, revokeFails: false };
  lines = [];
  const own = calls = { open: 0 };   // a late call of the test before counts there
  const send = globalThis.fetch;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (...args) => {
    own.open++;
    try { const res = await send(...args), body = await res.text(); return new Response(body || null, { status: res.status }); } finally { own.open--; }
  });
  for (const level of ['info', 'log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation((...args) => { lines.push(args.map(String).join(' ')); });
});
afterEach(async () => {
  double.server.closeAllConnections();
  await vi.waitFor(() => { expect(double.open).toBe(0); });
  await new Promise(resolve => { setTimeout(resolve, 20); });   // late answers belong to this test's log
  vi.restoreAllMocks();
  await new Promise(resolve => { double.server.close(resolve); });
});

const turnConfig = () => { const c = loadTurnConfig(env); return { ...c, cloudflare: { ...c.cloudflare!, endpoint: double.url } }; };
const member = (address: string): Member & { address: string } => ({ address, send: () => {} });
const user = (ice?: IceServerEntry[]) => ice?.[0]?.username;
async function setup(extra: Partial<RoomsOptions> = {}, settle = true) {
  let time = 1_800_000_000_000;
  const refused = vi.fn();
  const rooms = createRooms({ now: () => time, idleMs: 60_000, turn: turnConfig(), onTurnRefused: refused, ...extra });
  if (double.mode === 'ok' && settle) await vi.waitFor(() => { expect(rooms.relayState()).not.toBe('starting'); });
  const pair = (a: Member, b: Member) => {
    const created = rooms.create(a);
    if ('error' in created) throw new Error(created.error);
    const joined = rooms.join(created.code, b);
    if ('error' in joined) throw new Error(joined.error);
    rooms.relay(a, { kind: 'ready', listener: 0 });
    return created.code;
  };
  const ask = (m: Member) => new Promise<IceServerEntry[] | undefined>(resolve => { rooms.whenTurnReady(m, () => { resolve(rooms.turn(m)); }); });
  /** Moves the clock in the 10 s steps of the server's own sweep. */
  const pass = (ms: number) => { for (let left = ms; left > 0; left -= 10_000) { time += Math.min(left, 10_000); rooms.sweep(); } };
  /** Like `pass`, and lets the calls to the double finish on the way. */
  const live = async (ms: number, step = 120_000) => {
    await quiet();
    for (let left = ms; left > 0; left -= step) { pass(Math.min(left, step)); await quiet(); }
  };
  return { rooms, refused, pair, ask, pass, live, advance: (ms: number) => { time += ms; } };
}
const spares = () => vi.waitFor(() => { expect(double.issued.length).toBeGreaterThanOrEqual(CLOUDFLARE_SPARES); });

describe('the switch between the relays (#3004)', () => {
  it('stays with our own relay until the setting names Cloudflare, also with the key set', () => {
    const own = { TURN_URLS: 'turn:relay.example:3478?transport=udp', TURN_SECRET: 'a'.repeat(32) };
    const keys = { CLOUDFLARE_TURN_KEY_ID: KEY, CLOUDFLARE_TURN_KEY_SECRET: SECRET };
    for (const TURN_PROVIDER of [undefined, '', 'own']) {
      expect(loadTurnConfig({ ...own, ...keys, TURN_PROVIDER })).toEqual(loadTurnConfig(own));
      expect(loadStunUrls({ ...own, ...keys, TURN_PROVIDER })).toEqual(['stun:relay.example:3478']);
    }
    expect(loadTurnConfig({ ...own, ...env }).urls.join()).not.toContain('relay.example');
    expect(loadStunUrls({ ...own, ...env })).toEqual(['stun:stun.cloudflare.com:3478']);
  });
  it('refuses an unknown setting and a malformed key at the start, without repeating the key', () => {
    expect(() => loadTurnConfig({ TURN_PROVIDER: 'cloudfare' })).toThrow('TURN_PROVIDER');
    expect(() => loadStunUrls({ TURN_PROVIDER: 'cloudfare' })).toThrow('TURN_PROVIDER');
    for (const bad of [{ CLOUDFLARE_TURN_KEY_ID: '../other key' }, { CLOUDFLARE_TURN_KEY_SECRET: 'has a space in it' }]) {
      const load = () => loadTurnConfig({ ...env, ...bad });
      expect(load).toThrow(Object.keys(bad)[0]);
      expect(load).not.toThrow(Object.values(bad)[0]);
    }
  });
  it('names few servers that every client accepts: UDP, and port 443 over TLS', () => {
    const { urls } = loadTurnConfig(env);
    expect(urls).toEqual(['turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp']);
    expect(isIceReply({ iceServers: [{ urls: [...urls], username: 'u'.repeat(126), credential: 'c'.repeat(64) }] })).toBe(true);
    expect(isStunUrls(loadStunUrls(env))).toBe(true);
  });
});

describe('relay access from Cloudflare (#3004)', () => {
  it('has access ready before a pair asks, and hands it out without a wait', async () => {
    const { rooms, pair } = await setup();
    await spares();
    const a = member('a'), b = member('b');
    pair(a, b);
    let answered = false;
    rooms.whenTurnReady(a, () => { answered = true; });
    expect(answered).toBe(true);
    const ice = rooms.turn(a);
    expect(ice).toEqual([{ urls: [...loadTurnConfig(env).urls], username: expect.stringMatching(/^opaque-/), credential: 'c'.repeat(64) }]);
    expect(user(rooms.turn(b))).not.toBe(user(ice));
  });
  it('sends only a lifetime: no address, name or other mark of a player', async () => {
    const { ask, pair } = await setup();
    const a = member('192.0.2.77'), b = member('192.0.2.78');
    pair(a, b); await ask(a); await ask(b);
    expect(double.issued.map(i => i.body)).toEqual(double.issued.map(() => ({ ttl: CLOUDFLARE_TTL_SECONDS })));
    expect([...double.auth]).toEqual([`Bearer ${SECRET}`]);
  });
  it('outlasts the longest match: access that is handed out holds for at least three more hours', async () => {
    const { rooms, ask, pair, pass, live } = await setup();
    const a = member('a'), b = member('b');
    pair(a, b);
    const first = user(await ask(a));
    await live((CLOUDFLARE_TTL_SECONDS - CLOUDFLARE_REUSE_SECONDS) * 1000, 300_000);
    expect(user(rooms.turn(a))).toBe(first);
    pass(10_000);
    const next = user(await ask(a));
    expect(next).toEqual(expect.any(String)); expect(next).not.toBe(first);
    expect(CLOUDFLARE_REUSE_SECONDS).toBeGreaterThanOrEqual(3 * 3600);
  });
  it('ends access soon after its last seat, and not while the match runs', async () => {
    const { rooms, ask, pair, pass } = await setup();
    const a = member('a'), b = member('b');
    pair(a, b);
    const names = [user(await ask(a)), user(await ask(b))];
    pass(TURN_TTL_SECONDS * 2000);
    expect(double.revoked).toEqual([]);
    rooms.leave(a); rooms.leave(b);
    pass(TURN_TTL_SECONDS * 1000 - 10_000);
    expect(double.revoked).toEqual([]);
    pass(20_000);
    await vi.waitFor(() => { expect([...double.revoked].sort()).toEqual([...names].sort()); });
  });
  it('says once that an access cannot be ended, without its name, and goes on trying', async () => {
    const { rooms, ask, pair, pass } = await setup();
    const a = member('a'), b = member('b'); pair(a, b);
    const name = user(await ask(a))!;
    double.revokeFails = true;
    rooms.leave(a); rooms.leave(b); pass(TURN_TTL_SECONDS * 1000);
    for (let n = 0; n < 8; n++) { pass(10_000); await quiet(); }
    expect(lines.filter(l => l.includes('not-ended'))).toEqual([JSON.stringify({ event: 'relay-access', state: 'not-ended' })]);
    expect(lines.join()).not.toContain(name);
    double.revokeFails = false; pass(10_000);
    await vi.waitFor(() => { expect(double.revoked).toEqual([name]); });
  });
  it('gives nothing to a seat without a partner', async () => {
    const { rooms, ask } = await setup();
    await spares();
    const a = member('a');
    rooms.create(a);
    expect(await ask(a)).toBeUndefined();
    expect(await ask(member('nobody'))).toBeUndefined();
  });
});

describe('the limits hold with Cloudflare too (#3004)', () => {
  it('refuses an address after its requests of the hour', async () => {
    const { rooms, refused, ask, pair } = await setup();
    const a = member('a');
    pair(a, member('b')); await ask(a);
    let served = 1;
    for (let n = 1; n < TURN_REQUESTS_PER_ADDRESS + 10; n++) if (rooms.turn(a)) served++;
    expect(served).toBe(TURN_REQUESTS_PER_ADDRESS);
    expect(refused).toHaveBeenLastCalledWith('address', 10, 'requests', 'cloudflare');
  });
  it('refuses a new address of a network, and any new address, at the same numbers', async () => {
    const network = await setup();
    for (let n = 0; n < TURN_ADDRESSES_PER_NETWORK; n++) { const m = member(`2001:db8:1:12${n.toString(16).padStart(2, '0')}::/64`); network.pair(m, member(`x${n}`)); expect(await network.ask(m)).toHaveLength(1); }
    const late = member('2001:db8:1:12ff::/64'); network.pair(late, member('y'));
    expect(await network.ask(late)).toBeUndefined();
    expect(network.refused).toHaveBeenLastCalledWith('address', 1, 'network', 'cloudflare');

    const all = await setup();
    for (let n = 0; n < TURN_ADDRESSES_TOTAL; n++) { const m = member(`a${n}`); all.pair(m, member(`b${n}`)); expect(await all.ask(m)).toHaveLength(1); }
    const issued = double.issued.length, last = member('last'); all.pair(last, member('z'));
    expect(await all.ask(last)).toBeUndefined();
    expect(all.refused).toHaveBeenLastCalledWith('global', 1, undefined, 'cloudflare');
    expect(double.issued.length - issued).toBeLessThanOrEqual(CLOUDFLARE_SPARES);
  });
  it('gives one address one access, however many rooms it opens', async () => {
    const { rooms, ask, pair } = await setup();
    const names = new Set<string | undefined>();
    for (let n = 0; n < 20; n++) { const a = member('same'), b = member('same'); pair(a, b); names.add(user(await ask(a))); names.add(user(await ask(b))); rooms.leave(a); rooms.leave(b); }
    expect(names.size).toBe(1);
  });
});

describe('Cloudflare gives no access (#3004)', () => {
  it.each(['refuse', 'garbage'] as const)('%s: answers at once without a relay, says so in the log and the state, and recovers', async mode => {
    double.mode = mode;
    const { rooms, pair, ask, pass } = await setup();
    await vi.waitFor(() => { expect(rooms.relayState()).toBe('failing'); });
    const a = member('a'); pair(a, member('b'));
    let answered = false;
    rooms.whenTurnReady(a, () => { answered = true; });
    expect(answered).toBe(true);
    expect(rooms.turn(a)).toBeUndefined();
    expect(lines.filter(l => l.includes('relay-access'))).toEqual([JSON.stringify({ event: 'relay-access', state: 'failing', reason: mode === 'refuse' ? 'http-403' : 'answer' })]);
    expect(lines.join('\n')).not.toMatch(new RegExp(`${SECRET}|${KEY}`));
    double.mode = 'ok';
    pass(60_000);
    await vi.waitFor(() => { expect(rooms.relayState()).toBe('ok'); });
    expect(await ask(a)).toHaveLength(1);
    expect(lines.at(-1)).toBe(JSON.stringify({ event: 'relay-access', state: 'ok' }));
  });
  it('holds an answer for at most half a second when Cloudflare stays silent', async () => {
    double.mode = 'silent';
    const { pair, ask } = await setup();
    const a = member('a'); pair(a, member('b'));
    const start = performance.now();
    expect(await ask(a)).toBeUndefined();
    expect(performance.now() - start).toBeLessThan(1_000);   // the client itself waits up to 2 s
  });
  it('works without a key: no call, and the state says it', async () => {
    const c = loadTurnConfig({ TURN_PROVIDER: 'cloudflare' });
    const { rooms, pair, ask } = await setup({ turn: { ...c, cloudflare: { ...turnConfig().cloudflare, keyId: '', keySecret: '' } } });
    await vi.waitFor(() => { expect(rooms.relayState()).toBe('failing'); });
    const a = member('a'); pair(a, member('b'));
    expect(await ask(a)).toBeUndefined();
    expect(rooms.relayState()).toBe('failing');
    expect(double.auth.size).toBe(0);
  });
});

describe('the traffic of the month (#3004)', () => {
  const at = Date.UTC(2027, 0, 15, 8);   // the clock of `setup`
  const stored = async (bytes: number) => { const months = memoryRelayMonthStore(); await months.add(at, bytes, RELAY_BUDGET_BYTES); return months; };
  const SEAT = CLOUDFLARE_TTL_SECONDS * RELAY_BYTES_PER_SECOND;

  it('books what an access may still use when it is handed out, and stops at the limit', async () => {
    const months = await stored(RELAY_BUDGET_BYTES - 1.5 * SEAT);
    const { rooms, refused, pair, ask, pass } = await setup({ relayMonths: months });
    const a = member('a'), b = member('b'); pair(a, b);
    expect(await ask(a)).toHaveLength(1); pass(10_000);
    expect(rooms.relayState()).toBe('ok');
    expect(await ask(b)).toHaveLength(1); pass(10_000);
    expect(rooms.relayState()).toBe('used-up');
    expect(rooms.turn(a)).toBeUndefined();
    expect(refused).toHaveBeenLastCalledWith('global', 1, 'budget', 'cloudflare');
    expect(rooms.relay(a, { kind: 'offer', sdp: 'v=0' })).toBe(true);   // the direct match goes on
  });
  it('keeps running matches in the sum over a stop and over a crash', async () => {
    for (const crash of [false, true]) {
      const months = memoryRelayMonthStore();
      const first = await setup({ relayMonths: months });
      const a = member('a'), b = member('b'); first.pair(a, b); await first.ask(a); await first.ask(b);
      first.pass(20_000); await Promise.resolve(); await Promise.resolve();
      if (!crash) await first.rooms.close();
      const kept = (await months.read(at))!.bytes;
      expect(kept).toBeGreaterThanOrEqual(2 * SEAT * 0.99);
      const second = await setup({ relayMonths: months });
      second.pass(60_000); await Promise.resolve();
      expect((await months.read(at))!.bytes).toBeGreaterThanOrEqual(kept);
    }
  });
  it('gives back what an ended access did not use', async () => {
    const months = memoryRelayMonthStore();
    const { rooms, pair, ask, pass } = await setup({ relayMonths: months });
    const a = member('a'), b = member('b'); pair(a, b); await ask(a); await ask(b);
    pass(240_000); rooms.leave(a); rooms.leave(b); pass(TURN_TTL_SECONDS * 1000 + 60_000);
    await rooms.close();
    const { bytes } = (await months.read(at))!;
    expect(bytes).toBeGreaterThanOrEqual(240 * 2 * RELAY_BYTES_PER_SECOND);
    expect(bytes).toBeLessThan(0.05 * SEAT);
  });
  it('leaves room below 1,000 GB for a billing month that spans two calendar months, for every seat', () => {
    const running = TURN_SEATS_TOTAL * SEAT;
    expect(2 * (RELAY_BUDGET_BYTES + running)).toBeLessThan(1000e9);
  });
  it('starts again with a new month', async () => {
    const { rooms, pair, ask, live, pass } = await setup({ relayMonths: await stored(RELAY_BUDGET_BYTES) });
    expect(rooms.relayState()).toBe('used-up');
    pass(17 * 24 * 3600_000); await live(120_000);
    await vi.waitFor(() => { expect(rooms.relayState()).toBe('ok'); });
    const a = member('a'); pair(a, member('b'));
    expect(await ask(a)).toHaveLength(1);
  });
  it('gives no relay until the stored sum is known, and asks for it again', async () => {
    const real = memoryRelayMonthStore();
    let up = false;
    const { rooms, pair, ask, pass } = await setup({ relayMonths: { ...real, add: async (...args) => { if (!up) throw new Error('database down'); return real.add(...args); } } }, false);
    const a = member('a'); pair(a, member('b'));
    expect(await ask(a)).toBeUndefined();
    expect(rooms.relayState()).toBe('starting');
    up = true; pass(60_000);
    await vi.waitFor(() => { expect(rooms.relayState()).toBe('ok'); });
    expect(lines).toContain(JSON.stringify({ event: 'relay-budget', state: 'not-stored' }));
    expect(await ask(a)).toHaveLength(1);
  });
  it('holds up nobody when a write hangs or fails, and loses no bytes', async () => {
    const real = memoryRelayMonthStore();
    let mode: 'ok' | 'hang' | 'fail' = 'ok', release = () => {};
    const { rooms, pair, ask, pass } = await setup({ relayMonths: { ...real, add: async (...args) => {
      if (mode === 'hang') await new Promise<void>(resolve => { release = resolve; });
      if (mode === 'fail') throw new Error('database down');
      return real.add(...args);
    } } });
    const a = member('a'), b = member('b'); pair(a, b); await ask(a); await ask(b);
    mode = 'hang'; pass(120_000);
    expect(rooms.turn(a)).toHaveLength(1);
    mode = 'fail'; release(); await new Promise(resolve => { setTimeout(resolve, 5); });
    pass(120_000); await new Promise(resolve => { setTimeout(resolve, 5); });
    expect(rooms.turn(b)).toHaveLength(1);
    mode = 'ok'; await rooms.close();
    expect((await real.read(at))!.bytes).toBeGreaterThanOrEqual(2 * SEAT * 0.99);
  });
  it('does not repeat a failed write that gives bytes back', async () => {
    const real = memoryRelayMonthStore();
    let fail = false;
    const { rooms, pair, ask, pass } = await setup({ relayMonths: { ...real, add: async (...args) => {
      const sum = await real.add(...args);   // stored, and the answer is lost
      if (fail && args[1] < 0) { fail = false; throw new Error('connection lost'); }
      return sum;
    } } });
    const others = [member('c'), member('d')] as const; pair(...others); for (const m of others) await ask(m);
    const a = member('a'), b = member('b'); pair(a, b); await ask(a); await ask(b);
    pass(70_000); await new Promise(done => { setTimeout(done, 5); });
    fail = true; rooms.leave(a); rooms.leave(b);
    for (let n = 0; n < 5; n++) { pass(60_000); await new Promise(done => { setTimeout(done, 5); }); }
    expect(fail).toBe(false);
    await rooms.close();
    expect((await real.read(at))!.bytes).toBeGreaterThanOrEqual(2 * SEAT * 0.98);   // the two seats that are still there
  });
  it('says which relay is in use', async () => {
    expect((await setup()).rooms.relayProvider).toBe('cloudflare');
    const own = { now: () => at, idleMs: 1 };
    expect(createRooms({ ...own, turn: { urls: ['turn:relay.example:3478'], secret: 'a'.repeat(32) } }).relayProvider).toBe('own');
    expect(createRooms(own).relayProvider).toBeNull();
  });
});

describe('a seat keeps its access as long as its match can run (#3004)', () => {
  async function running() {
    const months = memoryRelayMonthStore(), all = await setup({ relayMonths: months });
    const a = member('a'), b = member('b'); all.pair(a, b); all.rooms.setMatch(a, true);
    const names = [user(await all.ask(a))!, user(await all.ask(b))!];
    return { ...all, a, b, names };
  }
  it('one lost socket: both seats count while the other player is in the room, and the access stays', async () => {
    const { rooms, a, b, live } = await running();
    rooms.leave(b, true);
    for (let n = 1; n <= 12; n++) { rooms.playing(a); await live(50_000, 50_000); }
    expect(rooms.has(a)).toBe(true);
    expect(rooms.relaySeats()).toBe(2);
    expect(double.revoked).toEqual([]);
  });
  it('both sockets lost: the seats count for 15 minutes more, the access stays', async () => {
    const { rooms, a, b, live } = await running();
    rooms.leave(a, true); rooms.leave(b, true);
    await live(SEAT_HOLD_MS - 60_000);
    expect(rooms.relaySeats()).toBe(2);
    await live(120_000);
    expect(rooms.relaySeats()).toBe(0);
    await live(3600_000, 300_000);
    expect(double.revoked).toEqual([]);
  });
  it('a room that expires with one player in it starts the same 15 minutes', async () => {
    const { rooms, a, b, live } = await running();
    rooms.leave(a, true); await live(120_000);
    expect(rooms.has(b)).toBe(false);
    expect(rooms.relaySeats()).toBe(2);
    await live(SEAT_HOLD_MS);
    expect(rooms.relaySeats()).toBe(0);
    expect(double.revoked).toEqual([]);
  });
  it.each(['during the match', 'on the result screen'])('a rematch after a socket was lost %s stays counted and keeps its access', async when => {
    const { rooms, a, b, live } = await running();
    if (when === 'during the match') { rooms.leave(b, true); rooms.setMatch(a, false); } else { rooms.setMatch(a, false); rooms.leave(b, true); }
    rooms.setMatch(a, true);
    for (let n = 1; n <= 12; n++) { rooms.playing(a); await live(50_000, 50_000); }
    expect(rooms.relaySeats()).toBe(2);
    expect(double.revoked).toEqual([]);
  });
  it('a player who leaves frees both seats at once, also after the other one lost the socket', async () => {
    const plain = await running();
    plain.rooms.leave(plain.a); expect(plain.rooms.relaySeats()).toBe(0);
    const lost = await running();
    lost.rooms.leave(lost.a, true); expect(lost.rooms.relaySeats()).toBe(2);
    lost.rooms.leave(lost.b); expect(lost.rooms.relaySeats()).toBe(0);
  });
  it('ends the access after the longest match', async () => {
    const { rooms, a, b, names, live } = await running();
    rooms.leave(a, true); rooms.leave(b, true);
    for (let n = 1; n <= 35; n++) await live(300_000, 300_000);
    expect(double.revoked).toEqual([]);   // 2 h 55 min
    for (let n = 36; n <= 38; n++) await live(300_000, 300_000);
    await vi.waitFor(() => { expect([...double.revoked].sort()).toEqual([...names].sort()); });
  });
  it('frees the seats of a room that expires', async () => {
    const { rooms, ask, pass } = await setup();
    const a = member('a'), b = member('b'), created = rooms.create(a);
    if ('error' in created) throw new Error(created.error);
    rooms.join(created.code, b); pass(20_000);   // no signal: the pairing alone gives access after ten seconds
    await ask(a); await ask(b);
    expect(rooms.relaySeats()).toBe(2);
    pass(60_000);
    expect(rooms.has(a)).toBe(false);
    expect(rooms.relaySeats()).toBe(0);
  });
  it('counts a player who comes back once', async () => {
    const all = await setup();
    const a = member('a'), b = member('b');
    const created = all.rooms.create(a); if ('error' in created) throw new Error(created.error);
    const joined = all.rooms.join(created.code, b); if ('error' in joined) throw new Error(joined.error);
    all.rooms.relay(a, { kind: 'ready', listener: 0 }); all.rooms.setMatch(a, true);
    await all.ask(a); await all.ask(b);
    all.rooms.leave(b, true);
    const back = member('b'); all.rooms.join(created.code, back, joined.seat); all.rooms.relay(back, { kind: 'ready', listener: 0 });
    expect(await all.ask(back)).toHaveLength(1);
    expect(all.rooms.relaySeats()).toBe(2);
  });
});

describe('limits per address and in total (#3004)', () => {
  it('serves the seats of one address up to the limit, and again when one is free', async () => {
    const { rooms, refused, pair, ask } = await setup();
    const seats: Member[] = [];
    for (let n = 0; n <= TURN_SEATS_PER_ADDRESS; n++) { const m = member('same'); pair(m, member(`other${n}`)); seats.push(m); }
    for (const m of seats.slice(0, -1)) expect(await ask(m)).toHaveLength(1);
    expect(await ask(seats.at(-1)!)).toBeUndefined();
    expect(refused).toHaveBeenLastCalledWith('address', 1, 'seats', 'cloudflare');
    rooms.leave(seats[0]!);
    expect(await ask(seats.at(-1)!)).toHaveLength(1);
  });
  it('limits a wider network too', async () => {
    const { rooms, refused, pair, ask } = await setup();
    const seats: Member[] = [];
    for (let n = 0; n <= TURN_SEATS_PER_NETWORK; n++) { const m = member(`2001:db8:1:${(n % 4).toString(16)}::/64`); pair(m, member(`other${n}`)); seats.push(m); }
    for (const m of seats.slice(0, -1)) expect(await ask(m)).toHaveLength(1);
    expect(await ask(seats.at(-1)!)).toBeUndefined();
    expect(refused).toHaveBeenLastCalledWith('address', 1, 'seats', 'cloudflare');
    const next = member('2001:db8:2::/64'); pair(next, member('x'));
    expect(await ask(next)).toHaveLength(1);
    rooms.leave(seats[0]!);
    expect(await ask(seats.at(-1)!)).toHaveLength(1);
  });
  it('lets a school play six hours on 22 days below the limit of the month', () => {
    for (const seats of [TURN_SEATS_PER_ADDRESS, TURN_SEATS_PER_NETWORK]) expect(seats * 22 * 6 * 3600 * RELAY_BYTES_PER_SECOND).toBeLessThan(RELAY_BUDGET_BYTES);
  });
});

describe('our own relay takes over (#3004)', () => {
  const at = Date.UTC(2027, 0, 15, 8);
  const OWN = { urls: ['turn:relay.example:3478?transport=udp'], secret: 'a'.repeat(32) };
  const both = () => ({ ...turnConfig(), fallback: OWN });
  const urls = (ice?: IceServerEntry[]) => ice?.[0]?.urls;
  const full = async () => { const months = memoryRelayMonthStore(); await months.add(at, RELAY_BUDGET_BYTES, RELAY_BUDGET_BYTES); return months; };
  const relays = () => lines.filter(l => l.includes('relay-provider'));

  it('loads our own relay beside Cloudflare, when it is set up', () => {
    expect(loadTurnConfig({ ...env, TURN_URLS: OWN.urls[0], TURN_SECRET: OWN.secret }).fallback).toEqual(OWN);
    expect(loadTurnConfig(env).fallback).toBeUndefined();
  });
  it('at the limit of the month: new access comes from our own relay, running matches keep theirs', async () => {
    const months = memoryRelayMonthStore(); await months.add(at, RELAY_BUDGET_BYTES - 1.5 * CLOUDFLARE_TTL_SECONDS * RELAY_BYTES_PER_SECOND, RELAY_BUDGET_BYTES);
    const { rooms, refused, pair, ask, pass, live } = await setup({ turn: both(), relayMonths: months });
    const a = member('a'), b = member('b'), c = member('c'), d = member('d'); pair(a, b); pair(c, d);
    expect(urls(await ask(a))![0]).toContain('turn.cloudflare.com'); await ask(b); pass(20_000);
    expect(rooms.relayState()).toBe('fallback');
    expect(rooms.relayProvider).toBe('own');
    expect(urls(await ask(c))).toEqual(OWN.urls); expect(urls(await ask(d))).toEqual(OWN.urls);
    await live(600_000);
    expect(double.revoked).toEqual([]);
    expect(refused).not.toHaveBeenCalled();
    expect(relays()).toEqual([JSON.stringify({ event: 'relay-provider', relay: 'own' })]);
  });
  it('stays with our own relay for the rest of the month, also when matches end and after a restart', async () => {
    const months = memoryRelayMonthStore(); await months.add(at, RELAY_BUDGET_BYTES - 1.5 * CLOUDFLARE_TTL_SECONDS * RELAY_BYTES_PER_SECOND, RELAY_BUDGET_BYTES);
    const first = await setup({ turn: both(), relayMonths: months });
    const a = member('a'), b = member('b'); first.pair(a, b); await first.ask(a); await first.ask(b); first.pass(20_000);
    first.rooms.leave(a); first.rooms.leave(b); await first.live(1200_000);
    expect(first.rooms.relayState()).toBe('fallback');
    await first.rooms.close();
    const second = await setup({ turn: both(), relayMonths: months }); second.pass(10_000);
    expect(second.rooms.relayState()).toBe('fallback');
    const c = member('c'); second.pair(c, member('d'));
    expect(urls(await second.ask(c))).toEqual(OWN.urls);
  });
  it('goes back to Cloudflare with the new month', async () => {
    const { rooms, pair, ask, pass, live } = await setup({ turn: both(), relayMonths: await full() });
    pass(10_000); expect(rooms.relayState()).toBe('fallback');
    pass(17 * 24 * 3600_000); await live(120_000);
    expect(rooms.relayState()).toBe('ok');
    const a = member('a'); pair(a, member('b'));
    expect(urls(await ask(a))![0]).toContain('turn.cloudflare.com');
    expect(relays().at(-1)).toBe(JSON.stringify({ event: 'relay-provider', relay: 'cloudflare' }));
  });
  it('counts no access of our own relay for the month', async () => {
    const months = await full();
    const { rooms, pair, ask, live } = await setup({ turn: both(), relayMonths: months });
    const a = member('a'), b = member('b'); pair(a, b); rooms.setMatch(a, true);
    await ask(a); await ask(b); await live(1200_000);
    expect(rooms.relaySeats()).toBe(0);
    await rooms.close();
    expect((await months.read(at))!.bytes).toBe(RELAY_BUDGET_BYTES);
  });
  it('takes over when Cloudflare gives no access, asks it again only after a pause, and goes back', async () => {
    double.mode = 'refuse';
    const { rooms, pair, ask, pass, live } = await setup({ turn: both() }, false);
    await quiet();
    expect(rooms.relayState()).toBe('fallback');
    const a = member('a'), b = member('b'); pair(a, b);
    const before = vi.mocked(globalThis.fetch).mock.calls.length;
    for (let n = 0; n < 10; n++) expect(urls(await ask(a))).toEqual(OWN.urls);
    pass(20_000); await quiet();
    expect(vi.mocked(globalThis.fetch).mock.calls.length).toBe(before);
    double.mode = 'ok'; await live(20_000, 10_000);
    expect(rooms.relayState()).toBe('ok');
    expect(urls(await ask(b))![0]).toContain('turn.cloudflare.com');
  });
  it('a full relay of our own refuses nobody at Cloudflare', async () => {
    const refused = vi.fn(), relays = createRelayAccess(both(), () => at, refused, () => TURN_RELAY_ALLOCATIONS_MAX);
    await vi.waitFor(() => { expect(relays.state()).toBe('ok'); });
    expect(urls(relays.issue('a', undefined, undefined, '1:host'))![0]).toContain('turn.cloudflare.com');
    expect(refused).not.toHaveBeenCalled();
    double.mode = 'refuse';
    const own = createRelayAccess(both(), () => at, refused, () => TURN_RELAY_ALLOCATIONS_MAX);
    await vi.waitFor(() => { expect(own.state()).toBe('fallback'); });
    expect(own.issue('a', undefined, undefined, '1:host')).toBeUndefined();
    expect(refused).toHaveBeenLastCalledWith('global', 1, undefined, 'own');
  });
  it('serves a player in the same request when Cloudflare has nothing to give yet', async () => {
    const { rooms, refused, pair, ask } = await setup({ turn: both() });
    await spares();
    double.mode = 'silent';
    const got: IceServerEntry[][] = [];
    for (let n = 0; n <= CLOUDFLARE_SPARES; n++) { const m = member(`m${n}`); pair(m, member(`o${n}`)); got.push((await ask(m))!); }
    expect(rooms.relayState()).toBe('ok');   // the open call has not failed yet
    expect(got.map(ice => urls(ice)![0]!.includes('cloudflare'))).toEqual([...Array<boolean>(CLOUDFLARE_SPARES).fill(true), false]);
    expect(urls(got.at(-1))).toEqual(OWN.urls);
    expect(refused).not.toHaveBeenCalled();
  });
  it('gives a player whom a limit at Cloudflare refused no access from our own relay', async () => {
    const { refused, pair, ask } = await setup({ turn: both() });
    let last: IceServerEntry[] | undefined;
    for (let n = 0; n <= TURN_SEATS_PER_ADDRESS; n++) { const m = member('same'); pair(m, member(`o${n}`)); last = await ask(m); }
    expect(last).toBeUndefined();
    expect(refused).toHaveBeenLastCalledWith('address', 1, 'seats', 'cloudflare');
  });
  it('keeps the limits of our own relay while it has taken over', async () => {
    const { rooms, refused, pair, ask, pass } = await setup({ turn: both(), relayMonths: await full() });
    pass(10_000);
    const a = member('a'); pair(a, member('b'));
    for (let n = 0; n < TURN_REQUESTS_PER_ADDRESS; n++) expect(urls(await ask(a))).toEqual(OWN.urls);
    expect(await ask(a)).toBeUndefined();
    expect(rooms.relayState()).toBe('fallback');
    expect(refused).toHaveBeenLastCalledWith('address', 1, 'requests', 'own');
  });
  it('serves from our own relay while the stored sum is unknown', async () => {
    const { rooms, pair, ask } = await setup({ turn: both(), relayMonths: { ...memoryRelayMonthStore(), add: () => new Promise(() => {}) } }, false);
    const a = member('a'); pair(a, member('b'));
    expect(urls(await ask(a))).toEqual(OWN.urls);
    expect(rooms.relayState()).toBe('starting');
  });
});

describe('Cloudflare over signaling (#3004)', () => {
  it('names the STUN server, hands out access and shows the state in the health check', async () => {
    const app = await testApp({ turn: turnConfig(), stunUrls: loadStunUrls(env) });
    try {
      await app.ready(); await spares();
      const connect = async () => {
        const inbox: ServerMsg[] = [], ws = await app.injectWS('/signal', {}, { onInit: s => { s.on('message', raw => inbox.push(JSON.parse(String(raw)) as ServerMsg)); } });
        const next = <T extends ServerMsg['t']>(t: T) => vi.waitFor(() => { const at = inbox.findIndex(m => m.t === t); if (at < 0) throw new Error(`no ${t}`); return inbox.splice(at, 1)[0] as Extract<ServerMsg, { t: T }>; });
        return { send: (m: unknown) => { ws.send(JSON.stringify(m)); }, next, close: () => { ws.terminate(); } };
      };
      const a = await connect(), b = await connect();
      expect(await a.next('stun')).toEqual({ t: 'stun', urls: ['stun:stun.cloudflare.com:3478'] });
      a.send({ t: 'create' }); b.send({ t: 'join', code: (await a.next('room')).code }); await b.next('joined');
      b.send({ t: 'signal', data: { kind: 'ready', listener: 0 } }); await a.next('signal');
      b.send({ t: 'turn', request: 1 });
      const answer = await b.next('turn');
      expect(answer).toMatchObject({ request: 1, ice: [{ username: expect.stringMatching(/^opaque-/) }] });
      expect((await app.inject('/healthz')).json()).toMatchObject({ status: 'ok', relay: 'ok' });
      expect(lines.join('\n')).not.toMatch(new RegExp(`${SECRET}|${KEY}|opaque-`));
      a.close(); b.close();
    } finally { await app.close(); }
  });
});
