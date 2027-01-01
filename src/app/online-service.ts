import { fixedDaytime } from '../config/arenas';
import { weekendBonusAt } from '@wobble/shared';
import { pickDaytime } from '../data/daytime';
import type { SeasonId } from '../data/seasons';
import type { Channel } from '../net/channel';
import type { ProfiledChannel } from '../net/channel-profile';
import { CONNECT_TIMEOUT_MS, FRIENDS_CAN_WATCH, SIGNAL_PATH, type IceServer, type LinkPath } from '../config/net';
import { getLang, t } from '../i18n';
import { QUICK_RULES, searchRules, type RuleInputs, type TeamRules } from '../config/rules';
import { isPlaytest, playtestRules } from '../game/playtest';
import { teamRoomRules } from '../game/team-match';
import type { OnlineRating, TurnRefusal } from '../config/online-view';
import { BRACKET, BRACKET_UNPAID, RANKED, UNRATED, TEAM_ROOM } from '../config/match-policy';
import { onlineTeam, type TeamPlace } from '../config/team';
import type { OnlineActions } from '../ui/contracts/online';
import { turnRefusalKey } from '../ui/text-keys';
import type { SessionDeps } from '../game/session';
import { onlineMatchLog, replayFromOnlineLog, withPeerPublicId } from '../game/online-log';
import { isLive, onlineMatch, type OnlineStart } from '../game/online-match';
import { matchReplayRules } from '../game/match-rules';
import type { AppState } from '../game/state';
import { connectPeer, guestHandshake, hostHandshake } from '../net/connection';
import { ConnectError, EventConnectError, HandshakeError } from '../net/connect-error';
import type { HandshakeGuest, HandshakeHost, HandshakeResult } from '../net/handshake';
import { summarizeConnectSuccess } from '../net/connect-diagnostics';
import { eventAdmits, eventForWeek, isEventPlaylist, pickCustomRules, rankedModeOf, sameEventPlaylist, SIGNAL_IDLE_MS, type EventPlaylist, type RankedMode, type WeeklyEventDescriptor } from '@wobble/shared/protocol';
import { eventRuleInputs } from '../config/weekly-event';
import { bufferHello } from '../net/hello-inbox';
import { connectSignaling } from '../net/signaling';
import type { ConnectCommon, ConnectOptions, PeerLink } from '../net/webrtc';
import type { Rng } from '../sim/rng';
import { SIM_VERSION } from '../sim/version';
import { sendConnectFailureReport, reportOpenLink } from './online/connect-report';
import { failureOf, failureVerdict, type FailureVerdict } from './online/failure-verdict';
import type { OnlineAttempt, OnlineAttemptState } from './online/session';
import { createOnlineSession } from './online/session';
import { pageCertificate } from './online/page-certificate';
import { startGate } from './start-gate';
import { createQuickMatch, QuickUnanswered, RankedFailed, RankedTurboRefused, QUICK_START_MS, QUICK_WAIT_PEER_MS } from './online/quick-match';
import { createCosmetics, type CosmeticsPorts, type InviteDeps } from './online/cosmetics';
import { watchEarlyLink, type EarlyLink } from './online/early-link';
import { createReconnect, type ReconnectPorts } from './online/reconnect';
import { createEventSession } from './online/event-session';
import { createMatchSeat, type SeatLog, type SeatTimers, type TicketClient } from './online/match-ticket';
import { declaredOf } from './online/declared';
import { createSeatTickets, TICKET_DEADLINE_MS } from './online/seat-tickets';
import { createPeerPublicId } from './online/peer-public-id';
import { matchLate } from './online/match-late';
import type { WatchBudget, WatchStream } from './online/watch-stream';
import type { QueuedResult } from '../storage/account-economy';
import { unsentResult } from './unsent-result';
import type { MatchDeclared, MatchTicket, Spectators, WatchLook, WatchRules } from '@wobble/shared/protocol';
import type { Cosmetics } from '../net/protocol';
import type { PlayedTicket } from './local-tickets';
import type { ReturnMatch } from './online/return';
import type { ReturnSearch } from './online/come-back';
import { createTicketIssuer, ONLINE_BACKOFF } from './ticket-issuer';
import { estimateFor, matchAwards, type MatchAwards } from './settlement';
import type { HandshakePreview } from '../net/handshake';

/** A host may wait this long for a friend to type the code; a guest gives up sooner, it knows the room exists. The server drops a lone host's room after the same time (it cannot be refreshed), so both read `SIGNAL_IDLE_MS`. */
export const HOST_WAIT_MS = SIGNAL_IDLE_MS;
const GUEST_CONNECT_MS = CONNECT_TIMEOUT_MS;
export { TICKET_DEADLINE_MS };

export { failureOf } from './online/failure-verdict';

/** `ws://host/api/signal` next to the page; Caddy (production) and the Vite proxy (dev) forward `/api`. */
export function signalUrlFor(loc: Pick<Location, 'protocol' | 'host'>): string {
  return `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}${SIGNAL_PATH}`;
}

export interface OnlineDeps {
  app: AppState;
  signalUrl: string;
  /**
   * The match code (game-view chunk, #2088), awaited before a new attempt opens its transport: no peer meets this side before
   * it can start a match, so both peers start or neither does. A rejection fails the attempt like any connect failure.
   */
  matchCode?(): Promise<unknown>;
  /** The moves of a playtest and their controls (#2982): only a match with them waits for this. */
  playtestCode?(): Promise<unknown>;
  /** What a match of two against two needs (#3000), the moves included; only a room for one waits for this. */
  teamCode?(): Promise<unknown>;
  /** False keeps debug fixtures STUN-only even when signaling offers TURN. Default: true. */
  allowTurn?: boolean;
  /** The build id both sides compare; a function so the debug hook can override it. */
  build(): string;
  /** Monotonic milliseconds (`performance.now`). */
  now(): number;
  /** Epoch milliseconds; event time uses a server anchor after the capability probe. */
  wallNow?(): number;
  /** Every timer of the service (deadlines, the search ticker, the quick start, the leave grace, the seat). Default: `setTimeout`. */
  timers?: SeatTimers;
  /** The one non-simulation random source: seeds, a random ball. */
  rng: Rng;
  /**
   * Skin parts the opponent's look may need (#2091): null when all are loaded, else their load. A connection waits for it
   * before it opens, so the handshake, its listeners and the match start never wait on a download. Absent: never waits.
   */
  skinParts?(): Promise<void> | null;
  /** The seasons this device shows now; as host they go to the guest in `hello`. Default: none. */
  seasons?(): readonly SeasonId[];
  /** Same optional device recorder destination as local matches. */
  replay?: SessionDeps['replay'];
  /** The match begins, or goes on after its page was closed (`resumed`, #2964): close the menu, hide the screens. */
  openMatch(resumed: boolean): void;
  /** Keeps the running match for a page that is closed or crashes (#2964). Absent: no match can be taken up again. */
  returns?(): { began(m: ReturnMatch): void; left(): void } | null;
  /** Persist a running local departure before the service restores local mode. */
  leaving?(): void;
  /** A rematch handshake succeeded and its match begins (not the first match of a link); the rematch achievement counts it. */
  rematchStarted?(): void;
  /** Something the screens show changed behind their back. */
  changed(): void;
  /** A local bot match begins (mode, settings and a new game); the quick-match search goes on behind it. */
  startBot(event?: WeeklyEventDescriptor): void;
  /** A short message outside any screen (a toast): the background search ended. */
  notify(text: string): void;
  /** Hands a file to the player (a browser download); `app/wiring.ts` implements it. */
  download(name: string, text: string): void;
  /** The network adapters; tests pass fakes. */
  /** Optional test transport decorator; production omits it. */
  profileChannel?: (channel: Channel) => ProfiledChannel;
  /** Test switch of the live stream (#2895), see `createDebugSession`; null or absent follows the server. */
  forceWatch?: boolean | null;
  /** The signed-in account has the seat `key` of a match that may be watched (#2895). */
  claimSeat?(key: string): void;
  /** Who is signed in, for the watching of others: undefined while the account read is not done or failed. Absent: nobody. */
  watchedAccount?(): string | null | undefined;
  /** Who may watch the private matches this player hosts, room or challenge (#2895). Absent: the host is not asked, and neither the server nor the guest hears of it. */
  spectators?(): Spectators | undefined;
  /** Invite achievement: the host's token, the guest's own id for hashing, and the host's record of a link-joined guest. */
  invite?: InviteDeps;
  /** The server's gold and XP of a live profile (#1983): the level the handshake sends. Absent: the profile's own stats. */
  serverEconomy?: CosmeticsPorts['serverEconomy'];
  publicIdOf?: CosmeticsPorts['publicIdOf'];
  /** `certificate`: the page's one DTLS certificate (`pageCertificate`); without it every link shows a new fingerprint and no reconnect is accepted. */
  net?: { connectSignaling: typeof connectSignaling; connectPeer: typeof connectPeer; certificate?: () => Promise<RTCCertificate | null> };
  /** The match ticket routes (#1329); absent without an account API. A seat that is signed out never calls them. */
  tickets?: TicketClient;
  /** The signed-in account, read when a seat is created; null when signed out. */
  account?(): string | null;
  /** A finished match whose log the server never took (#1346): the result queue holds it and sends it later. */
  unsent?(e: Omit<QueuedResult, 'state'>): void;
  /** The first tick of an online match ran on a ticket of this account and profile (#2794). */
  ticketPlayed?(t: PlayedTicket): void;
  /** This device's seat of a match closed (any way): the economy of that profile may have changed on the server. */
  seatClosed?(profileId: string): void;
  /** The rating step of this match's seat, once it landed (#1449): the ranked search's rating takes a rated step without a read. */
  rated?(step: OnlineRating, mode: RankedMode): void;
  /** A ranked search began without a choice on a server with both modes (#2926): the search is over, the player chooses. */
  chooseRanked?(end: () => void): boolean;
  /** A ranked match starts on its ticket: the mode played last (#2926). */
  rankedStarted?(mode: RankedMode): void;
  /** Where ticket verdicts are logged. Default: the console. */
  log?: SeatLog;
}

/** A `leave` sent just before the link closes needs this long to get out; closing at once may drop it. */
const LEAVE_GRACE_MS = 300;
/** How long a guest or a returning page loads the moves of a playtest (#2982) before it gives up the match: the other player waits. */
const MOVES_LOAD_MS = 10_000;

/** `retryReach` is the app's (`app/online-reach.ts`): it reads the browser, which the service never does. */
export interface OnlineService extends Omit<OnlineActions, 'retryReach'> {
  /** Back into the waiting room this player opened before the game was closed (#3210). */
  resumeRoom(room: { code: string; seat: string; rules: RuleInputs }): void;
  challenge(room: { code: string; seat: string; role: 'host' | 'guest'; rules?: RuleInputs; bracket?: 'paid' | 'unpaid' }): void;
  /** How this player looks to others: the look a tournament between devices shows (#2892). */
  look(): WatchLook;
  currentEvent(): Promise<WeeklyEventDescriptor>;
  eventNow(): number;
  /** Called at the confirmed game-over boundary, once per runner. */
  recordReplay(): void;
  /** Test hook (`__wbDebug.online.exportLog`): after a match, saves its input log as a file; does nothing while there is none. */
  exportLog(): void;
  /** The opponent's public id the server confirmed for the last match (#2370); null without one. Add friend uses it (#2326). */
  peerPublicId(): string | null;
  /** How many people watch the running match (#2895). */
  viewers(): number;
  /** The seat token of the room this player is in; the server is told it for the message of a join (#3210). */
  seatToken(): string | null;
  /** Takes up the match of a closed page (#2964). True once it runs here; false when the time is over or the player went on to something else. */
  comeBack(run: ReturnSearch): Promise<boolean>;
  /** Two against two (#3000): this player's own place, and from the host the level of the bots. A place the other player has is not given away. */
  lineUp(change: { place?: TeamPlace; level?: number }): void;
  /** The path of the link in use, asked now (#2967); null without a link. */
  linkPath(): Promise<LinkPath> | null;
  /** How long nothing came from the other side (#2967); 0 without a link. */
  silentMs(): number;
  /** Test hook (`__wbDebug.online.dropLink`): closes the link as if the network dropped; the reconnect takes over. */
  dropLink(): void;
}

const lookOf = ({ name, country, color, ball, skin }: Cosmetics): WatchLook => ({ name, country, color, ball, skin: { id: skin.id, parts: [...skin.parts] } });
/** A running match that hears nothing for this long after its signaling socket died has lost its path. */
const PATH_SILENT_MS = 1000;
/** When to look, counted from the death of the socket: later than the silence, because the last messages of the old path still arrive after it. */
const PATH_CHECK_MS = 1500;

/** Wires signaling, WebRTC, handshake and the online mode (`game/online-match.ts`) to the screens' `OnlineActions`. */
export function createOnlineService(deps: OnlineDeps): OnlineService {
  const source = deps.net ?? { connectSignaling, connectPeer, certificate: pageCertificate };
  /** Survives retries, replacement sockets and new rooms for this page's online service. */
  const turn: NonNullable<ConnectOptions['turn']> = {};
  const allowTurn = deps.allowTurn ?? true;
  const profiles = new WeakMap<PeerLink, ProfiledChannel>();
  const connectProfiled: typeof connectPeer = options => source.connectPeer(options).then(raw => {
    if (!deps.profileChannel) return raw;
    const profile = deps.profileChannel(raw.channel);
    const wrapped: PeerLink = { ...raw, channel: profile.channel, close() { profile.dispose(); raw.close(); } };
    raw.onClose(() => profile.dispose()); profiles.set(wrapped, profile);
    return wrapped;
  });
  const d = { ...deps, net: { ...source, connectPeer: connectProfiled } };
  const { app } = d, S = app.session, match = onlineMatch(app), o = S.online, c = o.conn;
  match.conn.subscribe(() => d.changed());
  const events = createEventSession({ connect: () => d.net.connectSignaling(d.signalUrl), now: d.now, wallNow: () => d.wallNow?.() ?? Date.now() });
  let recordedRunner: typeof o.runner = null;
  const { own, inviteOffer, linkJoinOf, countLinkJoin, newSeed } = createCosmetics({ session: S, rng: d.rng, invite: d.invite, serverEconomy: d.serverEconomy, publicIdOf: d.publicIdOf });
  const tickets = d.tickets ?? null;
  const seatLog: SeatLog = d.log ?? { info: line => console.info(line), warn: line => console.warn(line) };
  const timers: SeatTimers = d.timers ?? { set: (fn, ms) => setTimeout(fn, ms), clear: h => clearTimeout(h as ReturnType<typeof setTimeout>) };
  // Online backs off only on 404 (`ONLINE_BACKOFF`): a refusal or no answer leaves this match unverified, the next one asks again.
  const issuer = tickets ? createTicketIssuer({ client: tickets, now: d.now, timers, deadlineMs: TICKET_DEADLINE_MS, backsOff: ONLINE_BACKOFF }) : null;
  /** What this seat claims at match start, stored unverified by the server (slice 4 checks it). */
  const declared = (): MatchDeclared => declaredOf(own(), d.wallNow?.() ?? Date.now());
  const seatTickets = createSeatTickets({ issuer, usable: () => !!tickets?.usable(), profile: () => S.profile?.id ?? null, declared, log: seatLog, timers });
  /** The other seat's hello public id, confirmed on this match's ticket (#2370); the replay links only a confirmed one. */
  const peerPublicId = createPeerPublicId(tickets);
  /** The guest's ticket, before `welcome`: casual joins the host's (the join precedes `start`, the server bounds checkpoints from it), ranked takes the server's. A ranked hello that does not fit ends the pairing, never an unverified match. */
  async function admit(g: OnlineAttempt, preview: HandshakePreview): Promise<void> {
    // The host can start right after the `welcome`, so the moves are here before it; without them there is no match.
    if (preview.rules.moves !== undefined) await withinMs(movesFor(preview.rules), MOVES_LOAD_MS);
    if (!g.isCurrent()) return;
    const ranked = g.run(r => { r.ticket = null; return r.ranked; }) ?? seatTickets.rankedWait();
    const t = await seatTickets.ticketFor({ ranked }, { kind: 'guest', policy: c.policy.ticket, preview });
    if (t === 'refused') { if (g.isCurrent()) fail(g, new RankedFailed()); return; }
    if (t) g.run(r => { r.ticket = t; });
  }
  /** The seat of this match's ticket, when both sides agreed on it. */
  function seatFor(g: OnlineAttempt, result: HandshakeResult, side: 0 | 1): ReturnType<typeof createMatchSeat> | null {
    const taken = g.run(r => { const t = r.ticket; r.ticket = null; return t; }) ?? null;
    const ticket = seatTickets.seat(taken, result, side);
    if (!ticket || !tickets) return null;
    // The seat belongs to the account and profile that play it now, at match start: a sign-out, an account switch or a profile
    // switch before the log goes out does not move its result.
    const profileId = S.profile?.id ?? null, accountId = d.account?.() ?? null;
    let awards: MatchAwards | null = null;
    const seat: ReturnType<typeof createMatchSeat> = createMatchSeat({
      client: tickets, ticket, timers, log: seatLog,
      // The end screen shows it and the next ranked search starts from it (#1449); a seat of an earlier match lands nowhere.
      onRating: r => { if (match.rate(seat, r)) d.rated?.(r, rankedModeOf(ticket.rules)); d.changed(); if (profileId !== null) d.seatClosed?.(profileId); },
      onPlayed: () => { if (profileId !== null && accountId !== null) d.ticketPlayed?.({ account: accountId, profiles: [profileId], expiresAt: ticket.expiresAt }); },
      onEnded: () => { awards = matchAwards(S); },
      onUnsent: submission => {
        if (profileId === null || accountId === null || !awards) return;
        d.unsent?.(unsentResult({ accountId, ticketId: ticket.id, submission, expiresAt: ticket.expiresAt, participants: [{ profileId, estimate: estimateFor(awards, side) }] }));
      },
    });
    return seat;
  }
  /** Who may watch the match of the current room, as this host chose it (#2895). */
  const chosen = () => attempts.current().run(r => r.spectators);
  const lineUpChanged = (team: TeamRules): void => { if (teamRoom) teamRoom = { ...teamRoom, team }; match.lineUp(team); d.changed(); };
  /** The host's handshake of a first link or a rematch: the hello carries the ticket's seed and id, or a fresh seed without one. */
  const hostShake = (l: PeerLink, rules: RuleInputs, ticket: MatchTicket | null, playlist: WeeklyEventDescriptor | undefined, allowInvite = true): HandshakeHost =>
    hostHandshake({ channel: l.channel, build: d.build(), rules, seed: ticket?.seed ?? newSeed(), daytime: (rules.custom.on ? fixedDaytime(rules.custom.daytime) : undefined) ?? pickDaytime(d.rng), seasons: [...(d.seasons?.() ?? [])], cosmetics: own(), now: d.now, onTeam: lineUpChanged, invite: allowInvite ? inviteOffer() : undefined, playlist, ...(ticket ? { ticket: ticket.id } : {}), ...(FRIENDS_CAN_WATCH ? { spectators: chosen() } : {}) });
  /** The guest's handshake of a first link or a rematch; Ranked (paired) admits the server's ticket, every other match joins the host's. */
  const guestShake = (g: OnlineAttempt, channel: Channel, viaLink: boolean, expect: { rules?: RuleInputs; playlist?: WeeklyEventDescriptor; hostLineUp?: boolean }): HandshakeGuest =>
    guestHandshake({ channel, build: d.build(), cosmetics: own(), now: d.now, onTeam: lineUpChanged, linkJoin: linkJoinOf(viaLink), admit: p => admit(g, p),
      expectPlaylist: expect.playlist, ...(expect.rules ? { expectRules: expect.rules } : {}), ...(expect.hostLineUp ? { hostLineUp: true } : {}) });
  /** This page looks for the match of a closed one: for the server that match runs. */
  let returning = false;
  const { attempts, signalLife } = createOnlineSession({
    connect: () => d.net.connectSignaling(d.signalUrl),
    isHost: () => c.role === 'host',
    running: () => returning || isLive(o.phase),
    ...(FRIENDS_CAN_WATCH ? { spectators: () => chosen() } : {}),
    freshParts: () => ({ event: events.fresh(), ranked: seatTickets.rankedWait() }),
    setLink: up => match.setLink(up),
    peerAsks: () => prepareLink(attempts.current()),
    socketLost: () => checkPath(attempts.current()),
    replaced: () => { seatTaken(); },
  });
  const openSignal = () => {
    const sig = signalLife.open();
    const g = attempts.current();
    sig.onMessage(msg => {
      if (msg.t !== 'playlist' || !g.isCurrent()) return;
      if (!g.run(r => r.event.observe(msg.playlist, msg.serverTime))) return;
      d.changed();
    });
    return sig;
  };
  const signal = signalLife.session, announceMatch = signalLife.announce;
  const selected = (g: OnlineAttempt): WeeklyEventDescriptor | null => g.run(r => r.event.selected) ?? null;
  const room = (g: OnlineAttempt): WeeklyEventDescriptor | null => g.run(r => r.event.room) ?? null;
  const quick = createQuickMatch<OnlineAttempt>({
    fail: (a, e) => fail(a, e),
    view: {
      acceptLeft: () => c.acceptLeft,
      setAcceptLeft: n => match.conn.apply({ type: 'acceptLeft', seconds: n }),
      setAlternatives: on => match.conn.apply({ type: 'alternatives', on }),
      setBackground: on => match.conn.apply({ type: 'background', on }),
    },
  });

  function reportFailure(g: OnlineAttempt, e: unknown): void {
    g.run(r => {
      const a = r.report;
      if (!a || a.finished) return;
      a.finished = true; // teardown can reject the handshake again
      if (e instanceof QuickUnanswered || (quick.searching && e instanceof ConnectError && e.reason === 'signaling-closed' && !signal.paired)) return;
      sendConnectFailureReport(e, a, { build: d.build, now: d.now, signalUrl: d.signalUrl });
    });
  }

  /** Quick and Ranked search: redraw the status clock once a second while waiting. A quick host may be seated before an opponent arrives. */
  let searchTicker: unknown;
  const stopSearchTicker = (): void => { if (searchTicker !== undefined) { timers.clear(searchTicker); searchTicker = undefined; } };
  /** Starts the ticker unless it runs: a retry keeps the cadence of the first try. */
  const startSearchTicker = (): void => {
    if (searchTicker !== undefined) return;
    const tick = (): void => { searchTicker = timers.set(() => { tick(); d.changed(); }, 1000); };
    tick();
  };

  /** The last search, room or join the player started: what Retry on the search screen runs again. */
  let lastStart: (() => void) | null = null;
  /** This side asked for a playtest (#2982): a search among playtest players, or a room with the moves. */
  let playtest = false;
  /** This side made a room for two against two (#3000): its rules, until the player begins something else. */
  let teamRoom: RuleInputs | null = null;
  const sought = (): RuleInputs => playtest ? playtestRules(S) : searchRules(c.rankedMode);
  const movesFor = async (rules: RuleInputs): Promise<void> => {
    if (rules.moves === undefined) return;
    const load = rules.team ? d.teamCode : d.playtestCode;
    if (!load) throw new HandshakeError('invalid');
    await load();
  };
  /** Refuses the match when `work` fails or takes longer than `ms`. */
  const withinMs = (work: Promise<void>, ms: number): Promise<void> => new Promise((resolve, reject) => {
    const refuse = (): void => { reject(new HandshakeError('invalid')); }, limit = timers.set(refuse, ms);
    work.then(resolve, refuse).finally(() => { timers.clear(limit); });
  });

  /** The player begins or leaves something: a match that waits for this device goes with it. */
  function reset(): void {
    playtest = false; teamRoom = null;
    returning = false; d.returns?.()?.left();
    clearAttempt();
  }
  function clearAttempt(): void {
    // A new attempt is the new "last online attempt": an earlier unreachable server no longer counts. Offline stays the browser's.
    if (o.reach === 'unreachable') match.setReach('ok');
    stopSearchTicker();
    events.cancel();
    quick.clearWatchdog();
    attempts.supersede();   // the new attempt starts with no link, handshake, pin or link flag
    signal.forgetSeat();
    quick.clearAccepts();
    match.conn.apply({ type: 'reset' });
    quick.clearAlternatives();
    quick.stopSearch();
  }
  /** Another window holds this seat now (#3210): this one stops waiting and never asks for the seat again. */
  function seatTaken(): void {
    signal.forgetSeat();
    if (returning || isLive(o.phase) || (c.phase !== 'waiting' && c.phase !== 'connecting' && c.phase !== 'found')) return;
    lastStart = null;
    stopSearchTicker(); quick.clearWatchdog(); quick.stopSearch();
    attempts.supersede();   // the connect that now ends has nothing to say
    match.conn.apply({ type: 'failed', error: 'replaced' });
  }
  function fail(g: OnlineAttempt, e: unknown): void {
    if (!g.isCurrent()) return;
    // Two people who met in a room of two against two (#3248) are in a room like any other.
    const spentReservation = g.run(r => r.challengeRules !== null && !(r.challengeRules.team && r.hs));
    const event = selected(g);
    const eventExpired = quick.searching && !!event && !eventAdmits(event, 'searching', events.now());
    const verdict = failureVerdict({
      failure: failureOf(e),
      kind: e instanceof EventConnectError ? 'event' : e instanceof ConnectError ? 'connect' : e instanceof QuickUnanswered ? 'unanswered' : 'other',
      searching: quick.searching, opened: signal.opened, paired: signal.paired,
      retryAllowed: c.policy.retry, ranked: c.policy.failure === 'ranked', canRetry: quick.canRetry(),
      eventExpired, background: c.background,
    });
    // Telemetry keeps the original error (or admission expiry), before Ranked/lonely presentation mapping.
    reportFailure(g, eventExpired ? new EventConnectError('event-expired') : e);
    if (verdict.kind !== 'retry') stopSearchTicker();
    if (verdict.unreachable) match.setReach('unreachable');
    if (verdict.kind === 'retry') {
      const next = attempts.supersede();
      if (event) next.run(r => r.event.admit(event));
      quick.clearWatchdog(); quick.clearAccepts(); startQuickAttempt(next); return;
    }
    if (quick.searching) {
      quick.stopSearch(); quick.clearWatchdog();
      attempts.supersede();   // the release's late handshake rejection must not replace this verdict
    }
    if (verdict.kind === 'background') { endBackground(verdict); return; }
    const error = spentReservation && verdict.failure !== 'version' && verdict.failure !== 'signin' ? 'room-expired' : verdict.failure;
    match.conn.apply({ type: 'failed', error });
    g.release();
  }

  /** A notice ends the background search while the bot match goes on. */
  function endBackground(verdict: FailureVerdict): void {
    const text = verdict.textKind === 'unanswered' ? t('online.bg.unanswered') : t(`online.err.${verdict.failure}`);
    match.conn.apply({ type: 'reset' });
    quick.clearAlternatives();
    d.notify(text);
  }

  /** ICE says that the link in use is `disconnected`. */
  let iceWeak = false;
  let early: EarlyLink | undefined;
  /** Prepares a link as soon as the running match stands still (#2970), on top of what ICE and the signaling socket say. */
  function watchPlay(g: OnlineAttempt): void {
    const { runner } = o;
    early = watchEarlyLink({
      running: () => g.isCurrent() && o.runner === runner && isLive(o.phase),
      waiting: () => o.phase === 'playing' && !!runner?.netStats().waiting,
      prepare: more => prepareLink(g, more),
      recovered: () => { if (!iceWeak) reconnector.recovered(g); },
      now: d.now, timers,
    });
  }

  /** `l` is the attempt's link now; call only while `g` is current. */
  function watch(g: OnlineAttempt, l: PeerLink): void {
    g.run(r => { r.linkState = 'up'; });
    match.setLink(true); signal.forgetReady();
    iceWeak = false;
    l.onWeak(weak => {
      if (g.run(r => r.link) !== l) return;
      iceWeak = weak;
      if (weak) prepareLink(g); else if (!early?.active) reconnector.recovered(g);
    });
    l.onClose(() => g.run(r => {
      if (l !== r.link) return;
      r.linkState = 'down'; match.setLink(false);
      if (isLive(o.phase) || match.holdsResult()) { match.linkLost(); void reconnector.reconnect(g); d.changed(); }
      else if (o.phase === 'ended') d.changed();   // retain the match's result; the screen offers a new room
      else if (!returning && (c.phase === 'connecting' || c.phase === 'found')) fail(g, new HandshakeError('closed'));
    }));
  }

  /** The link in use may be going: another one is prepared beside it while the match goes on. */
  function prepareLink(g: OnlineAttempt, more?: () => boolean): void {
    if (g.run(r => r.linkState) === 'up') void reconnector.prepare(g, more);
  }
  /**
   * The signaling socket died. A phone that changes its network loses it at once, seconds before ICE says `disconnected`; a
   * restarted server takes it too, but the peer is still heard then. Both sides send every tick, so silence tells them apart.
   */
  function checkPath(g: OnlineAttempt): void {
    timers.set(() => {
      if (o.phase === 'playing' && (g.run(r => r.link?.silentMs()) ?? 0) >= PATH_SILENT_MS) prepareLink(g);
    }, PATH_CHECK_MS);
  }

  /** Prepare the page certificate before opening signaling or starting the transport timer. */
  function withCertificate(g: OnlineAttempt, start: (servers: readonly IceServer[], certificate: RTCCertificate | undefined) => Promise<PeerLink>): Promise<PeerLink> {
    // The match code (#2088) and the skin parts (#2091) come before the transport: no peer meets this side before it can start.
    const late = d.matchCode?.() ?? null, code = playtest || teamRoom ? Promise.all([late, movesFor(teamRoom ?? sought())]) : late, parts = d.skinParts?.() ?? null, cert = d.net.certificate?.() ?? null;
    const until = code || parts ? Promise.all([code, parts, cert]).then(([, , c]) => c) : cert;
    return new Promise<PeerLink>((resolve, reject) => startGate(g.isCurrent)(until, {
      run: c => { try { resolve(start(signal.stun, c ?? undefined)); } catch (e) { reject(e); } },
      failed: reject,
      superseded: () => reject(new ConnectError('signaling-closed')),
    }));
  }
  /** A new link stands: the match goes on over it (both sides `sync`), the rematch handshake listens on it. Call only while `g` is current. */
  function adopt(g: OnlineAttempt, l: PeerLink): boolean {
    const held = g.run(r => {
      const replaced = r.link;
      r.link = l; watch(g, l);
      if (replaced && replaced !== l) replaced.close();   // after a reconnect; its close is no news: `r.link` is the new one
      if (c.role === 'guest') { r.inbox?.dispose(); r.inbox = bufferHello(l.channel); }
      return true;
    });
    if (!held) { l.close(); return false; }   // superseded: nobody else would close it
    showPair(g, l);
    return true;
  }
  function turnUnavailable(reason: TurnRefusal): void {
    match.conn.apply({ type: 'turnUnavailable', reason });
    d.notify(t(turnRefusalKey(reason)));
  }
  const relinkPorts: ReconnectPorts<OnlineAttemptState> = {
    linkNeeded: () => isLive(o.phase) || match.holdsResult(),
    playlist: () => o.playlist ?? undefined,
    onPlaylist: (g, event, serverTime) => { g.run(r => r.event.setRoom(event, serverTime)); },
    withCertificate,
    connectPeer: d.net.connectPeer,
    turn, allowTurn, onTurnUnavailable: turnUnavailable,
    signal: signalLife,
    conn: () => c,
    match,
    phase: () => o.phase,
    reconnectSince: () => o.reconnectSince,
    adopt,
    changed: () => d.changed(),
    now: () => d.now(),
  };
  const reconnector = createReconnect(relinkPorts);
  /** Asked once the handshake's round trips ran: right after the channel opens ICE may still report a provisional pair. */
  function showPair(g: OnlineAttempt, l: PeerLink): void {
    void l.pairType().then(t => g.run(() => { match.conn.apply({ type: 'pairType', value: t }); console.info(summarizeConnectSuccess(c.quick ? 'quick' : c.role ?? 'peer', t)); }), () => {});
  }
  /** Call only while `g` is current. */
  function begin(g: OnlineAttempt, result: HandshakeResult, side: 0 | 1, l: PeerLink, startDelayMs = 0): void {
    // Time to link: from the start of the negotiation with the other side to the open link, so no wait for a guest, no quick
    // countdown, accept decision or ranked ticket. Only a first link has report state; a rematch reports nothing.
    const linkedAfterMs = g.run(r => { const a = r.report; return a && !a.finished && a.negotiated !== undefined && a.linked !== undefined ? Math.max(0, a.linked - a.negotiated) : null; });
    g.run(r => {
      r.event.clear();
      r.report = null;
      // The handshake is over; its listener would swallow the hello of the next one.
      r.hs?.shake.close(); r.hs = null;
      r.inbox?.clear();
    });
    match.conn.apply({ type: 'rematchAsked', asked: false });
    if (linkedAfterMs != null) reportOpenLink(l, linkedAfterMs, d.signalUrl); // never awaited: the start below does not wait for it
    stopSearchTicker();
    quick.stopSearch(); quick.clearAccepts(); quick.clearWatchdog(); quick.clearAlternatives();
    g.run(r => { r.pinned = l.remoteFingerprint; });
    play(g, result, side, l, { startDelayMs: signal.align ? startDelayMs : 0 });
  }
  /** The match runs over `l` from now on: from its start, or from where a closed page left it. */
  function play(g: OnlineAttempt, result: HandshakeResult, side: 0 | 1, l: PeerLink, from: { startDelayMs: number } | { start(s: OnlineStart): void; weekendFactor: number }): void {
    const seat = seatFor(g, result, side), resumed = 'start' in from;
    const ticket = seat?.ticket ?? null;
    if (ticket && c.policy.rated) d.rankedStarted?.(rankedModeOf(ticket.rules));
    void peerPublicId.check(ticket?.id ?? null, result.cosmetics[side === 0 ? 1 : 0].publicId);
    const weekendFactor = ticket ? ticket.weekendFactor ?? 1 : resumed ? from.weekendFactor : weekendBonusAt(events.now()).factor;
    (resumed ? from.start : match.start)({ ...from, weekendFactor, result, side, channel: l.channel, build: d.build(), now: d.now, present: () => signal.state === 'member', peerGone: () => signal.peerGone, watch: watchStream(side, result.rules), aligned: () => signal.align, ...(seat ? { verify: seat } : {}) });
    watchPlay(g);
    announceMatch();   // running: the server holds a lost seat from now on
    d.returns?.()?.began({ side, result, seat: () => signal.seat, peer: l.remoteFingerprint, challenge: g.run(r => r.challengeRules !== null) ?? false, weekendFactor, ticket });
    d.openMatch(resumed);
  }
  /** What the search for a match of a closed page works on; the search itself is late code (`online/come-back.ts`, #2964). */
  const comeBack = (run: ReturnSearch): Promise<boolean> => run({
    attempts, clearAttempt, searching: on => { returning = on; }, isSearching: () => returning, ports: relinkPorts, conn: match.conn, holdSeat: signal.holdSeat, now: d.now, timers, play, movesFor: rules => withinMs(movesFor(rules), MOVES_LOAD_MS),
  });
  /** This side's stream for spectators (#2895): only what they may see of the match, never the room code, the invite token or the ticket. */
  const watchRules = (): WatchRules => { const { custom, turbo, setsMode, level = 1, ballR, maxTouches } = matchReplayRules(S); return { mode: 'online', custom: pickCustomRules(custom, true) ?? custom, turbo, setsMode, level, ballR: ballR!, maxTouches: maxTouches! }; };
  let watchBudget: WatchBudget | null = null;   // one for the page: a rematch does not refill it
  let stream: WatchStream | undefined;
  const watchStream = (side: 0 | 1, rules: RuleInputs): WatchStream | undefined => { stream?.stop(); stream = undefined; signal.forgetViewers(); if (rules.moves !== undefined) return undefined; const late = matchLate(); return stream = late?.createWatchStream({
    side, now: d.now, budget: watchBudget ??= late.createWatchBudget(d.now), later: (run, ms) => { setTimeout(run, ms); }, force: d.forceWatch ?? null, asked: () => signal.watch, send: m => signal.current()?.send(m), account: () => (d.watchedAccount ? d.watchedAccount() : null), claim: key => d.claimSeat?.(key),
    head: () => {
      return { seed: o.seed, sim: SIM_VERSION, rules: watchRules(), daytime: o.daytime, seasons: [...o.seasons], looks: [lookOf(o.cosmetics[0]), lookOf(o.cosmetics[1])] };
    },
  }); };
  /** Decide once before sending start. The admitted guest follows this decision,
   * even when delivery crosses the boundary on its independently anchored clock. */
  function startHost(g: OnlineAttempt, result: HandshakeResult, host: HandshakeHost, link: PeerLink): boolean {
    const event = room(g);
    if (event && !eventAdmits(event, 'host-start', events.now())) {
      fail(g, new EventConnectError('event-expired')); return false;
    }
    const agreed = host.start();   // two against two: with the line-up as it is now
    // The guest begins when `start` arrives. The match is built now, so nothing the guest sends is lost; only the first tick waits.
    begin(g, result.rules.team ? agreed : result, 0, link, host.startDelayMs());
    return true;
  }
  /** The host's finished handshake and its link, when the match can begin now. */
  const startable = (g: OnlineAttempt): { result: HandshakeResult; link: PeerLink; host: HandshakeHost } | null =>
    g.run(r => (r.ready && r.link && r.hs?.role === 'host' ? { result: r.ready, link: r.link, host: r.hs.shake } : null)) ?? null;
  /** The options every first connect shares (host, guest, quick and Ranked); each adds its role. Opens the attempt's signalling socket. */
  function connectCommon(g: OnlineAttempt, iceServers: readonly IceServer[], certificate: RTCCertificate | undefined, timeoutMs: number): Omit<ConnectCommon, 'playlist'> {
    return {
      signaling: openSignal(), iceServers, iceServerSource: 'fallback', certificate, timeoutMs, keepSignaling: true,
      onNegotiating: () => {
        g.run(r => {
          if (r.report) r.report.negotiated = d.now();
          // A ranked opponent is there: no offer on the card may drop them while the link opens, and a rated search has no second try.
          if (c.quick && c.policy.rated) { stopSearchTicker(); match.conn.apply({ type: 'connecting' }); }
          // A guest is there: the room is taken, also while the card still shows the wait (#3248).
          else if (c.role === 'host') match.conn.apply({ type: 'arriving', on: true });
        });
      },
      onPeerGone: () => g.run(() => { match.conn.apply({ type: 'arriving', on: false }); }),
      onHostAway: on => g.run(() => { match.conn.apply({ type: 'hostAway', on }); }),
      turn, allowTurn, onTurnUnavailable: turnUnavailable, isCurrent: g.isCurrent, onPlaylist: (event, time) => learnPlaylist(g, event, time),
    };
  }
  /** The host makes a room and shows its code; the guest joins `code`. */
  function connect(seat: { role: 'host' } | { role: 'guest'; code: string }, timeoutMs: number, g: OnlineAttempt, reserved?: { code: string; seat: string }): Promise<PeerLink> {
    g.run(r => { r.report = { started: d.now(), role: seat.role, stage: 'transport', finished: false }; });
    return withCertificate(g, (iceServers, certificate) => {
      const common: ConnectCommon = { ...connectCommon(g, iceServers, certificate, timeoutMs), playlist: selected(g) ?? undefined };
      if (reserved) return d.net.connectPeer({ ...common, playlist: undefined, role: seat.role, code: reserved.code, reserved: { seat: reserved.seat } });
      return d.net.connectPeer(seat.role === 'guest' ? { ...common, role: 'guest', code: seat.code } : {
        ...common, role: 'host',
        onRoom: room => g.run(() => { match.conn.apply({ type: 'roomCode', code: room }); announceMatch(); }),
        card: { name: own().name, lang: getLang() === 'de' ? 'de' : 'en', ...(playtest ? { playtest: true as const } : {}) },
      });
    });
  }

  async function runHost(g: OnlineAttempt, rules: RuleInputs): Promise<void> {
    const l = await connect({ role: 'host' }, HOST_WAIT_MS, g);
    await hostLink(g, l, rules);
  }
  async function hostLink(g: OnlineAttempt, l: PeerLink, rules: RuleInputs): Promise<void> {
    try { g.run(r => r.event.verify()); } catch (error) { l.close(); throw error; }
    const event = room(g);
    if (event) rules = eventRuleInputs(event, 'online');
    if (teamRoom) rules = teamRoom;   // the host may have changed the line-up while it waited
    const linked = g.run(r => {
      if (r.report) { r.report.stage = 'handshake'; r.report.linked = d.now(); }
      if (quick.searching) quick.armWatchdog(g);
      r.link = l; watch(g, l);
      if (quick.searching) l.channel.onMessage(m => { if (g.run(s => l === s.link) && m.t === 'accept') { quick.acceptPeer(); tryStart(g); } });
      match.conn.apply({ type: 'connecting' });
      return g.isCurrent();   // superseded by a screen update: the release already closed `l`, store nothing on the old state
    });
    if (!linked) { l.close(); return; }
    // The server re-simulates with the ticket's seed, so the ticket comes before `hello` (#1329).
    const ticket = await seatTickets.ticketFor({ ranked: g.run(r => r.ranked) ?? seatTickets.rankedWait() }, { kind: 'host', policy: c.policy.ticket, rules, event });
    if (ticket === 'refused') { l.close(); fail(g, new RankedFailed()); return; }   // a ranked room never runs without its ticket
    const host = g.run(r => {
      if (r.link !== l) return undefined;   // the link closed while the ticket was asked for
      r.ticket = ticket;
      const host = hostShake(l, rules, ticket, r.event.room ?? undefined, r.challengeRules === null);
      r.hs = { role: 'host', shake: host };
      return host;
    });
    if (!host) { l.close(); return; }
    const result = await host.result;
    if (!g.isCurrent()) return;
    if (!g.run(r => r.challengeRules)) countLinkJoin(host);
    g.run(r => { r.ready = result; });
    match.preview({ ...result, playlist: room(g), ...(FRIENDS_CAN_WATCH ? { spectators: chosen() } : {}) });
    match.conn.apply({ type: 'found' });
    showPair(g, l);
    if (g.run(r => r.challengeRules) && !rules.team) { startHost(g, result, host, l); return; }   // two against two: the host starts (#3248)
    if (!quick.searching) return;
    if (c.background) quick.armAccept(g);   // the player is in a bot match: they decide on the bar
    else {
      quick.armWatchdog(g, QUICK_WAIT_PEER_MS);   // the other side may be in a bot match and take its whole window
      timers.set(() => acceptSelf(g), QUICK_START_MS);
    }
  }
  async function runGuest(g: OnlineAttempt, code: string): Promise<void> {
    const l = await connect({ role: 'guest', code }, GUEST_CONNECT_MS, g);
    await guestLink(g, l);
  }
  async function guestLink(g: OnlineAttempt, l: PeerLink): Promise<void> {
    try { g.run(r => r.event.verify()); } catch (error) { l.close(); throw error; }
    const event = room(g);
    const guest = g.run(r => {
      if (r.report) { r.report.stage = 'handshake'; r.report.linked = d.now(); }
      if (quick.searching) quick.armWatchdog(g);
      r.link = l; watch(g, l);
      r.inbox = bufferHello(l.channel);
      const guest = guestShake(g, r.inbox.channel, r.viaLink, { playlist: event ?? undefined, rules: event ? eventRuleInputs(event, 'online') : r.challengeRules ?? (quick.searching ? sought() : undefined), hostLineUp: !!r.challengeRules });
      r.hs = { role: 'guest', shake: guest };
      return guest;
    });
    if (!guest) { l.close(); return; }
    const preview = await guest.preview;
    if (!g.isCurrent()) return;
    match.preview({ rules: preview.rules, cosmetics: [preview.host, own()], playlist: room(g), ...(FRIENDS_CAN_WATCH ? { spectators: preview.spectators } : {}) });
    match.conn.apply({ type: 'found', ...(preview.rules.team ? { policy: TEAM_ROOM } : {}) });
    showPair(g, l);
    if (quick.searching && c.background) quick.armAccept(g);   // the player decides on the bar; the host starts after our `accept`
    else {
      if (quick.searching) quick.armWatchdog(g, QUICK_WAIT_PEER_MS);
      l.channel.send({ t: 'accept' });
    }
    const result = await guest.started;
    if (!g.isCurrent()) return;
    // A host that starts before our player said yes cannot replace their bot match: the pairing counts as failed.
    if (quick.searching && c.background && !quick.selfAccepted) { fail(g, new HandshakeError('invalid')); return; }
    begin(g, result, 1, l);
  }

  /** The host starts a quick match once both players want it. */
  function tryStart(g: OnlineAttempt): void {
    if (!g.isCurrent() || !quick.searching || c.role !== 'host' || c.phase !== 'found' || !quick.selfAccepted || !quick.peerAccepted) return;
    const s = startable(g);
    if (!s) return;
    startHost(g, s.result, s.host, s.link);
  }
  /** This side's player wants the match: the guest says so, the host starts as soon as the guest did too. */
  function acceptSelf(g: OnlineAttempt): void {
    if (!g.isCurrent() || !quick.searching || c.phase !== 'found' || quick.selfAccepted) return;
    quick.acceptSelf();
    quick.armWatchdog(g, QUICK_WAIT_PEER_MS);   // also ends the countdown
    if (c.role === 'guest') g.run(r => r.link?.channel.send({ t: 'accept' })); else tryStart(g);
    d.changed();
  }

  /** One pairing try on a new socket: the server seats us, then it is an ordinary host or guest link. */
  function startQuickAttempt(g: OnlineAttempt, pass?: string): void {
    const event = selected(g);
    if (event && !eventAdmits(event, 'searching', events.now())) { fail(g, new EventConnectError('event-expired')); return; }
    if (event) armEventExpiry(g, event);
    g.run(r => { r.report = { started: d.now(), role: 'quick', stage: 'transport', finished: false }; });
    quick.countTry();
    match.conn.apply({ type: 'searching' });
    startSearchTicker();
    withCertificate(g, (iceServers, certificate) => {
      const common = connectCommon(g, iceServers, certificate, GUEST_CONNECT_MS);
      const search = {
        build: d.build(), ...(playtest ? { playtest: true as const } : {}), pairedTimeoutMs: GUEST_CONNECT_MS,
        onSeat: (role: 'host' | 'guest', code: string) => g.run(() => {
          if (role === 'guest') stopSearchTicker();   // a host still waits for somebody: its clock and the later offers need the redraw
          match.conn.apply({ type: 'seated', role, code });
          announceMatch();
        }),
      };
      // A pass is a ranked search (the server's queue and ticket); a ranked socket names no playlist.
      return d.net.connectPeer(pass !== undefined
        ? { ...common, role: 'ranked', ranked: { ...search, pass, onTicket: t => { g.run(r => { r.ranked.deliver(t); }); }, onOtherMode: on => { g.run(() => match.conn.apply({ type: 'otherWaits', on })); } } }
        : { ...common, role: 'quick', playlist: event ?? undefined, quick: search });
    }).then(l => (c.role === 'host' ? hostLink(g, l, event ? eventRuleInputs(event, 'online') : sought()) : guestLink(g, l))).catch(e => fail(g, e));
  }

  function learnPlaylist(g: OnlineAttempt, event: WeeklyEventDescriptor | null, serverTime?: number): void {
    try {
      g.run(r => {
        r.event.learn(event, serverTime);
        match.learnPlaylist(event);
      });
    } catch (error) { fail(g, error); }
  }
  /** Capability succeeds before an event can open a matchmaking socket. */
  function armEventExpiry(g: OnlineAttempt, event: WeeklyEventDescriptor): void {
    g.run(r => r.event.arm(event, 'searching', () => {
      if (g.isCurrent() && !signal.paired && !isLive(o.phase)) fail(g, new EventConnectError('event-expired'));
    }));
  }
  function preparePlaylist(g: OnlineAttempt, playlist: EventPlaylist | undefined, launch: () => void): void {
    if (playlist === undefined) { launch(); return; }
    if (!isEventPlaylist(playlist)) { fail(g, new EventConnectError('event-unavailable')); return; }
    void events.current().then(event => {
      if (!g.isCurrent()) return;
      try { g.run(r => r.event.admit(event, playlist)); } catch (error) { fail(g, error); return; }
      armEventExpiry(g, event);
      launch();
    }, error => fail(g, error));
  }

  const api: OnlineService = {
    hostTeam: () => { api.host(teamRoomRules(S.level)); },
    currentEvent: async () => events.current(),
    eventNow: events.now,
    endPause() { match.endPause(); d.changed(); },
    dropLink() { attempts.current().run(r => r.link?.close()); },
    peerPublicId: () => peerPublicId.confirmed(),
    look: () => lookOf(own()),
    comeBack,
    viewers: () => signal.viewers,
    seatToken: () => signal.seat ?? null,
    linkPath: () => attempts.current().run(r => r.link?.path()) ?? null,
    silentMs: () => attempts.current().run(r => r.link?.silentMs()) ?? 0,
    retry() { lastStart?.(); },
    lineUp({ place, level }) {
      const now = o.rules.team?.online, hs = attempts.current().run(r => r.hs);
      if (!now || o.phase !== 'idle') return;   // a rematch keeps the line-up
      if (c.role === 'guest') { if (place !== undefined && hs?.role === 'guest') hs.shake.choose(place); return; }
      if (hs?.role === 'host') { hs.shake.setTeam({ place, level }); return; }
      if (!teamRoom) return;
      // Nobody is here yet: the hello carries the choice, and the place that waits for the guest is free to swap.
      const [mine, theirs] = now.seats, seat = place ?? mine;
      lineUpChanged(onlineTeam(teamRoom.team!.v, { seats: [seat, seat === theirs ? mine : theirs], level: level ?? now.level }));
    },
    host(rules, playlist) {
      lastStart = () => api.host(teamRoom ?? rules, playlist);   // a team room opens again with the last line-up
      reset();
      playtest = rules.moves !== undefined && !rules.team;
      const g = attempts.current();
      match.conn.apply({ type: 'hosting', ...(rules.team ? { policy: TEAM_ROOM } : {}) });
      preparePlaylist(g, playlist, () => {
        const event = selected(g);
        const r: RuleInputs = event ? eventRuleInputs(event, 'online') : { ...rules, mode: 'online', custom: { ...rules.custom } };
        if (r.team) teamRoom = r;
        if (FRIENDS_CAN_WATCH) g.run(a => { a.spectators = event ? undefined : playtest || teamRoom ? 'none' : d.spectators?.(); });
        match.preview({ rules: r, cosmetics: [own(), own()], playlist: event, ...(FRIENDS_CAN_WATCH ? { spectators: chosen() } : {}) });
        d.changed();
        runHost(g, r).catch(e => fail(g, e));
      });
    },
    resumeRoom({ code, seat, rules: stored }) {
      lastStart = () => api.host(stored);
      reset();
      playtest = false;
      const g = attempts.current(), rules: RuleInputs = { ...stored, mode: 'online', custom: { ...stored.custom } };
      if (rules.team) teamRoom = rules;
      match.conn.apply({ type: 'hosting', ...(rules.team ? { policy: TEAM_ROOM } : {}) });
      match.conn.apply({ type: 'roomCode', code });
      if (FRIENDS_CAN_WATCH) g.run(a => { a.spectators = teamRoom ? 'none' : d.spectators?.(); });
      match.preview({ rules, cosmetics: [own(), own()], playlist: null, ...(FRIENDS_CAN_WATCH ? { spectators: chosen() } : {}) });
      d.changed();
      void connect({ role: 'host' }, HOST_WAIT_MS, g, { code, seat }).then(l => hostLink(g, l, rules)).catch(e => fail(g, e));
      announceMatch();
    },
    challenge(reserved) {
      const accepted = reserved.rules ?? QUICK_RULES;
      const rules: RuleInputs = { ...accepted, mode: 'online', custom: { ...accepted.custom } }, policy = rules.team ? TEAM_ROOM : !reserved.bracket ? UNRATED : reserved.bracket === 'paid' ? BRACKET : BRACKET_UNPAID;
      // A reservation is single-use: neither automatic retries nor the status action may replay it.
      lastStart = null;
      reset();
      const g = attempts.current();
      // Two against two (#3248): the reserved room is a team room with the host's line-up, and a lost one opens again as such.
      if (rules.team && reserved.role === 'host') { teamRoom = rules; lastStart = () => api.host(teamRoom ?? rules); }
      // The host says who may watch; in a tournament both players do.
      g.run(r => { r.challengeRules = rules; if (FRIENDS_CAN_WATCH && (reserved.role === 'host' || reserved.bracket)) r.spectators = rules.team ? 'none' : d.spectators?.(); });
      if (reserved.role === 'host') {
        match.conn.apply({ type: 'hosting', privateRoom: true, policy });
        match.conn.apply({ type: 'roomCode', code: reserved.code });
      } else match.conn.apply({ type: 'joining', code: reserved.code, privateRoom: true, policy });
      match.preview({ rules, cosmetics: [own(), own()], playlist: null, ...(FRIENDS_CAN_WATCH ? { spectators: chosen() } : {}) });
      const seat = reserved.role === 'host' ? { role: 'host' as const } : { role: 'guest' as const, code: reserved.code };
      void connect(seat, GUEST_CONNECT_MS, g, reserved)
        .then(l => reserved.role === 'host' ? hostLink(g, l, rules) : guestLink(g, l))
        .catch(e => fail(g, e));
    },
    quick(playlist, moves = false) {
      lastStart = () => api.quick(playlist, moves);
      reset();
      playtest = moves;
      const g = attempts.current();
      match.conn.apply({ type: 'quick', since: d.now() }); quick.startSearch(c.policy.alternatives);   // the alternatives timer survives a failed try (the attempt is superseded); reset() clears it
      preparePlaylist(g, playlist, () => {
        const event = selected(g);
        match.preview({ rules: event ? eventRuleInputs(event, 'online') : sought(), cosmetics: [own(), own()], playlist: event });
        startQuickAttempt(g);
      });
    },
    ranked(mode) {
      lastStart = () => api.ranked(mode);
      reset();
      if (!tickets?.usable()) { match.conn.apply({ type: 'failed', error: 'signin' }); return; }
      const g = attempts.current();
      match.conn.apply({ type: 'quick', policy: RANKED, since: d.now(), rankedMode: mode ?? null }); quick.startSearch(c.policy.alternatives);   // no bot or share offer; a failed try ends the search (`fail`)
      match.conn.apply({ type: 'searching' });
      startSearchTicker();
      void seatTickets.pass(g.run(r => r.ranked) ?? seatTickets.rankedWait(), mode).then(pass => {
        if (!g.isCurrent()) return;
        if (pass === null) { fail(g, new RankedFailed()); return; }
        // Only a server with both modes names one (#2926). A pass is redeemed in the mode the player chose, never in another.
        if (pass.mode && mode === undefined) {
          // The player has left the search card (Settings, for example): the card offers the search again, and nothing opens over the other screen.
          if (!d.chooseRanked?.(reset)) fail(g, new RankedFailed());
          return;
        }
        if (mode !== undefined && (pass.mode ?? 'classic') !== mode) { fail(g, mode === 'turbo' ? new RankedTurboRefused() : new RankedFailed()); return; }
        match.conn.apply({ type: 'rankedMode', mode: pass.mode ?? null });
        match.preview({ rules: searchRules(c.rankedMode), cosmetics: [own(), own()], playlist: null });
        startQuickAttempt(g, pass.pass);
      });
    },
    playBotWhileWaiting() {
      if (c.phase === 'failed' && (c.error === 'no-direct' || c.error === 'nobody')) {
        // Failure already released the transport. Keep its card if the local start's wait is cancelled.
        d.startBot(); return;
      }
      if (!c.quick || !c.policy.alternatives || !quick.searching || c.phase !== 'waiting' || c.background) return;
      match.conn.apply({ type: 'background', on: true });
      d.startBot(selected(attempts.current()) ?? undefined);
    },
    join(code, fromLink = false) {
      lastStart = () => api.join(code, fromLink);
      reset();
      const g = attempts.current();
      g.run(r => { r.viaLink = fromLink; });
      match.conn.apply({ type: 'joining', code });
      runGuest(g, code).catch(e => fail(g, e));
    },
    start() {
      const g = attempts.current();
      if (quick.searching) { acceptSelf(g); return; }   // quick match: both sides say yes
      if (c.role !== 'host' || c.phase !== 'found') return;
      const s = startable(g);
      if (!s) return;
      startHost(g, s.result, s.host, s.link);
    },
    rematch(playlist) {
      if (!c.policy.rematch) return;   // one pairing, one ticket: Ranked offers no rematch
      const g = attempts.current();
      const l = g.run(r => (r.linkState === 'up' ? r.link : null));
      if (!l || o.phase !== 'ended' || c.rematch.mine || c.error) return;
      match.conn.apply({ type: 'rematchAsked', asked: true });
      const token = g.run(r => ++r.rematchToken);
      match.disposeRunner();   // whichever way the match ended, the channel is the handshake's now
      profiles.get(l)?.reset();
      if (!o.playlist) {
        if (playlist) { match.conn.apply({ type: 'rematchFailed', error: 'event-unavailable' }); return; }
        askRematch(g, l); return;
      }
      const desired = playlist ?? o.playlist;
      const expected = isEventPlaylist(desired) ? eventForWeek(desired.weekId) : null;
      if (!expected || !eventAdmits(expected, 'rematch', events.now())) { match.conn.apply({ type: 'rematchFailed', error: 'event-expired' }); return; }
      g.run(r => r.event.arm(expected, 'rematch', () => {
        if (!g.isCurrent() || g.run(r => r.rematchToken) !== token || o.phase !== 'ended') return;
        g.run(r => { r.rematchToken++; r.hs?.shake.close(); r.hs = null; });
        match.conn.apply({ type: 'rematchAsked', asked: false });
      }));
      void events.current().then(async current => {
        if (!g.isCurrent() || g.run(r => r.rematchToken) !== token) return;
        if (!sameEventPlaylist(expected, current)) throw new EventConnectError('event-expired');
        const sig = signal.current();
        if (!sig) throw new EventConnectError('event-unavailable');
        if (!sameEventPlaylist(signal.playlist ?? room(g), expected)) {
          announceMatch();
          const renewed = await events.renewal(sig, expected, c.role === 'host');
          if (!g.isCurrent() || g.run(r => r.rematchToken) !== token) return;
          g.run(r => r.event.setRoom(renewed));
        }
        askRematch(g, l, expected);
      }).catch(error => g.run(r => { if (r.rematchToken === token) { match.conn.apply({ type: 'rematchFailed', error: failureOf(error) }); } }));
    },
    recordReplay() {
      if (!d.replay || isPlaytest(S) || !o.runner || recordedRunner === o.runner || o.phase !== 'ended' || o.endReason !== 'over') return;
      recordedRunner = o.runner;
      try {
        const log = onlineMatchLog(app);
        const doc = log && replayFromOnlineLog(withPeerPublicId(log, peerPublicId.confirmed()), d.replay.meta());
        if (doc) d.replay.save(doc);
      } catch (error) { console.warn('Replay recording failed', error); }
    },
    exportLog() {
      const log = onlineMatchLog(app);
      if (log) d.download(`wobble-beach-log-${log.seed}-${log.side === 0 ? 'host' : 'guest'}.json`, JSON.stringify(log));
    },
    giveUp() {
      // The link, the attempt and the ticket watch stay: the end screen and the rematch handshake run on them. Settlement
      // of the leaver's partial reward goes through the departure event of the tick, as for the staying side.
      if (!match.giveUp()) return false;
      d.changed();
      return true;
    },
    leave() {
      d.leaving?.();
      // Giving up in a match: the other side hears `leave` (`leaveOnline`); the link stays open a moment so it gets out.
      // Taken off the attempt first, so the reset below does not close it at once.
      const l = isLive(o.phase) ? attempts.current().run(r => { const l = r.link; r.link = null; return l; }) : null;
      if (l) timers.set(() => l.close(), LEAVE_GRACE_MS);
      reset();
      match.leave();
      d.changed();
    },
  };
  return api;
  /** The rematch handshake on a link that is up. Call only while `g` is current. */
  function askRematch(g: OnlineAttempt, l: PeerLink, event?: WeeklyEventDescriptor): void {
    const token = g.run(r => r.rematchToken);
    const current = () => g.isCurrent() && g.run(r => r.rematchToken) === token;
    // A new match takes the numbers of the moves that are active now (#3065); the guest gets them with the rules.
    const rules = event ? eventRuleInputs(event, 'online') : typeof o.rules.moves === 'object' && !o.rules.team ? { ...o.rules, moves: playtestRules(S).moves } : o.rules;
    if (c.role === 'host') {
      // Every rematch is a new match on a new ticket (#1329).
      const hostRematch = (ticket: MatchTicket | null) => g.run(r => {
        if (!current()) return;
        r.ticket = ticket;
        const host = hostShake(l, rules, ticket, event, r.challengeRules === null);
        r.hs = { role: 'host', shake: host };
        // The guest answers the hello only once it asked for the rematch too, so a result means both asked.
        void host.result.then(result => {
          if (!current()) return;
          if (!g.run(r => r.challengeRules)) countLinkJoin(host);
          if (startHost(g, result, host, l)) d.rematchStarted?.();
        }, e => { if (current()) { match.conn.apply({ type: 'rematchFailed', error: failureOf(e) }); } });
      });
      if (c.policy.ticket !== 'none' && seatTickets.wanted()) void seatTickets.issue(rules, event).then(hostRematch); else hostRematch(null);
    }
    g.run(r => {
      if (c.role !== 'host') {
        const guest = guestShake(g, r.inbox?.channel ?? l.channel, r.viaLink, { rules, playlist: event });
        r.hs = { role: 'guest', shake: guest };
        void guest.preview.catch(e => { if (current()) { match.conn.apply({ type: 'rematchFailed', error: failureOf(e) }); } });
        void guest.started.then(result => { if (current()) { begin(g, result, 1, l); d.rematchStarted?.(); } }, () => {});
      }
    });
  }
}
