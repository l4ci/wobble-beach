import { createHash, randomBytes } from 'node:crypto';
import { connect as tcpConnect, type Socket } from 'node:net';
import type { ServerMsg } from '@wobble/shared';
import { buildApp } from '../../src/app';
import { DEFAULT_LIMITS } from '../../src/config';
import { memoryStore } from '../../src/memory-store';

/**
 * Load driver for the signalling server, shared by the short regression test (`test/signal-soak.test.ts`) and the
 * long manual run (`pnpm -F @wobble/server soak`). It starts a real listening server on a free loopback port, drives
 * it with real WebSocket clients and a fake clock, and reports what is still held after the load ended.
 */

export interface SoakOptions {
  /** Client slots that run at the same time in every round. */
  slots: number;
  /** Stop after this many rounds ... */
  rounds: number;
  /** ... or, when set, after this many real milliseconds, whichever comes first. */
  durationMs?: number;
  /** Real ping interval of the server; a dead peer is dropped after two of them. */
  pingMs: number;
  /** Fake-clock idle time of a lone room. */
  idleMs: number;
}

export interface SoakReport {
  rounds: number;
  /** Rooms the load created (every code a client was given). */
  rooms: number;
  /** Codes that still answered a join after the load ended (must be 0). */
  leakedRooms: number;
  /** Sockets the server still counted after every client closed (must be 0). */
  leakedSockets: number;
  /** Intervals the app started and did not clear on close (must be 0). */
  leakedTimers: number;
  /** Unhandled rejections and uncaught exceptions during the run (must be 0). */
  unhandled: string[];
  /** Scenario failures: a message that did not come, or came wrong. */
  failures: string[];
  /** Heap growth between the end of the first round and the end of the run, in bytes; null without `--expose-gc`. */
  heapGrowth: number | null;
}

const RESERVE_MS = 60_000; // rooms.ts `reserveMs` default: not injectable, so the fake clock steps past it
const WAIT_MS = 5000;
const SCENARIOS = ['clean', 'abrupt', 'reconnect', 'quick', 'abandoned', 'dead-peer'] as const;
type Scenario = (typeof SCENARIOS)[number];

class Client {
  readonly inbox: ServerMsg[] = [];
  private waiting: Array<(m: ServerMsg) => void> = [];
  readonly closed: Promise<number>;
  private constructor(readonly ws: WebSocket) {
    ws.addEventListener('message', e => { const m = JSON.parse(String(e.data)) as ServerMsg; const w = this.waiting.shift(); if (w) w(m); else this.inbox.push(m); });
    this.closed = new Promise(resolve => ws.addEventListener('close', e => resolve(e.code)));
  }
  static async open(url: string): Promise<Client> {
    const ws = new WebSocket(url);
    await new Promise<void>((resolve, reject) => { ws.addEventListener('open', () => resolve()); ws.addEventListener('error', () => reject(new Error('socket refused'))); });
    return new Client(ws);
  }
  send(m: unknown) { this.ws.send(JSON.stringify(m)); }
  /** The next server message, which must be of type `t`. */
  async next<T extends ServerMsg['t']>(t: T): Promise<Extract<ServerMsg, { t: T }>> {
    const queued = this.inbox.shift();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const m = queued ?? await Promise.race([
      new Promise<ServerMsg>(resolve => this.waiting.push(resolve)),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`timeout waiting for ${t}`)), WAIT_MS); }),
    ]).finally(() => clearTimeout(timer));
    if (m.t !== t) throw new Error(`expected ${t}, got ${JSON.stringify(m)}`);
    return m as Extract<ServerMsg, { t: T }>;
  }
  close() { this.ws.close(); return this.closed; }
}

/** A peer that connects and joins but never reads: it cannot answer the server's pings. */
function deadPeer(port: number, code: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const s = tcpConnect(port, '127.0.0.1');
    s.on('error', () => { /* the server terminates it on purpose */ });
    s.once('connect', () => s.write(`GET /signal HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${randomBytes(16).toString('base64')}\r\n\r\n`));
    s.once('data', () => {
      const payload = Buffer.from(JSON.stringify({ t: 'join', code }));
      const mask = randomBytes(4);
      const frame = Buffer.concat([Buffer.from([0x81, 0x80 | payload.length]), mask, Buffer.from(payload.map((b, i) => b ^ mask[i % 4]!))]);
      s.write(frame);
      s.pause(); // from here on nothing is read, so no pong can go out
      resolve(s);
    });
    s.once('close', () => reject(new Error('dead peer refused')));
  });
}

export async function runSoak(o: SoakOptions): Promise<SoakReport> {
  const unhandled: string[] = [];
  const onBad = (e: unknown) => { unhandled.push(e instanceof Error ? e.stack ?? e.message : String(e)); };
  process.on('unhandledRejection', onBad);
  process.on('uncaughtException', onBad);

  // Interval accounting: every interval the app starts must be cleared by app.close().
  const live = new Set<unknown>();
  const realSet = globalThis.setInterval, realClear = globalThis.clearInterval;
  globalThis.setInterval = ((...a: Parameters<typeof setInterval>) => { const t = realSet(...a); live.add(t); return t; }) as typeof setInterval;
  globalThis.clearInterval = ((t: Parameters<typeof clearInterval>[0]) => { live.delete(t); realClear(t); }) as typeof clearInterval;

  let clock = 1_000_000;
  const now = () => clock;
  const big = 1_000_000;
  const app = await buildApp({
    store: memoryStore(),
    hashSecret: s => createHash('sha256').update(s).digest('hex'),
    newSecret: () => 'secret',
    // Every client comes from one loopback address, so the per-address limits are lifted; the caps are covered by limits.test.ts and signal-liveness.test.ts.
    limits: { ...DEFAULT_LIMITS, signalConnectsPerMinutePerIp: big, signalMessagesPerMinute: big, signalMessagesPerMinutePerIp: big, signalBytesPerMinute: big * 1024, signalBytesPerMinutePerIp: big * 1024,
      signalJoinsPerMinute: big, signalJoinsPerMinutePerIp: big, signalQuickPerIp: big, signalSocketsPerIp: big, signalSocketsTotal: big },
    signal: { now, idleMs: o.idleMs, pingMs: o.pingMs },
  });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const port = (app.server.address() as { port: number }).port;
  const url = `ws://127.0.0.1:${port}/signal`;

  const codes = new Set<string>();
  const failures: string[] = [];
  const pairUp = async () => {
    const host = await Client.open(url), guest = await Client.open(url);
    host.send({ t: 'create' });
    const { code, seat } = await host.next('room');
    codes.add(code);
    guest.send({ t: 'join', code });
    const joined = await guest.next('joined');
    await host.next('peer-joined');
    return { host, guest, code, hostSeat: seat, guestSeat: joined.seat };
  };
  const abandoned: Client[] = [];
  const deadPeers: Socket[] = [];

  const run: Record<Scenario, (slot: number) => Promise<void>> = {
    /** Both sides talk, one leaves with `leave`, both close. */
    async clean() {
      const { host, guest } = await pairUp();
      host.send({ t: 'signal', data: { kind: 'offer', sdp: 'v=0' } });
      await guest.next('signal');
      guest.send({ t: 'signal', data: { kind: 'answer', sdp: 'v=0' } });
      await host.next('signal');
      host.send({ t: 'leave' });
      await guest.next('peer-left');
      await Promise.all([host.close(), guest.close()]);
    },
    /** Both sockets go away without a `leave`. */
    async abrupt() {
      const { host, guest } = await pairUp();
      await host.close();
      await guest.next('peer-left');
      await guest.close();
    },
    /** The host loses its socket; a stranger is refused the held seat; the host returns with its seat token. */
    async reconnect() {
      const { host, guest, code, hostSeat } = await pairUp();
      await host.close();
      await guest.next('peer-left');
      const stranger = await Client.open(url);
      stranger.send({ t: 'join', code });
      await stranger.next('error');
      await stranger.close();
      const back = await Client.open(url);
      back.send({ t: 'join', code, seat: hostSeat });
      const joined = await back.next('joined');
      if (joined.role !== 'host') throw new Error(`reconnect got role ${joined.role}`);
      await guest.next('peer-joined');
      back.send({ t: 'leave' });
      await guest.next('peer-left');
      await Promise.all([back.close(), guest.close()]);
    },
    /** Quick match: the first waits, the second joins; a build id of its own keeps slots apart. */
    async quick(slot) {
      const build = slot.toString(16).padStart(12, '0');
      const a = await Client.open(url), b = await Client.open(url);
      a.send({ t: 'quick', build });
      const { code } = await a.next('room');
      codes.add(code);
      b.send({ t: 'quick', build });
      await b.next('joined');
      await a.next('peer-joined');
      await Promise.all([a.close(), b.close()]);
    },
    /** A lone host that never comes back and keeps its socket open: the server must expire the room and close the socket. */
    async abandoned() {
      const lone = await Client.open(url);
      lone.send({ t: 'create' });
      codes.add((await lone.next('room')).code);
      abandoned.push(lone);
    },
    /** A guest that stops answering pings: the server must drop it, and the host hears `peer-left`. */
    async 'dead-peer'() {
      const host = await Client.open(url);
      host.send({ t: 'create' });
      const { code } = await host.next('room');
      codes.add(code);
      deadPeers.push(await deadPeer(port, code));
      await host.next('peer-joined');
      await host.next('peer-left');
      await host.close();
    },
  };

  const deadline = o.durationMs === undefined ? Infinity : Date.now() + o.durationMs;
  const heap = () => { (globalThis as { gc?: () => void }).gc?.(); return process.memoryUsage().heapUsed; };
  const canGc = typeof (globalThis as { gc?: unknown }).gc === 'function';
  let baseline: number | null = null;
  let rounds = 0;

  while (rounds < o.rounds && Date.now() < deadline) {
    abandoned.length = 0; deadPeers.length = 0;
    // Slot i runs scenario (i + round) mod 6: every scenario runs in every round and the pairing of slots varies.
    const results = await Promise.allSettled(Array.from({ length: o.slots }, (_, i) => run[SCENARIOS[(i + rounds) % SCENARIOS.length]!](i + rounds * o.slots)));
    results.forEach(r => { if (r.status === 'rejected') failures.push(String((r.reason as Error).message ?? r.reason)); });
    // The lone hosts and the held seats age out: step the clock past both, then any create runs the sweep.
    clock += Math.max(o.idleMs, RESERVE_MS) + 1;
    const kick = await Client.open(url);
    kick.send({ t: 'create' }); const { code } = await kick.next('room'); codes.add(code);
    await kick.close();
    for (const lone of abandoned) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const closed = await Promise.race([lone.closed, new Promise<null>(r => { timer = setTimeout(() => r(null), WAIT_MS); })]).finally(() => clearTimeout(timer));
      if (closed !== 1000) failures.push(`abandoned host was not closed by the server (close code ${closed})`);
    }
    for (const s of deadPeers) s.destroy();
    rounds++;
    if (rounds === 1) baseline = heap();
  }

  // Sockets: the server's own count, after the clients are gone.
  let leakedSockets = await new Promise<number>(r => app.server.getConnections((_, n) => r(n)));
  for (let i = 0; i < 50 && leakedSockets > 0; i++) { await new Promise(r => setTimeout(r, 20)); leakedSockets = await new Promise<number>(r => app.server.getConnections((_, n) => r(n))); }

  // Rooms: no code the load ever saw may still be joinable. A fresh socket per code, because a hit makes the probe a member.
  let leakedRooms = 0;
  for (const code of codes) {
    const probe = await Client.open(url);
    probe.send({ t: 'join', code });
    const m = await probe.next('error').catch(() => null);
    if (!m || m.code !== 'not-found') leakedRooms++;
    await probe.close();
  }

  const grown = canGc && baseline !== null ? heap() - baseline : null;
  await app.close();
  globalThis.setInterval = realSet; globalThis.clearInterval = realClear;
  const leakedTimers = live.size;
  // Give a late rejection one turn to surface before it is counted.
  await new Promise(r => setImmediate(r));
  process.off('unhandledRejection', onBad);
  process.off('uncaughtException', onBad);
  return { rounds, rooms: codes.size, leakedRooms, leakedSockets, leakedTimers, unhandled, failures, heapGrowth: grown };
}
