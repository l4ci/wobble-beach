import { parseClientMsg, weeklyEventAt, SIGNAL_MAX_BYTES, type ServerMsg } from '@wobble/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { SIGNAL_MAX_BUFFERED_BYTES, SIGNAL_SOCKET_HIGH_WATER_RATIO, SIGNAL_SOCKET_PRESSURE_PER_IP, type Limits, type TurnConfig } from '../config';
import { clientKey, signalSocketKey } from '../client-ip';
import { CLIENT_BUILD_ID } from '../client-build';
import { createRooms, type Member, type Rooms } from '../rooms';
import type { Ranked, RankedEntry } from '../ranked';
import { createBudget, sendBounded } from '../signal-budget';

const SWEEP_EVERY_MS = 10_000;

/** The build id the client sends: `buildId` in vite.config.ts, 12 lowercase hex. Anything else cannot match a real player and would only fill the quick queue. */

/**
 * `GET /signal` (WebSocket): rooms by 4-character code, and a pass-through of `signal` messages between the two
 * members. Takes no device token; connections are limited per IP.
 */
export function signalRoutes(app: FastifyInstance, limits: Limits, clock: { now(): number; idleMs: number; pingMs: number; buildIds?: readonly string[] }, observe: (kind: 'code' | 'quick') => void = () => {}, turn?: TurnConfig, ranked?: Ranked): Rooms {
  /** `alive`: heard from since the last ping. `lastMessage`: when the client last sent anything. */
  interface Live { socket: { close(code: number, reason: string): void; terminate(): void; ping(): void }; alive: boolean; lastMessage: number }
  const sockets = new Map<Member, Live>();
  /** Accepted sockets and pending upgrades per IPv4 address or IPv6 /56 (see `signalSocketsPerIp`). */
  const open = new Map<string, number>();
  let openTotal = 0;
  const reservations = new WeakMap<FastifyRequest, () => void>();
  // HTTP refusal after reservation (including later hooks) must return the address slot.
  app.addHook('onResponse', async req => { reservations.get(req)?.(); reservations.delete(req); });
  let turnRefusal: 'address' | 'global' | undefined;
  // Every sweep reports here, also the ones a create, join or quick runs: an expired member must not keep an open socket.
  const rooms = createRooms({ turn, onTurnRefused: (reason, count) => { turnRefusal = reason; console.info(JSON.stringify({ event: 'turn-refused', reason, count })); }, now: clock.now, idleMs: clock.idleMs, quickKeys: limits.signalQuickKeys, quickPerOwner: limits.signalQuickPerIp, onExpire: (ms, reason = 'expired') => { for (const m of ms) { waitingRanked.delete(m); m.send({ t: 'error', code: reason }); sockets.get(m)?.socket.close(1000, 'room expired'); } } });
  // Budgets for sockets that are already accepted: the connect rate limit below says nothing about what one socket sends.
  const perConnection = createBudget(clock.now, { messages: limits.signalMessagesPerMinute, bytes: limits.signalBytesPerMinute });
  const perIp = createBudget(clock.now, { messages: limits.signalMessagesPerMinutePerIp, bytes: limits.signalBytesPerMinutePerIp });
  const joins = createBudget(clock.now, { messages: limits.signalJoinsPerMinute, bytes: Infinity });
  const joinsPerIp = createBudget(clock.now, { messages: limits.signalJoinsPerMinutePerIp, bytes: Infinity });
  /** Waiting ranked host member -> the pass entry it redeemed; dropped when it pairs, leaves, closes or expires. */
  const waitingRanked = new Map<Member, RankedEntry>();
  let nextConnection = 0;

  /** Lists `member` in the ranked queue, or pairs it with the waiting host and issues their ticket. */
  function enqueueRanked(ranked: Ranked, member: Member, build: string, entry: RankedEntry, turnUser?: string): void {
    const r = rooms.ranked(member, build, entry.accountId, turnUser);
    if ('error' in r) { member.send({ t: 'error', code: r.error }); return; }
    if (r.waiting) { waitingRanked.set(member, entry); member.send({ t: 'room', code: r.code, seat: r.seat }); return; }
    member.send({ t: 'joined', code: r.code, role: r.role, seat: r.seat, ...(r.ice ? { ice: r.ice } : {}) });
    const hostEntry = waitingRanked.get(r.host);
    waitingRanked.delete(r.host);
    if (!hostEntry) { member.send({ t: 'error', code: 'ranked-failed' }); rooms.leave(member); return; }
    // The ticket is issued here, outside the rooms (they stay synchronous); a room without its ticket must not run, so a failure closes it.
    const pair: [Member, Member] = [r.host, member], entries = [hostEntry, entry];
    void ranked.issue(hostEntry, entry).then(res => {
      // Both seats must still be the sockets that were paired: a leave, a drop or a reconnect while the ticket was issued breaks the pairing.
      const inRoom = pair.filter(m => rooms.codeOf(m) === r.code);
      if ('tickets' in res && inRoom.length === 2) { pair.forEach((m, side) => m.send({ t: 'ticket', ticket: res.tickets[side]! })); return; }
      if ('tickets' in res) {
        // Nobody saw this ticket: void it, so it holds no open-ticket slot, and put the seat that stayed back on the queue (#1363).
        void ranked.void(res.tickets[0].id);
        const stray = [...sockets.keys()].filter(m => !pair.includes(m) && rooms.codeOf(m) === r.code);
        for (const m of stray) m.send({ t: 'error', code: 'ranked-failed' });
        for (const m of [...inRoom, ...stray]) rooms.leave(m);
        inRoom.forEach(m => enqueueRanked(ranked, m, build, entries[pair.indexOf(m)]!));
        return;
      }
      // Both hear it before either leaves, so neither reads the other's `peer-left` first.
      for (const m of inRoom) m.send({ t: 'error', code: 'ranked-failed' });
      for (const m of inRoom) rooms.leave(m);
    });
  }

  const timer = setInterval(() => {
    rooms.sweep();
    perIp.prune();
    joins.prune();
    joinsPerIp.prune();
    // Rooms sweep their own idle lobbies; roomless sockets need the same bound. Paired running matches may stay quiet.
    for (const [m, live] of sockets) if (!rooms.has(m) && clock.now() - live.lastMessage >= clock.idleMs) live.socket.close(1000, 'idle');
  }, SWEEP_EVERY_MS);
  timer.unref();
  // Liveness: every browser answers a ping on its own, so a live socket stays open however quiet it is, and one whose peer vanished without a close is dropped.
  const pinger = setInterval(() => {
    for (const live of sockets.values()) {
      if (!live.alive) { live.socket.terminate(); continue; }
      live.alive = false;
      live.socket.ping();
    }
  }, clock.pingMs);
  pinger.unref();
  app.addHook('onClose', async () => { clearInterval(timer); clearInterval(pinger); });

  app.get('/signal', {
    websocket: true,
    // Refused before the upgrade (HTTP 429, like the connect rate limit), so a capped address costs no socket at all.
    onRequest: async (req, reply) => {
      const owner = signalSocketKey(req.ip);
      const perAddress = openTotal >= limits.signalSocketsTotal * SIGNAL_SOCKET_HIGH_WATER_RATIO
        ? Math.min(limits.signalSocketsPerIp, SIGNAL_SOCKET_PRESSURE_PER_IP) : limits.signalSocketsPerIp;
      if (openTotal >= limits.signalSocketsTotal || (open.get(owner) ?? 0) >= perAddress) return reply.code(429).send({ error: 'too-many-connections' });
      if (!req.ws || req.method !== 'GET') return;
      const transport = req.raw.socket;
      // No await between checking the address count and reserving its slot.
      open.set(owner, (open.get(owner) ?? 0) + 1);
      let held = true;
      const release = () => {
        if (!held) return;
        held = false;
        transport?.removeListener('close', release);
        const left = (open.get(owner) ?? 1) - 1;
        if (left > 0) open.set(owner, left); else open.delete(owner);
      };
      reservations.set(req, release);
      // Also covers malformed handshakes and a client disconnecting before upgrade.
      transport?.once('close', release);
    },
    config: { rateLimit: { max: limits.signalConnectsPerMinutePerIp, timeWindow: '1 minute', keyGenerator: req => `signal:${clientKey(req.ip)}` } },
  }, (socket, req) => {
    const id = `c${nextConnection++}`;
    const ipKey = clientKey(req.ip);
    const release = reservations.get(req)!;
    reservations.delete(req);
    openTotal++;
    const member: Member = { address: ipKey, send: msg => sendBounded(socket, JSON.stringify(msg), SIGNAL_MAX_BUFFERED_BYTES) };
    const live: Live = { socket, alive: true, lastMessage: clock.now() };
    sockets.set(member, live);
    socket.on('pong', () => { live.alive = true; });
    const fail = (code: Extract<ServerMsg, { t: 'error' }>['code']) => member.send({ t: 'error', code });

    socket.on('message', (raw: Buffer, isBinary: boolean) => {
      live.alive = true;
      live.lastMessage = clock.now();
      // Both budgets are charged for every message, parsed or not, so garbage and failed joins cost as much as real traffic.
      const withinConnection = perConnection.take(id, raw.length);
      const withinIp = perIp.take(ipKey, raw.length);
      if (!withinConnection || !withinIp) { socket.close(1008, 'rate-limited'); return; }
      if (raw.length > SIGNAL_MAX_BYTES) { fail('too-large'); socket.close(1009, 'too-large'); return; }
      const msg = isBinary ? null : parseClientMsg(raw.toString('utf8'));
      if (!msg) { fail('bad-request'); return; }
      switch (msg.t) {
        case 'create': {
          const r = rooms.create(member, msg.name === undefined ? undefined : { name: msg.name, lang: msg.lang ?? 'en' }, msg.turnUser, msg.playlist);
          if ('error' in r) fail(r.error); else { observe('code'); member.send({ t: 'room', code: r.code, seat: r.seat, ...(r.playlist ? { playlist: r.playlist, serverTime: r.serverTime } : {}) }); }
          break;
        }
        case 'join': {
          if (!joins.take(id, 0) || !joinsPerIp.take(ipKey, 0)) { socket.close(1008, 'rate-limited'); return; }
          const r = rooms.join(msg.code.toUpperCase(), member, msg.seat, msg.turnUser);
          if ('error' in r) fail(r.error); else member.send({ t: 'joined', code: msg.code.toUpperCase(), role: r.role, seat: r.seat, peer: r.peer, ...(r.playlist ? { playlist: r.playlist, serverTime: r.serverTime } : {}), ...(r.ice ? { ice: r.ice } : {}) });
          break;
        }
        case 'quick': {
          if (!joins.take(id, 0) || !joinsPerIp.take(ipKey, 0)) { socket.close(1008, 'rate-limited'); return; }
          if (!CLIENT_BUILD_ID.test(msg.build) || (clock.buildIds && !clock.buildIds.includes(msg.build))) { fail('bad-request'); break; }
          const r = rooms.quick(member, msg.build, ipKey, msg.turnUser, msg.playlist);
          if ('error' in r) fail(r.error);
          else if (r.waiting) { observe('quick'); member.send({ t: 'room', code: r.code, seat: r.seat, ...(r.playlist ? { playlist: r.playlist, serverTime: r.serverTime } : {}) }); }
          else member.send({ t: 'joined', code: r.code, role: r.role, seat: r.seat, ...(r.playlist ? { playlist: r.playlist, serverTime: r.serverTime } : {}), ...(r.ice ? { ice: r.ice } : {}) });
          break;
        }
        case 'ranked': {
          if (!joins.take(id, 0) || !joinsPerIp.take(ipKey, 0)) { socket.close(1008, 'rate-limited'); return; }
          if (!CLIENT_BUILD_ID.test(msg.build) || (clock.buildIds && !clock.buildIds.includes(msg.build))) { fail('bad-request'); break; }
          const entry = ranked?.redeem(msg.pass);
          if (!ranked || !entry) { fail('ranked-pass'); break; }
          enqueueRanked(ranked, member, msg.build, entry, msg.turnUser);
          break;
        }
        case 'event-info':
          member.send({ t: 'event-info', playlist: weeklyEventAt(clock.now()), serverTime: clock.now() });
          break;
        case 'playlist': {
          const error = rooms.playlist(member, msg.playlist);
          if (error) fail(error);
          break;
        }
        case 'turn': {
          turnRefusal = undefined;
          const ice = rooms.turn(member, msg.turnUser);
          member.send({ t: 'turn', ...(ice ? { ice } : {}), ...(turnRefusal ? { turnUnavailable: turnRefusal } : {}), ...(msg.request !== undefined ? { request: msg.request } : {}) });
          break;
        }
        case 'signal':
          if (!rooms.relay(member, msg.data)) fail('bad-request');
          break;
        case 'match': {
          const error = rooms.setMatch(member, msg.running);
          if (error) fail(error);
          break;
        }
        case 'leave':
          waitingRanked.delete(member);
          rooms.leave(member);
          break;
      }
    });
    socket.on('close', () => {
      // The socket went without a `leave`: the seat waits for its player, who may be on a new connection.
      waitingRanked.delete(member); rooms.leave(member, true); sockets.delete(member); perConnection.release(id);
      openTotal--;
      release();
    });
  });
  return rooms;
}
