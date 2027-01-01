import { randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { PRESENCE_CONNECTIONS_MAX, PRESENCE_MAX_BYTES, ROUTES, decodeTeamChallenge, parsePresenceClientMsg, type PresencePass } from '@wobble/shared';
import type { DepsOf } from '../app';
import type { Rooms } from '../rooms';
import type { TournamentRooms } from '../tournament-rooms';
import type { WatchHub } from '../watch';
import { clientKey } from '../client-ip';
import { commandAdmission, type CommandBudget } from '../http/command-admission';
import type { Push } from '../push';
import type { ChallengeAway } from '../challenges';
import { createPresence, createPresencePasses, type Presence, type PresenceConnection } from '../presence';
import { createBudget, sendBounded } from '../signal-budget';
import { guarded, socketFailed } from '../socket-guard';

/** Per-account budgets: passes (a reconnect with backoff takes one each time) and the switch. */
export const PRESENCE_PASSES_PER_MINUTE = 10, PRESENCE_PASSES_PER_HOUR = 300;
export const PRESENCE_SETTINGS_PER_MINUTE = 10, PRESENCE_SETTINGS_PER_HOUR = 120;
/** New presence sockets per address and minute; a refusal costs no socket (HTTP 429 before the upgrade). */
export const PRESENCE_CONNECTS_PER_MINUTE_PER_IP = 30;
/** How often accounts past their grace time turn offline. */
export const PRESENCE_SWEEP_MS = 1_000;
/** A socket that sent no valid `hello` after this long is closed. */
export const PRESENCE_HELLO_MS = 10_000;
/** Messages one socket may send per minute; one more closes it. A client sends one per match start or end. */
export const PRESENCE_MESSAGES_PER_MINUTE = 60;
/** What may wait unsent on one socket; a client that reads nothing is dropped, not buffered. */
export const PRESENCE_MAX_BUFFERED_BYTES = 16 * 1024;

/** The registry plus the sockets behind it: only this module knows which session opened which socket. */
export interface PresenceRoutes extends Presence {
  /** Sign out other devices (#2649): closes every socket of `accountId` that another session than `keptSession` (its hash) opened. */
  dropOtherSessions(accountId: string, keptSession: string): void;
  /** The session (its hash) signed out: it watches nothing as this account any more (#2895). Its client closes the socket. */
  signedOut(session: string): void;
}

/**
 * Presence (#2327): `POST /account/presence/pass` proves the account over HTTP and answers a single-use pass; the socket
 * `GET /presence` redeems it with its first message (`hello`), so no secret goes into a URL. A redeemed socket hears its friends'
 * states and reports its own match starts and ends. `PUT /account/presence/settings` is the 'Show my status to friends' switch.
 * The registry lives in memory (one server process); a restart shows everyone offline until the clients reconnect.
 */
export function presenceRoutes(app: FastifyInstance, deps: DepsOf<'auth' | 'hashSecret', 'accounts' | 'friends'>, deviceOf: (req: FastifyRequest) => Promise<string | null>, clock: { now(): number; pingMs: number }, rooms: Rooms, tours: Pick<TournamentRooms, 'invitable' | 'seated'>, watch?: Pick<WatchHub, 'claim' | 'showStatus' | 'setFriends' | 'pass' | 'retire' | 'signOut' | 'matches'>, push?: Pick<Push, 'enabled' | 'plan'>): PresenceRoutes {
  const store = deps.store.friends;
  const presence = createPresence({ now: clock.now, rooms, tours, matches: watch?.matches });
  const passes = createPresencePasses({ now: clock.now, newToken: () => randomBytes(16).toString('base64url') });
  const admit = commandAdmission(app, deps, deviceOf);
  const passBudget: CommandBudget = { family: 'p:p', perMinute: PRESENCE_PASSES_PER_MINUTE, perHour: PRESENCE_PASSES_PER_HOUR };
  const settingsBudget: CommandBudget = { family: 'p:s', perMinute: PRESENCE_SETTINGS_PER_MINUTE, perHour: PRESENCE_SETTINGS_PER_HOUR };
  const options = { bodyLimit: 1024, config: { rateLimit: false as const, surface: 'board' as const } };
  const perConnection = createBudget(clock.now, { messages: PRESENCE_MESSAGES_PER_MINUTE, bytes: PRESENCE_MESSAGES_PER_MINUTE * PRESENCE_MAX_BYTES });

  /** A pass outlives its session by up to a minute; this read does not extend the idle deadline. */
  const sessionLive = async (session: string): Promise<boolean> => !!deps.auth && !!(await deps.auth.store.session(session, clock.now(), deps.auth.policy.idleMs, clock.now, false));

  /** `heard`: when the client last answered or sent anything; `dead`: dropped for a missed ping. */
  interface Live { socket: { terminate(): void; ping(): void; close(code: number, reason: string): void }; alive: boolean; heard: number; dead: boolean;
    /** Whose pass the socket redeemed; null before `hello`. */ owner: { accountId: string; session: string } | null; /** That session signed out. */ over?: true }
  const sockets = new Set<Live>();
  /** The message for a friend whose game is not open (#3210); undefined when that friend gets none. */
  const awayFriend = async (from: string, publicId: string, team: boolean): Promise<ChallengeAway | undefined> => {
    const to = await store.accountByPublicId(publicId);
    if (!push || !to || to === from) return undefined;
    const name = (await store.hosts(to, [from])).get(from);
    if (!name?.friend) return undefined;
    const send = await push.plan(to, { type: 'invite', name: name.name, path: '/#push=invite', ...(team ? { team } : {}) }, from);
    return send ? { account: to, send: () => { void send(); } } : undefined;
  };
  const sweeper = setInterval(() => { presence.sweep(); perConnection.prune(); }, PRESENCE_SWEEP_MS);
  sweeper.unref();
  const pinger = setInterval(() => {
    // A socket that did not answer the last ping is gone without a close: drop it. Its grace time counts from when it was last
    // heard, so a lost connection reads as offline within the ping interval twice plus the grace time (AC-3: under 30 s).
    for (const live of sockets) {
      if (!live.alive) { live.dead = true; live.socket.terminate(); continue; }
      live.alive = false;
      live.socket.ping();
    }
  }, clock.pingMs);
  pinger.unref();
  app.addHook('onClose', async () => { clearInterval(sweeper); clearInterval(pinger); });

  app.post(ROUTES.presencePass.path, options, async (req, reply) => {
    const { proof } = await admit(req, reply, passBudget);
    // No published, live entry: no presence (the client stops asking until something changes).
    if (!(await store.presence(proof.accountId))) return reply.code(409).send({ error: 'no-entry' });
    return reply.code(201).send(passes.pass(proof.accountId, proof.sessionHash) satisfies PresencePass);
  });
  app.put(ROUTES.presenceSettings.path, options, async (req, reply) => {
    const { proof } = await admit(req, reply, settingsBudget);
    if (!ROUTES.presenceSettings.req(req.body)) return reply.code(400).send({ error: 'invalid-presence-settings' });
    await store.setShowStatus(proof.accountId, req.body.showStatus, app.now());
    presence.setShowStatus(proof.accountId, req.body.showStatus);
    watch?.showStatus(proof.accountId, req.body.showStatus);
    return reply.code(204).send();
  });

  let nextConnection = 0;
  app.get('/presence', {
    websocket: true,
    config: { rateLimit: { max: PRESENCE_CONNECTS_PER_MINUTE_PER_IP, timeWindow: '1 minute', keyGenerator: req => `presence:${clientKey(req.ip)}` } },
  }, socket => {
    const id = `p${nextConnection++}`;
    const live: Live = { socket, alive: true, heard: clock.now(), dead: false, owner: null };
    sockets.add(live);
    const conn: PresenceConnection = { send: msg => sendBounded(socket, JSON.stringify(msg), PRESENCE_MAX_BUFFERED_BYTES), close: () => socket.close(4410, 'gone') };
    /** The redeemed account; null until `hello`, 'pending' while its store read runs. */
    let account: string | null | 'pending' = null, closed = false;
    /** The last `state` sent while the account was read: the client sends it right after `hello` (a match already running). */
    let early: 'online' | 'match' | null = null;
    /** Likewise the seat of that match (`watch-seat`). */
    let earlySeat: string | null = null;
    /** What names this account to the watch routes while the socket is open (#2895). */
    let watchPass: string | undefined;
    const hello = setTimeout(() => { if (account === null || account === 'pending') socket.close(4401, 'no-hello'); }, PRESENCE_HELLO_MS);
    const heard = (): void => { live.alive = true; live.heard = clock.now(); };
    socket.on('pong', heard);
    socket.on('message', guarded('presence', socket, (raw: Buffer, isBinary: boolean) => {
      // `ws` still delivers messages after our own close() until the peer answers it.
      if (socket.readyState !== socket.OPEN) return;
      heard();
      if (!perConnection.take(id, raw.length)) { socket.close(1008, 'rate-limited'); return; }
      const msg = isBinary || raw.length > PRESENCE_MAX_BYTES ? null : parsePresenceClientMsg(raw.toString('utf8'));
      if (!msg) { socket.close(1008, 'bad-request'); return; }
      if (msg.t === 'hello') {
        if (account !== null) { socket.close(1008, 'bad-request'); return; }
        const owner = passes.redeem(msg.pass);
        if (owner === null) { socket.close(4401, 'pass'); return; }
        const { accountId } = owner;
        account = 'pending';
        conn.team = !!msg.team;
        // From here `dropOtherSessions` finds the socket; a session that ended before is caught by the read below.
        live.owner = owner;
        void Promise.all([store.presence(accountId), sessionLive(owner.session)]).then(([found, signedIn]) => {
          if (closed) return;
          if (!signedIn) { socket.close(4401, 'pass'); return; }
          if (!found) { socket.close(4403, 'no-entry'); return; }
          if (presence.connections(accountId) >= PRESENCE_CONNECTIONS_MAX) { socket.close(4429, 'too-many'); return; }
          account = accountId;
          clearTimeout(hello);
          presence.connect({ accountId, ...found }, conn);
          conn.send({ t: 'challenge-teams' });
          conn.send({ t: 'tour-invites' });
          if (!live.over) watchPass = watch?.pass(accountId, owner.session);
          if (watchPass) conn.send({ t: 'watch-pass', pass: watchPass });
          if (early) presence.report(accountId, conn, early);
          if (earlySeat && !live.over) watch?.claim(earlySeat, accountId, owner.session);
        }, () => { if (!closed) socket.close(1011, 'unavailable'); }).catch((e: unknown) => { socketFailed('presence', socket, e); });
        return;
      }
      if (account === 'pending') { if (msg.t === 'state') early = msg.state; else if (msg.t === 'watch-seat') earlySeat = msg.key; return; }
      if (account === null) { socket.close(1008, 'bad-request'); return; }
      // A change over the per-minute limit is dropped (AC-8).
      if (msg.t === 'state') presence.report(account, conn, msg.state);
      else if (msg.t === 'watch-seat') { if (live.owner && !live.over) watch?.claim(msg.key, account, live.owner.session); }
      else if (msg.t === 'tour-invite' || msg.t === 'tour-decline') {
        const check = presence.prepareTourInvite(account, conn, msg);
        if (!check) return;
        // As for a challenge, the store decides. The friend is looked up by the public id, so one who is not connected is known as well;
        // both reads run in every case, so the answer about a hidden friend takes no longer than the one about an absent friend.
        void Promise.all([store.list(account), store.presence(check.friend ?? account)]).then(([list, friend]) => {
          check.complete(list.friends.some(f => f.publicId === msg.publicId), check.friend !== undefined && friend?.showStatus === true);
        }, () => { check.complete(false, false); }).catch((e: unknown) => { socketFailed('presence', socket, e); });
      }
      else {
        const from = account;
        const challenge = (away?: ChallengeAway, charged?: boolean): void => {
          const check = presence.prepareChallenge(from, conn, msg, away, charged);
          if (!check) return;
          // Validate current friendship and visibility authoritatively. Completion rechecks the original socket,
          // challenge identity and deadline: a late read cannot revive a cancellation, disconnect or timeout.
          void Promise.all(check.accounts.map(id => store.presence(id))).then(([a, b]) => {
            check.complete(Boolean(a?.showStatus && b?.showStatus && a.friends.includes(check.accounts[1]) && b.friends.includes(check.accounts[0])));
          }, () => { check.complete(false); }).catch((e: unknown) => { socketFailed('presence', socket, e); });
        };
        const target = msg.t === 'challenge-send' ? presence.accountOf(msg.publicId) : undefined;
        if (msg.t !== 'challenge-send' || !push?.enabled || (target && presence.watching(target))) challenge();
        // The invite limit comes before the reads for a friend who is away.
        else if (presence.chargeInvite(from, conn)) void awayFriend(from, msg.publicId, !!decodeTeamChallenge(msg.rules)).then(away => { challenge(away, true); }, () => { challenge(undefined, true); }).catch((e: unknown) => { socketFailed('presence', socket, e); });
      }
    }));
    socket.on('close', () => {
      closed = true;
      clearTimeout(hello);
      sockets.delete(live);
      perConnection.release(id);
      if (watchPass) watch?.retire(watchPass);
      if (account !== null && account !== 'pending') presence.disconnect(account, conn, live.dead ? live.heard : clock.now());
    });
  });
  return {
    ...presence,
    drop(accountId) { presence.drop(accountId); watch?.showStatus(accountId, false); watch?.signOut(who => who.account === accountId); },
    setFriends(accountId, friends) { presence.setFriends(accountId, friends); watch?.setFriends(accountId, friends); },
    signedOut(session) {
      for (const live of sockets) if (live.owner?.session === session) live.over = true;   // also one whose account is still being read
      watch?.signOut(who => who.session === session);
    },
    dropOtherSessions(accountId, keptSession) {
      watch?.signOut(who => who.account === accountId && who.session !== keptSession);
      for (const { owner, socket } of sockets) if (owner?.accountId === accountId && owner.session !== keptSession) socket.close(4410, 'gone');
    },
  };
}
