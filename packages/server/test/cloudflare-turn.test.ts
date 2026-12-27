import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { isIceReply, isStunUrls, type IceServerEntry, type ServerMsg } from '@wobble/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testApp } from './test-app';
import {
  loadStunUrls, loadTurnConfig, CLOUDFLARE_REUSE_SECONDS, CLOUDFLARE_SPARES, CLOUDFLARE_TTL_SECONDS, RELAY_BUDGET_BYTES, RELAY_BYTES_PER_SECOND,
  TURN_ADDRESSES_PER_NETWORK, TURN_ADDRESSES_TOTAL, TURN_REQUESTS_PER_ADDRESS, TURN_TTL_SECONDS,
} from '../src/config';
import { memoryRelayMonthStore, type RelayMonthStore } from '../src/relay-month-store';
import { createRooms, type Member, type RoomsOptions } from '../src/rooms';

const KEY = 'test-key-id', SECRET = 'test-key-secret-0123456789';
const env = { TURN_PROVIDER: 'cloudflare', CLOUDFLARE_TURN_KEY_ID: KEY, CLOUDFLARE_TURN_KEY_SECRET: SECRET };

/** A local double of the Cloudflare endpoint: counts what it issued and revoked, and can fail or stay silent. */
let double: { server: Server; url: string; issued: { ttl: number; body: Record<string, unknown> }[]; revoked: string[]; auth: Set<string | undefined>; mode: 'ok' | 'refuse' | 'silent' | 'garbage'; open: number };
let lines: string[];
beforeEach(async () => {
  const server = createServer((req, res) => {
    let raw = '';
    double.open++; res.on('close', () => { double.open--; });
    req.on('data', part => { raw += part; });
    req.on('end', () => {
      double.auth.add(req.headers.authorization);
      const revoke = /^\/v1\/turn\/keys\/test-key-id\/credentials\/([^/]+)\/revoke$/.exec(req.url!);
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
  double = { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, issued: [], revoked: [], auth: new Set(), mode: 'ok', open: 0 };
  lines = [];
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
  return { rooms, refused, pair, ask, pass, advance: (ms: number) => { time += ms; } };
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
    const { rooms, ask, pair, pass } = await setup();
    const a = member('a'), b = member('b');
    pair(a, b);
    const first = user(await ask(a));
    pass((CLOUDFLARE_TTL_SECONDS - CLOUDFLARE_REUSE_SECONDS) * 1000);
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
    expect(refused).toHaveBeenLastCalledWith('address', 10, 'requests');
  });
  it('refuses a new address of a network, and any new address, at the same numbers', async () => {
    const network = await setup();
    for (let n = 0; n < TURN_ADDRESSES_PER_NETWORK; n++) { const m = member(`2001:db8:1:12${n.toString(16).padStart(2, '0')}::/64`); network.pair(m, member(`x${n}`)); expect(await network.ask(m)).toHaveLength(1); }
    const late = member('2001:db8:1:12ff::/64'); network.pair(late, member('y'));
    expect(await network.ask(late)).toBeUndefined();
    expect(network.refused).toHaveBeenLastCalledWith('address', 1, 'network');

    const all = await setup();
    for (let n = 0; n < TURN_ADDRESSES_TOTAL; n++) { const m = member(`a${n}`); all.pair(m, member(`b${n}`)); expect(await all.ask(m)).toHaveLength(1); }
    const issued = double.issued.length, last = member('last'); all.pair(last, member('z'));
    expect(await all.ask(last)).toBeUndefined();
    expect(all.refused).toHaveBeenLastCalledWith('global', 1);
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
    const { rooms, pair, ask } = await setup({ turn: { ...c, cloudflare: { ...c.cloudflare!, endpoint: double.url } } });
    const a = member('a'); pair(a, member('b'));
    expect(await ask(a)).toBeUndefined();
    expect(rooms.relayState()).toBe('failing');
    expect(double.auth.size).toBe(0);
  });
});

describe('the free traffic of the month (#3004)', () => {
  const at = Date.UTC(2027, 0, 15, 8);   // the clock of `setup`
  const usedUp = async () => { const months = memoryRelayMonthStore(); await months.add(at, RELAY_BUDGET_BYTES, RELAY_BUDGET_BYTES); return months; };

  it('counts every seat with access, keeps the sum over a restart and stops before the free amount', async () => {
    const months = memoryRelayMonthStore();
    await months.add(at, RELAY_BUDGET_BYTES - 60 * RELAY_BYTES_PER_SECOND, RELAY_BUDGET_BYTES);   // half a minute of two seats is left
    const { rooms, refused, pair, ask, pass } = await setup({ relayMonths: months });
    const a = member('a'), b = member('b'); pair(a, b);
    expect(await ask(a)).toHaveLength(1); expect(await ask(b)).toHaveLength(1);
    pass(20_000);
    expect(rooms.relayState()).toBe('ok');
    pass(10_000);
    expect(rooms.relayState()).toBe('used-up');
    expect(rooms.turn(a)).toBeUndefined();
    expect(refused).toHaveBeenLastCalledWith('global', 1, 'budget');
    expect(rooms.relay(a, { kind: 'offer', sdp: 'v=0' })).toBe(true);   // the direct match goes on
    expect(lines).toContain(JSON.stringify({ event: 'relay-budget', state: 'used-up', estimateGb: 450 }));
    await rooms.close();
    expect(await months.read(at)).toEqual({ month: '2027-01', bytes: RELAY_BUDGET_BYTES, limit: RELAY_BUDGET_BYTES });
    const again = await setup({ relayMonths: months });
    expect(again.rooms.relayState()).toBe('used-up');
  });
  it('leaves room below 1,000 GB for a billing month that spans two calendar months', () => {
    const running = TURN_ADDRESSES_TOTAL * CLOUDFLARE_TTL_SECONDS * RELAY_BYTES_PER_SECOND;   // every address plays on until its access runs out
    expect(2 * RELAY_BUDGET_BYTES + running).toBeLessThan(1000e9);
  });
  it('writes at least once a minute, so a crash loses no more', async () => {
    const months = memoryRelayMonthStore();
    const { pair, ask, pass } = await setup({ relayMonths: months });
    const a = member('a'), b = member('b'); pair(a, b); await ask(a); await ask(b);
    for (let minute = 1; minute <= 5; minute++) {
      pass(60_000); await Promise.resolve();
      expect((await months.read(at))!.bytes).toBeGreaterThanOrEqual((minute - 1) * 60 * 2 * RELAY_BYTES_PER_SECOND);
    }
  });
  it('starts again with a new month', async () => {
    const { rooms, pair, ask, pass } = await setup({ relayMonths: await usedUp() });
    expect(rooms.relayState()).toBe('used-up');
    pass(17 * 24 * 3600_000);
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
    expect(lines).toContain(JSON.stringify({ event: 'relay-budget', state: 'not-stored' }));
    up = true;
    pass(60_000);
    await vi.waitFor(() => { expect(rooms.relayState()).toBe('ok'); });
    expect(await ask(a)).toHaveLength(1);
  });
  it('holds up nobody when a write hangs or fails, and loses no bytes', async () => {
    const real = memoryRelayMonthStore();
    let mode: 'ok' | 'hang' | 'fail' = 'ok', release = () => {};
    const months: RelayMonthStore = { ...real, add: async (...args) => {
      if (mode === 'hang') await new Promise<void>(resolve => { release = resolve; });
      if (mode === 'fail') throw new Error('database down');
      return real.add(...args);
    } };
    const { rooms, pair, ask, pass } = await setup({ relayMonths: months });
    const a = member('a'), b = member('b'); pair(a, b); await ask(a); await ask(b);
    mode = 'hang'; pass(120_000);
    expect(rooms.turn(a)).toHaveLength(1);
    mode = 'fail'; release(); await new Promise(resolve => { setTimeout(resolve, 5); });
    pass(120_000); await new Promise(resolve => { setTimeout(resolve, 5); });
    expect(rooms.turn(b)).toHaveLength(1);
    mode = 'ok'; await rooms.close();
    expect((await real.read(at))!.bytes).toBeGreaterThanOrEqual(240 * 2 * RELAY_BYTES_PER_SECOND);
  });
  it('says which relay is in use', async () => {
    expect((await setup()).rooms.relayProvider).toBe('cloudflare');
    const own = { now: () => at, idleMs: 1 };
    expect(createRooms({ ...own, turn: { urls: ['turn:relay.example:3478'], secret: 'a'.repeat(32) } }).relayProvider).toBe('own');
    expect(createRooms(own).relayProvider).toBeNull();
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
