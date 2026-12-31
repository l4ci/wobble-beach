import { parseClientMsg, weeklyEventAt, SIGNAL_MAX_BYTES, SIGNAL_REPLACED, type ServerMsg } from '@wobble/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { SIGNAL_MAX_BUFFERED_BYTES, type Limits, type TurnConfig } from '../config';
import { clientKey, signalSocketKey } from '../client-ip';
import { CLIENT_BUILD_ID } from '../client-build';
import type { RelayMonthStore } from '../relay-month-store';
import { createRooms, type Member, type Rooms } from '../rooms';
import type { Ranked, RankedEntry } from '../ranked';
import { createBudget, sendBounded } from '../signal-budget';
import { createSignalAdmission } from '../signal-admission';
import type { WatchHub } from '../watch';
import { guarded, socketFailed } from '../socket-guard';

const SWEEP_EVERY_MS = 10_000;
/** How often the ranked queue looks for somebody who waits in the other mode (#2926). */
const HINT_EVERY_MS = 1000;

/**
 * `GET /signal` (WebSocket): rooms by 4-character code, and a pass-through of `signal` messages between the two
 * members. Takes no device token; connections are limited per IP.
 */
export function signalRoutes(app: FastifyInstance, limits: Limits, clock: { now(): number; idleMs: number; pingMs: number; buildIds?: readonly string[]; /** False: no playtest search and no playtest room (#2982). */ playtest?: boolean; align?: boolean; stunUrls?: readonly string[]; relayMonths?: RelayMonthStore }, observe: (kind: 'code' | 'quick') => void = () => {}, turn?: TurnConfig, ranked?: Ranked, watch?: WatchHub, /** A new guest joined a room (#3210): resolves how long to wait for a host who was sent a message, else 0. */ guestJoined?: (hostSeat: string) => Promise<number>): Rooms {
  const told = (role: string, code: string): Promise<number> => {
    const seat = role === 'guest' ? rooms.hostSeat(code) : undefined;
    return (seat && guestJoined ? guestJoined(seat) : Promise.resolve(0)).catch(() => { console.warn('push: room message failed'); return 0; });
  };
  /** `alive`: heard from since the last ping. `lastMessage`: when the client last sent anything. */
  interface Live { socket: { close(code: number, reason: string): void; terminate(): void; ping(): void }; alive: boolean; lastMessage: number }
  const sockets = new Map<Member, Live>();
  const admission = createSignalAdmission(limits);
  const reservations = new WeakMap<FastifyRequest, () => void>();
  // HTTP refusal after reservation (including later hooks) must return the address slot.
  app.addHook('onResponse', async req => { reservations.get(req)?.(); reservations.delete(req); });
  let turnRefusal: 'address' | 'global' | undefined;
  // Every sweep reports here, also the ones a create, join or quick runs: an expired member must not keep an open socket.
  const rooms = createRooms({ onRoom: watch?.room, turn, relayMonths: clock.relayMonths, onTurnRefused: (reason, count, limit, relay) => { turnRefusal = reason; console.info(JSON.stringify({ event: 'turn-refused', relay, reason, limit, count })); }, now: clock.now, idleMs: clock.idleMs, quickKeys: limits.signalQuickKeys, quickPerOwner: limits.signalQuickPerIp, onExpire: (ms, reason = 'expired') => { for (const m of ms) { waitingRanked.delete(m); m.send({ t: 'error', code: reason }); sockets.get(m)?.socket.close(1000, 'room expired'); } } });
  // Budgets for sockets that are already accepted: the connect rate limit below says nothing about what one socket sends.
  const perConnection = createBudget(clock.now, { messages: limits.signalMessagesPerMinute, bytes: limits.signalBytesPerMinute });
  const perIp = createBudget(clock.now, { messages: limits.signalMessagesPerMinutePerIp, bytes: limits.signalBytesPerMinutePerIp });
  const joins = createBudget(clock.now, { messages: limits.signalJoinsPerMinute, bytes: Infinity });
  const joinsPerIp = createBudget(clock.now, { messages: limits.signalJoinsPerMinutePerIp, bytes: Infinity });
  // A well-formed build id, and one of SIGNAL_BUILD_IDS when that is set: the rule for every queue entry (quick, ranked).
  const buildAllowed = (build: string): boolean => CLIENT_BUILD_ID.test(build) && (!clock.buildIds || clock.buildIds.includes(build));
  /** Waiting ranked host member -> the pass entry it redeemed; dropped when it pairs, leaves, closes or expires. */
  const waitingRanked = new Map<Member, RankedEntry>();
  let nextConnection = 0;
  /** Tells a host that this server takes its word on who may watch; one that shows no matches needs none. */
  const choice = watch ? { spectators: true as const } : {};

  /** Lists `member` in the ranked queue, or pairs it with the waiting host and issues their ticket. */
  function enqueueRanked(ranked: Ranked, member: Member, build: string, entry: RankedEntry, turnUser?: string): void {
    const r = rooms.ranked(member, build, entry.accountId, turnUser, entry.mode);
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
    }).catch((e: unknown) => { for (const m of pair) { const live = sockets.get(m); if (live) socketFailed('signal', live.socket, e); } });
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
  const hints = setInterval(() => { rooms.hintOtherMode(); }, HINT_EVERY_MS);
  hints.unref();
  // Liveness: every browser answers a ping on its own, so a live socket stays open however quiet it is, and one whose peer vanished without a close is dropped.
  const pinger = setInterval(() => {
    for (const live of sockets.values()) {
      if (!live.alive) { live.socket.terminate(); continue; }
      live.alive = false;
      live.socket.ping();
    }
  }, clock.pingMs);
  pinger.unref();
  app.addHook('onClose', async () => { clearInterval(timer); clearInterval(hints); clearInterval(pinger); await rooms.close(); });

  app.get('/signal', {
    websocket: true,
    // Refused before the upgrade (HTTP 429, like the connect rate limit), so a capped address costs no socket at all.
    onRequest: async (req, reply) => {
      const owner = signalSocketKey(req.ip);
      if (!admission.allows(owner)) return reply.code(429).send({ error: 'too-many-connections' });
      if (!req.ws || req.method !== 'GET') return;
      const transport = req.raw.socket;
      // No await between checking the address count and reserving its slot.
      const free = admission.reserve(owner);
      const release = () => { transport?.removeListener('close', release); free(); };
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
    const closed = admission.upgraded();
    const write: Member['send'] = msg => sendBounded(socket, JSON.stringify(msg), SIGNAL_MAX_BUFFERED_BYTES);
    // What comes while a reply waits (`hold`) is sent after it (`resume`).
    let held: Parameters<Member['send']>[0][] | null = null;
    const member: Member = { address: ipKey, send: msg => { if (held) held.push(msg); else write(msg); }, replaced: () => socket.close(SIGNAL_REPLACED, 'replaced') };
    const hold = (): void => { held ??= []; };
    const resume = (reply: () => void): void => { const queued = held ?? []; held = null; reply(); queued.forEach(write); };
    const live: Live = { socket, alive: true, lastMessage: clock.now() };
    sockets.set(member, live);
    if (clock.stunUrls?.length) member.send({ t: 'stun', urls: [...clock.stunUrls] });   // before any pairing: a client needs it for its first connection
    if (clock.align === false) member.send({ t: 'align', on: false });   // before any pairing, so both sides of a match know it at the start
    socket.on('pong', () => { live.alive = true; });
    const fail = (code: Extract<ServerMsg, { t: 'error' }>['code']) => member.send({ t: 'error', code });

    socket.on('message', guarded('signal', socket, (raw: Buffer, isBinary: boolean) => {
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
          if (msg.playtest && clock.playtest === false) { fail('bad-request'); break; }
          const r = rooms.create(member, msg.name === undefined ? undefined : { name: msg.name, lang: msg.lang ?? 'en' }, msg.turnUser, msg.playlist, msg.playtest);
          if ('error' in r) fail(r.error); else { observe('code'); member.send({ t: 'room', code: r.code, seat: r.seat, ...choice, ...(r.playlist ? { playlist: r.playlist, serverTime: r.serverTime } : {}) }); }
          break;
        }
        case 'join': {
          if (!joins.take(id, 0) || !joinsPerIp.take(ipKey, 0)) { socket.close(1008, 'rate-limited'); return; }
          const r = rooms.join(msg.code.toUpperCase(), member, msg.seat, msg.turnUser);
          if ('error' in r) { fail(r.error); break; }
          const code = msg.code.toUpperCase();
          const joined = (wait: number | undefined): void => member.send({ t: 'joined', code, role: r.role, seat: r.seat, peer: r.peer, ...(wait ? { wait } : {}), ...(rooms.chooses(member) ? choice : {}), ...(r.playlist ? { playlist: r.playlist, serverTime: r.serverTime } : {}), ...(r.ice ? { ice: r.ice } : {}) });
          // A player who comes back sends the seat: that is no new guest.
          const asked = msg.seat === undefined ? told(r.role, code) : undefined;
          if (!r.hostAway) { joined(r.wait); break; }
          // The reply says how long to wait, so it follows the message; what the room sends meanwhile follows the reply.
          hold();
          void (asked ?? Promise.resolve(0)).then(wait => {
            const stays = rooms.awaitHost(member, wait);
            resume(() => {
              if (stays && !wait) { rooms.leave(member); fail('not-found'); }
              else joined(wait);
            });
          }).catch((e: unknown) => { socketFailed('signal', socket, e); });
          break;
        }
        case 'quick': {
          if (!joins.take(id, 0) || !joinsPerIp.take(ipKey, 0)) { socket.close(1008, 'rate-limited'); return; }
          if (!buildAllowed(msg.build) || (msg.playtest && clock.playtest === false)) { fail('bad-request'); break; }
          const r = rooms.quick(member, msg.build, ipKey, msg.turnUser, msg.playlist, msg.playtest);
          if ('error' in r) fail(r.error);
          else if (r.waiting) { observe('quick'); member.send({ t: 'room', code: r.code, seat: r.seat, ...(r.playlist ? { playlist: r.playlist, serverTime: r.serverTime } : {}) }); }
          else { member.send({ t: 'joined', code: r.code, role: r.role, seat: r.seat, ...(r.playlist ? { playlist: r.playlist, serverTime: r.serverTime } : {}), ...(r.ice ? { ice: r.ice } : {}) }); void told(r.role, r.code); }
          break;
        }
        case 'ranked': {
          if (!joins.take(id, 0) || !joinsPerIp.take(ipKey, 0)) { socket.close(1008, 'rate-limited'); return; }
          if (!buildAllowed(msg.build)) { fail('bad-request'); break; }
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
          rooms.whenTurnReady(member, () => {
            if (!sockets.has(member)) return;   // closed while it waited
            turnRefusal = undefined;
            const ice = rooms.turn(member, msg.turnUser);
            member.send({ t: 'turn', ...(ice ? { ice } : {}), ...(turnRefusal ? { turnUnavailable: turnRefusal } : {}), ...(msg.request !== undefined ? { request: msg.request } : {}) });
          });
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
        case 'spectators':
          rooms.setSpectators(member, msg.who);
          break;
        case 'watch-head': case 'watch-score': case 'watch-account': case 'watch-end': case 'watch-inputs': case 'watch-check':
          if (watch?.receive(rooms.codeOf(member), member, msg)) rooms.playing(member);
          break;
        case 'leave':
          waitingRanked.delete(member);
          rooms.leave(member);
          break;
      }
    }));
    socket.on('close', () => {
      // The socket went without a `leave`: the seat waits for its player, who may be on a new connection.
      waitingRanked.delete(member); rooms.leave(member, true); sockets.delete(member); perConnection.release(id);
      closed();
      release();
    });
  });
  return rooms;
}
