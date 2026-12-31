import { randomBytes, randomInt } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ROUTES, TOUR_MAX_BYTES, parseTourClientMsg, type TourEnd, type TourPass, type TourRoomsReply } from '@wobble/shared';
import type { DepsOf } from '../app';
import { clientKey, signalSocketKey } from '../client-ip';
import { cookieSecret } from '../http/auth';
import { bookOnlinePrize } from '../online-podium';
import { createVerifier, DEFAULT_MATCH_LIMITS } from '../match-verifier';
import type { Rooms } from '../rooms';
import { createSignalAdmission } from '../signal-admission';
import { createBudget, sendBounded } from '../signal-budget';
import { guarded } from '../socket-guard';
import { winnerOfLog } from '../tournament-log';
import type { Push } from '../push';
import { createTournamentRooms, type TourConn, type TournamentRooms, type TourWho } from '../tournament-rooms';
import type { WatchHub } from '../watch';

/** Sockets in total and per address (16 players can share one), new ones, passes and reads of the list per address and minute, what one socket may say per minute, how long it may stay without its first message, and what may wait unsent. */
export interface TourSocketLimits { total: number; perIp: number; connectsPerMinute: number; passesPerMinute: number; listsPerMinute: number; messagesPerMinute: number; bytesPerMinute: number; openMs: number; bufferedBytes: number }
const DEFAULTS: TourSocketLimits = { total: 1000, perIp: 40, connectsPerMinute: 60, passesPerMinute: 60, listsPerMinute: 120, messagesPerMinute: 240, bytesPerMinute: 2 * 1024 * 1024, openMs: 10_000, bufferedBytes: 256 * 1024 };
const PASS_MS = 60_000, PASSES_MAX = 5_000, /** Unused passes one address may hold: more than its sockets. */ PASSES_PER_KEY = 60, SWEEP_MS = 1_000;

/**
 * Tournaments between devices (#2892): `POST /tournament/pass` names the account or guest device over HTTP and answers a single-use pass;
 * the socket `GET /tournament` redeems it with its first message, so no secret goes into a URL.
 */
export function tournamentRoomRoutes(app: FastifyInstance, deps: DepsOf<'auth' | 'matches', 'friends' | 'matches' | 'tournaments'>, deviceOf: (req: FastifyRequest) => Promise<string | null>, clock: { now(): number; pingMs: number }, rooms: Pick<Rooms, 'reserveChallenge'>, limits: Partial<TourSocketLimits> = {}, watch?: WatchHub, push?: Pick<Push, 'enabled' | 'notify'>): Pick<TournamentRooms, 'invitable' | 'seated'> {
  const l = { ...DEFAULTS, ...limits };
  const verifier = createVerifier(DEFAULT_MATCH_LIMITS, clock.now);
  const tours = createTournamentRooms({ now: clock.now, randomInt: max => randomInt(max), reserve: (players, tour) => rooms.reserveChallenge(players, tour), watch, verify: log => winnerOfLog(verifier, log),
    ...(push?.enabled ? { message: async (account, kind, token, connected) => {
      // A player with a profile is seen by the presence connection; one without it only by this page's socket.
      if (connected && !(await deps.store.friends.presence(account))) return false;
      return push.notify(account, { type: kind === 'start' ? 'tournament-start' : 'tournament-turn', path: `/#push=tournament&room=${token}` });
    } } : {}),
    ...(deps.matches?.enabled ? { prize: claim => bookOnlinePrize(deps.store, claim) } : {}) });
  const passes = new Map<string, TourWho & { until: number }>();
  const admission = createSignalAdmission({ signalSocketsTotal: l.total, signalSocketsPerIp: l.perIp }, null);
  const budget = createBudget(clock.now, { messages: l.messagesPerMinute, bytes: l.bytesPerMinute });
  const live = new Map<{ terminate(): void; ping(): void }, boolean>();
  const sweeper = setInterval(() => {
    tours.sweep(); budget.prune();
    for (const [pass, p] of passes) if (p.until <= clock.now()) passes.delete(pass);
  }, SWEEP_MS);
  const pinger = setInterval(() => {
    for (const [socket, alive] of live) { if (!alive) socket.terminate(); else { live.set(socket, false); socket.ping(); } }
  }, clock.pingMs);
  sweeper.unref(); pinger.unref();
  app.addHook('onClose', async () => { clearInterval(sweeper); clearInterval(pinger); });

  const accountOf = async (req: FastifyRequest): Promise<string | null> => deps.auth && cookieSecret(req) ? (await app.accountGuard.requireSession(req)).accountId : null;

  app.post(ROUTES.tournamentPass.path, {
    bodyLimit: 1024,
    config: { rateLimit: { max: l.passesPerMinute, timeWindow: '1 minute', keyGenerator: req => `tour-pass:${signalSocketKey(req.ip)}` } },
  }, async (req, reply) => {
    const account = await accountOf(req);
    // A guest whose device the server no longer knows, or cannot look up now, still plays: the address stands for it.
    const device = await deviceOf(req).catch(() => null);
    if (passes.size >= PASSES_MAX) return reply.code(503).header('Retry-After', '60').send({ error: 'busy' });
    const address = signalSocketKey(req.ip);
    if ([...passes.values()].filter(p => p.address === address).length >= PASSES_PER_KEY) return reply.code(429).header('Retry-After', '60').send({ error: 'busy' });
    const pass = randomBytes(16).toString('base64url');
    passes.set(pass, { account, device, address, until: clock.now() + PASS_MS });
    return reply.code(201).header('Cache-Control', 'no-store').send({ pass } satisfies TourPass);
  });

  // The token of a private room is the way in, so it goes to friends of its host only, by the friendships of this moment. Field by field: no account reaches the reply.
  app.get(ROUTES.tournamentRooms.path, {
    config: { rateLimit: { max: l.listsPerMinute, timeWindow: '1 minute', keyGenerator: req => `tour-list:${signalSocketKey(req.ip)}` } },
  }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const viewer = await accountOf(req), hosts = await deps.store.friends.hosts(viewer, tours.listed().map(r => r.host));
    // Read again after the wait: a room may have started, closed or changed its host meanwhile.
    return { rooms: tours.listed().flatMap(({ host, look, room, open, places, taken, rules }) => {
      const h = hosts.get(host);
      if (!h || !(open || (h.friend && h.showStatus))) return [];
      return [{ room, look: { name: h.name, country: h.country, color: look.color, ball: look.ball, skin: { id: look.skin.id, parts: look.skin.parts } }, friend: h.friend, open, places, taken, rules }];
    }) } satisfies TourRoomsReply;
  });

  let next = 0;
  app.get('/tournament', {
    websocket: true,
    onRequest: async (req, reply) => { if (!admission.allows(signalSocketKey(req.ip))) return reply.code(429).send({ error: 'too-many-connections' }); },
    config: { rateLimit: { max: l.connectsPerMinute, timeWindow: '1 minute', keyGenerator: req => `tour:${clientKey(req.ip)}` } },
  }, (socket, req) => {
    const id = `t${next++}`, free = admission.reserve(signalSocketKey(req.ip)), closed = admission.upgraded();
    const conn: TourConn = { send: msg => sendBounded(socket, JSON.stringify(msg), l.bufferedBytes), close: () => socket.close(1000, 'end') };
    const fail = (reason: TourEnd): void => { conn.send({ t: 'end', reason }); conn.close(); };
    let opened = false;
    const silent = setTimeout(() => { fail('bad-request'); }, l.openMs);
    live.set(socket, true);
    socket.on('pong', () => { live.set(socket, true); });
    socket.on('message', guarded('tournament', socket, (raw: Buffer, isBinary: boolean) => {
      // `ws` still delivers messages after our own close() until the peer answers it.
      if (socket.readyState !== socket.OPEN) return;
      live.set(socket, true);
      const msg = budget.take(id, raw.length) && !isBinary && raw.length <= TOUR_MAX_BYTES ? parseTourClientMsg(raw.toString('utf8')) : null;
      const first = msg?.t === 'create' || msg?.t === 'join';
      if (!msg || first === opened) { fail('bad-request'); return; }
      if (msg.t !== 'create' && msg.t !== 'join') { tours.receive(conn, msg); return; }
      opened = true; clearTimeout(silent);
      const who = passes.get(msg.pass);
      passes.delete(msg.pass);
      if (!who || who.until <= clock.now()) { fail('pass'); return; }
      if (msg.t === 'create') tours.create(conn, who, msg.look, { places: msg.places, rules: msg.rules, ...(msg.open ? { open: true } : {}) });
      else tours.join(conn, who, msg.look, msg.room, msg.seat);
    }));
    socket.on('close', () => { clearTimeout(silent); live.delete(socket); budget.release(id); tours.lost(conn); free(); closed(); });
  });
  return tours;
}
