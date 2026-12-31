import { PRESENCE_PING_MS, FEEDBACK_ROUTES, ROUTES, isCloudPath } from '@wobble/shared';
import { createPush, type Push } from './push';
import { startReminders } from './push-reminders';
import { createWebPush, type SendPush, type VapidKeys } from './web-push';
import { pushRoutes } from './routes/push';
import { connectTimeBucket } from '@wobble/shared/protocol';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { DEFAULT_LIMITS, SIGNAL_IDLE_MS, SIGNAL_PING_MS, type LeaderboardConfig, type Limits, type TurnConfig } from './config';
import { clientKey } from './client-ip';
import { clientBuild } from './client-build';
import { devicesRoutes } from './routes/devices';
import { previewRoutes } from './routes/preview';
import { loadAuthPolicy } from './auth-config';
import { signalRoutes } from './routes/signal';
import { watchRoutes, type WatchLimits } from './routes/watch';
import { syncRoutes } from './routes/sync';
import { deviceLookup } from './http/auth';
import { registerAccountGuard } from './http/account-guard';
import { errorHandler } from './http/errors';
import { withholdUnstorableBodies } from './http/storable-body';
import type { DocStore } from './store';
import { accountsRoutes, type AuthDeps } from './routes/accounts';
import { accountSavesRoutes } from './routes/account-saves';
import { deletionRecovery } from './deletion-recovery';
import { fileDeletionJournal } from './deletion-store';
import { accountDeletionRoutes, type AccountDeletionDeps } from './routes/account-deletion';
import type { AccountSaveLimits } from './account-save-store';
import { replaysRoutes } from './routes/replays';
import { boardEntryRoutes } from './routes/board-entry';
import { referralRoutes } from './routes/referral';
import { ratingRoutes } from './routes/rating';
import { leaderboardRoutes } from './routes/leaderboard';
import { publicProfileRoutes } from './routes/public-profile';
import { matchesRoutes } from './routes/matches';
import { shopRoutes, type ShopLimits } from './routes/shop';
import { economyRoutes } from './routes/economy';
import { achievementRoutes, type ClaimLimits } from './routes/achievements';
import { questClaimRoutes } from './routes/quest-claims';
import { friendsRoutes } from './routes/friends';
import { presenceRoutes, type PresenceRoutes } from './routes/presence';
import { tournamentRoutes, type TournamentLimits } from './routes/tournaments';
import { tournamentRoomRoutes, type TourSocketLimits } from './routes/tournament-rooms';
import type { MatchLimits, StartResimulation } from './match-verifier';
import type { matchDigest } from './match-digest';
import type { EndingLimits } from './match-endings';
import { MOVES_STANDARD } from '@wobble/shared/match';
import { adminRoutes, type AdminPlaytestSource } from './routes/admin';
import { adminPlaytestNumbersRoutes } from './routes/admin-playtest-numbers';
import { memoryPlaytestSetStore, type PlaytestSetStore } from './playtest-sets';
import { adminConnectionRoutes } from './routes/admin-connections';
import { healthRoutes, HEALTH_PATH } from './routes/health';
import { economyLive } from './economy-cutover';
import { createRoomMetrics } from './room-metrics';
import { memoryRoomMetricsStore, type RoomMetricsStore } from './room-metrics-store';
import { memoryConnectOutcomeStore, type ConnectOutcomeStore } from './connect-outcome-store';
import { withinMs } from './batch-writer';
import { createVisitRecorder } from './visit-recorder';
import { memoryRelayMonthStore, type RelayMonthStore } from './relay-month-store';
import { memoryVisitStore, type VisitStore } from './visit-store';
import { visitRoutes } from './routes/visit';
import { playtestRoutes } from './routes/playtest';
import { feedbackRoutes } from './routes/feedback';
import { adminFeedbackRoutes } from './routes/admin-feedback';
import { memoryPlaytestStore, type PlaytestStore } from './playtest-store';

/** The save routes of clients before `/v4` (unversioned, `/v2`, `/v3`), matched by no route: they are answered 426. */
const RETIRED_SAVE_PATH = /^(?:\/v[23])?\/(?:sync$|account\/saves(?:\/|$))/;

export interface AppDeps {
  store: DocStore;
  auth?: AuthDeps;
  accountLimits?: AccountSaveLimits;
  deletion?: AccountDeletionDeps;
  /** Fail closed until external deletion-journal reconciliation finishes. Signaling remains available. */
  cloudReady?: () => boolean;
  hashSecret(secret: string): string;
  newSecret(): string;
  limits?: Limits;
  /** Diagnostic client allowance for multi-peer harnesses; absent: 2 reports/minute. The global cap stays 10/minute. */
  connectFailures?: { perMinutePerIp: number };
  turn?: TurnConfig;
  /** The monthly traffic estimate of Cloudflare's relay (#3004). Absent: in memory. */
  relayMonths?: RelayMonthStore;
  /** STUN addresses for every client (#2935, `loadStunUrls`). Absent or empty: none. */
  stunUrls?: readonly string[];
  /** The ranked board's activity window (#1699). Absent: the defaults. */
  leaderboard?: LeaderboardConfig;
  /** Ranked Turbo (#2926, `loadRankedTurbo`). Absent: off. */
  rankedTurbo?: boolean;
  /** Proxy addresses or CIDRs whose X-Forwarded-For is believed (set behind Caddy), so the per-IP limit sees the client, not the proxy. */
  trustProxy?: string[] | false;
  /** The one server clock (#1506, #1672): every route, sessions, signalling and room metrics read it (`app.now`). Absent: `Date.now`. Tests pass a fake clock. */
  now?: () => number;
  /** Signaling rooms: the idle lifetime of a room with one member. */
  signal?: { idleMs?: number; pingMs?: number; /** Build ids that may use quick match; unset accepts any well-formed one. */ buildIds?: readonly string[] };
  /** The presence socket (#2327): its ping interval; absent: `PRESENCE_PING_MS`. */
  presence?: { pingMs?: number };
  /** Live watching (#2895): `enabled: false` turns it off as a whole. The bounds are overridden by tests and the load measurement. */
  watch?: Partial<WatchLimits> & { enabled?: boolean };
  /** Tournaments between devices (#2892): the bounds of their sockets; tests lower them. */
  tournamentRooms?: Partial<TourSocketLimits>;
  /** Clients keep both sides of a match in step (#2925); false tells them not to. Absent: on. */
  clockAlign?: boolean;
  /** Database liveness for `/healthz`. */
  ping?: () => Promise<void>;
  /** Database write check for `/healthz` (#3155); `writeProbeMs` is for tests. */
  probeWrite?: () => Promise<void>;
  writeProbeMs?: number;
  /** Release version shown by `/healthz`. */
  version?: string;
  /** Receives one allowlisted line per finished request (request id, method, route pattern, status, latency, session hash, client build). Absent: no request log. */
  requestLog?: (line: string) => void;
  /** Match tickets and verified results (#1078, slice 2). Dark: the routes are registered only with `enabled`; tests inject seed, id and the re-simulation (the clock is `now`). */
  matches?: { enabled: boolean; limits?: Partial<MatchLimits>; newSeed?: () => number; newId?: () => string; resimulate?: StartResimulation; /** Tests count log expansions through it. */ digest?: typeof matchDigest; /** The canonical version of this server; tests only. */ version?: string;
    /** Bounds of the online endings (slice 3); tests override single values. */ endings?: Partial<EndingLimits>;
    /** How often due online tickets are decided without a request; 0 = no timer (tests call `settleDue`). Default 30 s. */ sweepMs?: number;
    /** Purchase budgets of the shop route (#1344), registered with the match routes; tests lower them. */ shop?: Partial<ShopLimits>;
    /** Budgets of the achievement (#1409) and quest (#1408) claim routes, likewise; each route counts its own claims. */ claims?: Partial<ClaimLimits>;
    /** Budgets of the tournament podium route (#1346), likewise. */ tournaments?: Partial<TournamentLimits>;
  };
  metrics?: { store: RoomMetricsStore; queueLimit?: number; flushEveryMs?: number; waitMs?: number };
  /** Anonymous daily counts of connection outcomes (`POST /connect-failures`, `POST /connect-successes`, #2581). Absent: an in-memory store. `waitMs`: the longest a reply waits for the write (default 1 s). */
  connectOutcomes?: { store: Pick<ConnectOutcomeStore, 'record' | 'read'>; waitMs?: number };
  /** The playtest (#2982): `on` for all of it, `enabled` for the votes. Absent: an in-memory store, both on. */
  playtest?: { store: PlaytestStore; /** Finished playtest matches, for the admin screen. */ matches?: AdminPlaytestSource['matches']; /** The numbers of the moves (#3065); absent: in memory. */ sets?: PlaytestSetStore; /** The same matches per set of numbers. */ setMatches?: AdminPlaytestSource['setMatches']; on?: boolean; enabled?: boolean; /** Votes per address and minute; tests raise it to reach the hourly limits. */ perMinute?: number };
  /** Messages to a closed game (#3210). Without keys they are off. `send` is injected by tests. */
  push?: { keys?: VapidKeys; send?: SendPush };
  /** Feedback and bug reports (#3096). Absent: on. `perMinute`: messages per address; tests raise it to reach the hourly limits. */
  feedback?: { on?: boolean; perMinute?: number };
  /** Anonymous visits and funnel events (`POST /visit`). Absent: an in-memory store. */
  visits?: { store: VisitStore; flushEveryMs?: number; rollUpEveryMs?: number; queueLimit?: number; waitMs?: number };
}

/** A consumer's slice of `AppDeps`: the named top-level members and only the named store members, so a test builds no more than the consumer reads. */
export type DepsOf<K extends Exclude<keyof AppDeps, 'store'>, S extends keyof DocStore = never> = Pick<AppDeps, K> & { store: Pick<DocStore, S> };

/** The request path as the router reads it: an absolute-form target loses its origin, the path ends at `?` or `#`, and
 * percent escapes are decoded. A malformed escape keeps the raw path (the router answers 400). */
function decodedPath(url: string): string {
  const raw = url.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i, '').split(/[?#]/)[0] ?? '';
  try { return decodeURIComponent(raw); } catch { return raw; }
}

declare module 'fastify' { interface FastifyInstance { /** The server clock, resolved once in `buildApp`. */ now: () => number; /** Messages to a closed game (#3210); a test waits for its queue. */ push: Push; } }

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  if (deps.matches && 'economyLive' in deps.matches) throw new Error('buildApp: economyLive comes from the store match config, not AppDeps.matches');
  // A clock under `auth` would be ignored without a word: refuse it, so a caller moves it to `now`.
  if (deps.auth?.now) throw new Error('buildApp: set the clock as AppDeps.now, not auth.now (#1506)');
  const now = deps.now ?? Date.now;
  const limits = deps.limits ?? DEFAULT_LIMITS;
  const app = Fastify({ bodyLimit: limits.bodyBytes, trustProxy: deps.trustProxy ?? false });
  app.decorate('now', now);
  const deletion=deps.deletion;
  const recovery=deletion&&deletionRecovery(()=>deps.store.deletions.reconcile(fileDeletionJournal(deletion.journalPath)),deletion.retryDelaysMs);
  // The one readiness source: the cloud-route gate and `/healthz` both read it, so health matches route behavior.
  const cloudReady=():boolean=>!recovery?.locked()&&deps.cloudReady?.()!==false;
  const deviceOf = deviceLookup(deps);
  app.setErrorHandler(errorHandler(deps));
  withholdUnstorableBodies(app);
  // Before any route: authentication reads `app.accountGuard` and does not depend on which routes are registered.
  registerAccountGuard(app, deps);
  app.addHook('onRequest', async (req,reply) => {
    // Classify by the matched route pattern: the router already decided, so the gate cannot disagree with it. Only a
    // request with no route (legacy save paths, 404) falls back to the decoded path.
    const path=req.routeOptions.url??decodedPath(req.url);
    // Reject obsolete save clients before readiness, authentication, body parsing or rate-limit lookups.
    if(RETIRED_SAVE_PATH.test(path)) {
      return reply.header('Cache-Control','no-store').code(426).send({error:'save-upgrade-required'});
    }
    if(path===ROUTES.connectFailure.path||path===ROUTES.connectSuccess.path||path===ROUTES.visit.path||path===ROUTES.playtest.path||path===ROUTES.playtestVote.path||path===FEEDBACK_ROUTES.feedback.path){
      // Anonymous reports and visit messages (sendBeacon preflights a JSON body) may come from another origin than the page (dev, tests): open these routes, no credentials.
      reply.header('access-control-allow-origin','*');
      if(req.method==='OPTIONS')return reply.code(204).headers({'access-control-allow-methods':'POST','access-control-allow-headers':'content-type','access-control-max-age':'600'}).send();
    }
    const cloud=isCloudPath(path);
    if(!cloudReady() && cloud) {
      return reply.code(503).send({error:'cloud-unavailable'});
    }
    if(cloud&&req.headers.authorization)await deviceOf(req);
  });
  // One shared budget per device for every route without its own config (GET and POST /v4/sync): routes with a
  // route-level rateLimit get a separate child store, which would double the budget. Callers without a valid
  // secret share their IP's bucket. POST /devices sets its own per-IP window.
  app.addHook('onResponse', async (req, reply) => {
    // Never the URL, headers, body or address: the route pattern carries no ids, tokens or addresses. `session` is a keyed
    // hash of a live session and `build` a validated build id (#1655); each is absent when there is none.
    const route = req.routeOptions.url;
    if (!deps.requestLog || route === HEALTH_PATH) return;
    const session = app.accountGuard.logSession(req), build = clientBuild(req.headers['x-wobble-build']);
    deps.requestLog(JSON.stringify({ event: 'request', id: req.id, method: req.method, route: route ?? 'unmatched', status: reply.statusCode, ms: Math.round(reply.elapsedTime),
      ...(session ? { session } : {}), ...(build ? { build } : {}) }));
  });
  await app.register(rateLimit, {
    global: true,
    max: limits.requestsPerMinute,
    timeWindow: '1 minute',
    keyGenerator: async req => { const device = await deviceOf(req); return device ? `device:${device}` : `ip:${clientKey(req.ip)}`; },
  });
  await app.register(websocket, { options: { maxPayload: limits.bodyBytes } }); // the hard cap; the route answers anything over 16 KiB itself
  healthRoutes(app, { ping: deps.ping, probeWrite: deps.probeWrite, writeProbeMs: deps.writeProbeMs, cloudReady, version: deps.version, relay: () => rooms.relayState(), ...(deps.store.economy.economyLive === true ? { economyLive: () => economyLive(deps) } : {}) });
  const outcomes = deps.connectOutcomes?.store ?? memoryConnectOutcomeStore(), outcomeWaitMs = deps.connectOutcomes?.waitMs ?? 1000;
  /** Counting is best effort: a failing or slow store never changes the answer, and never holds a reply longer than `outcomeWaitMs`. */
  const countOutcome = async (kind: 'failure' | 'success', key: string, elapsedMs: number): Promise<void> => {
    try { await withinMs(outcomes.record(now(), kind, key, connectTimeBucket(elapsedMs)), outcomeWaitMs); } catch { console.error(`connect outcome ${kind} not counted`); }
  };
  /** Charge the client first: refused repeats cannot drain the process-wide budget. */
  const charge = (budgets: ReturnType<typeof app.createRateLimit>[]) => async (req: FastifyRequest, reply: FastifyReply) => {
    for (const budget of budgets) {
      const result = await budget(req);
      if (!result.isAllowed && result.isExceeded) return reply.code(429).header('Retry-After', result.ttlInSeconds).send({ error: 'rate-limited' });
    }
  };
  const failureClientBudget = app.createRateLimit({ max: deps.connectFailures?.perMinutePerIp ?? 2, timeWindow: '1 minute', keyGenerator: req => `connect-failures:${clientKey(req.ip)}` });
  const failureGlobalBudget = app.createRateLimit({ max: 10, timeWindow: '1 minute', keyGenerator: () => 'connect-failures' });
  app.post(ROUTES.connectFailure.path, {
    bodyLimit: 1024,
    config: { rateLimit: false },
    onRequest: charge([failureClientBudget, failureGlobalBudget]),
  }, async (req, reply) => {
    if (!ROUTES.connectFailure.req(req.body)) return reply.code(400).send({ error: 'invalid-report' });
    const { reason, role, elapsedMs, ice, gathering, local, remote, build, browser, iceServers } = req.body;
    // Fastify's request logger is disabled. Only this allowlisted JSON reaches stdout, never request metadata.
    console.info(JSON.stringify({ event: 'connect-failure', reason, role, elapsedMs, ice, gathering, local, remote, build, browser,
      ...(iceServers !== undefined ? { iceServers } : {}) }));
    await countOutcome('failure', reason, elapsedMs);
    return reply.code(204).send();
  });
  // One success per opened link, so a client needs about one a match: 4 a minute per client address, 30 a minute in total. The
  // 24 rooms in 30 days seen on production are far below it; a flood costs at most 30 small upserts a minute. Own keys: successes never use the failure budget.
  const successClientBudget = app.createRateLimit({ max: 4, timeWindow: '1 minute', keyGenerator: req => `connect-successes:${clientKey(req.ip)}` });
  const successGlobalBudget = app.createRateLimit({ max: 30, timeWindow: '1 minute', keyGenerator: () => 'connect-successes' });
  app.post(ROUTES.connectSuccess.path, {
    bodyLimit: 128,
    config: { rateLimit: false },
    onRequest: charge([successClientBudget, successGlobalBudget]),
  }, async (req, reply) => {
    // Only the validated path and elapsed time are read: nothing of the request reaches the store or a log.
    if (!ROUTES.connectSuccess.req(req.body)) return reply.code(400).send({ error: 'invalid-report' });
    await countOutcome('success', req.body.path, req.body.elapsedMs);
    return reply.code(204).send();
  });
  const visitStore = deps.visits?.store ?? memoryVisitStore();
  const visits = createVisitRecorder(visitStore, now, deps.visits);
  visitRoutes(app, visits, now);
  const playtestStore = deps.playtest?.store ?? memoryPlaytestStore(), playtestOpen = { on: deps.playtest?.on ?? true, votes: deps.playtest?.enabled ?? true };
  const playtestSets = deps.playtest?.sets ?? memoryPlaytestSetStore(MOVES_STANDARD);
  playtestRoutes(app, playtestStore, playtestSets, now, playtestOpen, deps.playtest?.perMinute);
  const feedbackOn = deps.feedback?.on ?? true;
  feedbackRoutes(app, deps.store.feedback, { on: feedbackOn, cloudReady, perMinute: deps.feedback?.perMinute });
  accountSavesRoutes(app, deps, deviceOf);
  // Presence is built later (it needs the friends store's routes in place); a deletion drops the account from it (#2327), a sign-out of other devices their sockets (#2649).
  let presence: PresenceRoutes | undefined;
  // A sign-out also ends the messages for that device (#3210), and a sign-in takes them from the session it replaces.
  const forget = (done: Promise<void>): Promise<void> => done.catch(() => { console.warn('push: sign-out cleanup failed'); });
  accountsRoutes(app, deps,
    (accountId, kept) => { presence?.dropOtherSessions(accountId, kept); return forget(deps.store.push.removeOtherSessions(accountId, kept)); },
    session => { presence?.signedOut(session); return forget(deps.store.push.removeBySession(session)); },
    (prior, accountId, session) => forget(deps.store.push.replaceSession(prior, accountId, session)));
  accountDeletionRoutes(app,deps,cause=>recovery?.interrupted(cause),accountId=>presence?.drop(accountId));
  devicesRoutes(app, deps, limits);
  syncRoutes(app, deps, limits, deviceOf);
  const metrics = createRoomMetrics(deps.metrics?.store ?? memoryRoomMetricsStore(), now, deps.metrics);
  const ranked = matchesRoutes(app, deps, deviceOf, playtestSets);
  const watch = deps.watch?.enabled === false ? undefined : watchRoutes(app, { now, pingMs: deps.signal?.pingMs ?? SIGNAL_PING_MS }, account => deps.store.friends.presence(account), deps.watch);
  const relayMonths = deps.relayMonths ?? memoryRelayMonthStore();
  // Presence is built below; the push service asks it only when a message is due.
  const pushKeys = deps.push?.keys, policyOrigin = (deps.auth?.policy ?? loadAuthPolicy({})).origin;
  const push = createPush({
    store: deps.store.push, now,
    presence: { watching: id => presence?.watching(id) ?? false, inMatch: id => presence?.inMatch(id) ?? false },
    ...(pushKeys ? { web: { publicKey: pushKeys.publicKey, send: deps.push?.send ?? createWebPush({ vapid: pushKeys, subject: policyOrigin, now }) } } : {}),
  });
  app.decorate('push', push);
  if (push.enabled) {
    const stopReminders = startReminders({ store: deps.store.push, push, quests: ids => deps.store.quests.statesOf(ids), now, playtest: deps.playtest?.on ?? true }, cloudReady);
    app.addHook('onClose', () => { stopReminders(); });
  }
  const rooms = signalRoutes(app, limits, { now, idleMs: deps.signal?.idleMs ?? SIGNAL_IDLE_MS, pingMs: deps.signal?.pingMs ?? SIGNAL_PING_MS, buildIds: deps.signal?.buildIds, playtest: deps.playtest?.on, align: deps.clockAlign, stunUrls: deps.stunUrls, relayMonths }, metrics.observe, deps.turn, ranked, watch, seat => push.guestJoined(seat));
  const tours = tournamentRoomRoutes(app, deps, deviceOf, { now, pingMs: deps.signal?.pingMs ?? SIGNAL_PING_MS }, rooms, deps.tournamentRooms, watch, push);
  replaysRoutes(app, deps, deviceOf, limits);
  boardEntryRoutes(app, deps, deviceOf);
  referralRoutes(app, deps, deviceOf);
  ratingRoutes(app, deps, deviceOf);
  const board = leaderboardRoutes(app, deps, deviceOf);
  publicProfileRoutes(app, deps, board, deviceOf);
  presence = presenceRoutes(app, deps, deviceOf, { now, pingMs: deps.presence?.pingMs ?? PRESENCE_PING_MS }, rooms, tours, watch, push);
  friendsRoutes(app, deps, deviceOf, presence, push);
  pushRoutes(app, deps, deviceOf, push, (seat, accountId) => { rooms.keepForHost(seat, accountId); });
  shopRoutes(app, deps, deviceOf);
  economyRoutes(app, deps, deviceOf);
  achievementRoutes(app, deps, deviceOf);
  questClaimRoutes(app, deps, deviceOf);
  tournamentRoutes(app, deps, deviceOf);
  previewRoutes(app, rooms, limits, (deps.auth?.policy ?? loadAuthPolicy({})).origin);
  const playtestSource: AdminPlaytestSource = { store: playtestStore, matches: deps.playtest?.matches ?? (() => Promise.resolve({ bot: 0, online: 0 })), setMatches: deps.playtest?.setMatches ?? (() => Promise.resolve([])), votesOn: playtestOpen.on && playtestOpen.votes };
  adminPlaytestNumbersRoutes(app, playtestSets, playtestSource);
  adminRoutes(app, deps, async now => { rooms.sweep(); return metrics.snapshot(now, rooms.size); }, async now => visitStore.stats(now), playtestSource);
  adminFeedbackRoutes(app, deps.store.feedback, feedbackOn);
  adminConnectionRoutes(app, { relay: () => rooms.relayStatus(), months: relayMonths, outcomes });
  app.addHook('onClose', async () => { recovery?.stop(); await visits.close(); await metrics.close(); });
  return app;
}
