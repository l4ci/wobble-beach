import { weekendBonusAt } from '@wobble/shared';
import { pickDaytime } from '../data/daytime';
import type { SeasonId } from '../data/seasons';
import type { Channel } from '../net/channel';
import type { ProfiledChannel } from '../net/channel-profile';
import { CONNECT_TIMEOUT_MS, SIGNAL_PATH, type IceServer } from '../config/net';
import { getLang, t } from '../i18n';
import { QUICK_RULES, type RuleInputs } from '../config/rules';
import type { OnlineFailure, OnlineRating } from '../config/online-view';
import { RANKED } from '../config/match-policy';
import type { OnlineActions } from '../ui/contracts/online';
import type { SessionDeps } from '../game/session';
import { onlineMatchLog, replayFromOnlineLog } from '../game/online-log';
import { isLive, onlineMatch } from '../game/online-match';
import type { AppState } from '../game/state';
import { guestHandshake, hostHandshake, HandshakeError, type HandshakeGuest, type HandshakeHost, type HandshakeResult } from '../net/handshake';
import { summarizeConnectSuccess } from '../net/connect-diagnostics';
import { eventAdmissionEndsAt, eventAdmits } from '../net/event-admission';
import { eventForWeek, isEventPlaylist, sameEventPlaylist, SIGNAL_IDLE_MS, type EventPlaylist, type WeeklyEventDescriptor } from '@wobble/shared/protocol';
import { eventRuleInputs } from '../config/weekly-event';
import { bufferHello, type HelloInbox } from '../net/hello-inbox';
import { connectSignaling } from '../net/signaling';
import { canonicalEventDescriptor, EventConnectError, ConnectError, connectPeer, pageCertificate, type ConnectCommon, type ConnectOptions, type PeerLink } from '../net/webrtc';
import type { Rng } from '../sim/rng';
import { sendConnectFailureReport, type ConnectAttempt } from './online/connect-report';
import { createAttempts, type Attempt } from './online/attempt';
import { createQuickMatch, QuickNobody, QuickUnanswered, RankedFailed, QUICK_START_MS, QUICK_WAIT_PEER_MS } from './online/quick-match';
import { createSignalLifecycle } from './online/signal-lifecycle';
import { createCosmetics, type CosmeticsPorts, type InviteDeps } from './online/cosmetics';
import { createReconnect } from './online/reconnect';
import { createEventSession } from './online/event-session';
import { createMatchSeat, TICKETS_OFF_MS, type SeatLog, type SeatTimers, type TicketClient } from './online/match-ticket';
import { declaredOf } from './online/declared';
import type { QueuedResult } from '../storage/account-economy';
import type { MatchDeclared, MatchTicket } from '@wobble/shared/protocol';
import { createTicketIssuer, ONLINE_BACKOFF, ticketRulesAre } from './ticket-issuer';
import { CANONICAL_VERSION } from '../profile/canonical-match';
import type { HandshakePreview } from '../net/handshake';

/** A host may wait this long for a friend to type the code; a guest gives up sooner, it knows the room exists. The server drops a lone host's room after the same time (it cannot be refreshed), so both read `SIGNAL_IDLE_MS`. */
export const HOST_WAIT_MS = SIGNAL_IDLE_MS;
export const GUEST_CONNECT_MS = CONNECT_TIMEOUT_MS;
/** How long a host waits for its ticket before `hello`, and a guest for its join before `welcome`: past it the match runs unverified. */
export const TICKET_DEADLINE_MS = 3_000;
export { TICKETS_OFF_MS };

/** What the player sees for a way the connection or handshake ended. */
export function failureOf(e: unknown): OnlineFailure {
  if (e instanceof EventConnectError) return e.reason;
  if (e instanceof ConnectError) {
    switch (e.reason) {
      case 'not-found': return 'not-found';
      case 'full': return 'full';
      case 'queue-full': return 'queue-full';
      case 'room-expired': return 'room-expired';
      case 'ranked-pass': case 'ranked-failed': return 'ranked';
      case 'signaling-closed': return 'unreachable';
      default: return 'no-direct';   // timeout, ICE, or the peer that left
    }
  }
  if (e instanceof QuickNobody) return 'nobody';
  if (e instanceof RankedFailed) return 'ranked';
  if (e instanceof HandshakeError) return e.reason === 'version' ? 'version' : e.reason === 'closed' ? 'closed' : 'other';
  return 'other';
}

/** `ws://host/api/signal` next to the page; Caddy (production) and the Vite proxy (dev) forward `/api`. */
export function signalUrlFor(loc: Pick<Location, 'protocol' | 'host'>): string {
  return `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}${SIGNAL_PATH}`;
}

export interface OnlineDeps {
  app: AppState;
  signalUrl: string;
  /** Static base list; the transport adds member credentials from signaling. */
  iceServers: readonly IceServer[];
  /** False keeps debug fixtures STUN-only even when signaling offers TURN. Default: true. */
  allowTurn?: boolean;
  /** The build id both sides compare; a function so the debug hook can override it. */
  build(): string;
  /** Monotonic milliseconds (`performance.now`). */
  now(): number;
  /** Epoch milliseconds; event time uses a server anchor after the capability probe. */
  wallNow?(): number;
  /** The one non-simulation random source: seeds, a random ball. */
  rng: Rng;
  /** The seasons this device shows now; as host they go to the guest in `hello`. Default: none. */
  seasons?(): readonly SeasonId[];
  /** Same optional device recorder destination as local matches. */
  replay?: SessionDeps['replay'];
  /** The match begins: close the menu, hide the screens. */
  openMatch(): void;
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
  /** Invite achievement: the host's token, the guest's own id for hashing, and the host's record of a link-joined guest. */
  invite?: InviteDeps;
  /** The server's gold and XP of a live profile (#1983): the level the handshake sends. Absent: the profile's own stats. */
  serverEconomy?: CosmeticsPorts['serverEconomy'];
  /** `certificate`: the page's one DTLS certificate (`pageCertificate`); without it every link shows a new fingerprint and no reconnect is accepted. */
  net?: { connectSignaling: typeof connectSignaling; connectPeer: typeof connectPeer; certificate?: () => Promise<RTCCertificate | null> };
  /** The match ticket routes (#1329); absent without an account API. A seat that is signed out never calls them. */
  tickets?: TicketClient;
  /** The signed-in account, read when a seat is created; null when signed out. */
  account?(): string | null;
  /** A finished match whose log the server never took (#1346): the result queue holds it and sends it later. */
  unsent?(e: Omit<QueuedResult, 'state'>): void;
  /** This device's seat of a match closed (any way): the economy of that profile may have changed on the server. */
  seatClosed?(profileId: string): void;
  /** The rating step of this match's seat, once it landed (#1449): the ranked search's rating takes a rated step without a read. */
  rated?(step: OnlineRating): void;
  /** Where ticket verdicts are logged. Default: the console. */
  log?: SeatLog;
}

/** A `leave` sent just before the link closes needs this long to get out; closing at once may drop it. */
const LEAVE_GRACE_MS = 300;

/** What one connect attempt owns; a fresh record is where every reset starts. Reached only through `Attempt.run`. */
interface OnlineAttemptState {
  playlistChecked: boolean;
  rematchToken: number;
  /** The running handshake, tagged by role so the host side is reached without a cast. */
  hs: { role: 'host'; shake: HandshakeHost } | { role: 'guest'; shake: HandshakeGuest } | null;
  link: PeerLink | null;
  /** The link is open; false from its close until a reconnect found a new one. */
  linkAlive: boolean;
  /** The guest's tap on the link: a rematch hello that comes before the guest asked for one is kept for its handshake. */
  inbox: HelloInbox | null;
  /** The host's finished handshake, waiting for the start. */
  ready: HandshakeResult | null;
  /** A reconnect loop runs. */
  relinking: boolean;
  /** The DTLS fingerprint of the peer the match began with: a reconnect is accepted only from it, never from whoever took the freed seat. */
  pinned: string | null;
  /** This guest attempt came from a room link; set by `join`. */
  viaLink: boolean;
  /** The failure report of the connect in progress; null once the match began. */
  report: ConnectAttempt | null;
  /** The server ticket of the next match: the host's issued one, the guest's joined one (#1329). Taken by `begin`. */
  ticket: MatchTicket | null;
  /** Ranked (#1330): the ticket the server sent on the socket for this pairing, and who waits for it. */
  rankedTicket: MatchTicket | null;
  rankedWaiter: ((t: MatchTicket) => void) | null;
}
type OnlineAttempt = Attempt<OnlineAttemptState>;

/** `retryReach` is the app's (`app/online-reach.ts`): it reads the browser, which the service never does. */
export interface OnlineService extends Omit<OnlineActions, 'retryReach'> {
  currentEvent(): Promise<WeeklyEventDescriptor>;
  eventNow(): number;
  /** Called at the confirmed game-over boundary, once per runner. */
  recordReplay(): void;
  /** Test hook (`__wbDebug.online.exportLog`): after a match, saves its input log as a file; does nothing while there is none. */
  exportLog(): void;
  /** Test hook (`__wbDebug.online.dropLink`): closes the link as if the network dropped; the reconnect takes over. */
  dropLink(): void;
}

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
  const events = createEventSession({ connect: () => d.net.connectSignaling(d.signalUrl), now: d.now, wallNow: () => d.wallNow?.() ?? Date.now() });
  let selectedEvent: WeeklyEventDescriptor | null = null;
  let roomEvent: WeeklyEventDescriptor | null = null;
  let eventExpiryTimer: ReturnType<typeof setTimeout> | undefined;
  let recordedRunner: typeof o.runner = null;
  const signalLife = createSignalLifecycle({
    connect: () => d.net.connectSignaling(d.signalUrl),
    isHost: () => c.role === 'host',
    running: () => isLive(o.phase),
  });
  const signal = signalLife.session, closeSignal = signalLife.close, announceMatch = signalLife.announce;
  const openSignal = () => {
    const sig = signalLife.open();
    const g = attempts.current();
    sig.onMessage(msg => {
      if (msg.t !== 'playlist' || !g.isCurrent()) return;
      const event = canonicalEventDescriptor(msg.playlist);
      if (!event || !Number.isFinite(msg.serverTime)) return;
      events.adopt(msg.serverTime); roomEvent = event;
      d.changed();
    });
    return sig;
  };
  const { own, inviteOffer, linkJoinOf, countLinkJoin, newSeed } = createCosmetics({ session: S, rng: d.rng, invite: d.invite, serverEconomy: d.serverEconomy });
  const tickets = d.tickets ?? null;
  const seatLog: SeatLog = d.log ?? { info: line => console.info(line), warn: line => console.warn(line) };
  const seatTimers: SeatTimers = { set: (fn, ms) => setTimeout(fn, ms), clear: h => clearTimeout(h as ReturnType<typeof setTimeout>) };
  // Online backs off only on 404 (`ONLINE_BACKOFF`): a refusal or no answer leaves this match unverified, the next one asks again.
  const issuer = tickets ? createTicketIssuer({ client: tickets, now: d.now, timers: seatTimers, deadlineMs: TICKET_DEADLINE_MS, backsOff: ONLINE_BACKOFF }) : null;
  /** What this seat claims at match start, stored unverified by the server (slice 4 checks it). */
  const declared = (): MatchDeclared => declaredOf(own(), d.wallNow?.() ?? Date.now());
  /** Ranked: settles within `TICKET_DEADLINE_MS`; null when the waiter or the pass did not answer in time. */
  const bounded = <T>(p: Promise<T>): Promise<T | null> => new Promise(resolve => {
    const timer = setTimeout(() => resolve(null), TICKET_DEADLINE_MS);
    void p.then(v => { clearTimeout(timer); resolve(v); }, () => { clearTimeout(timer); resolve(null); });
  });
  /** False keeps the handshake synchronous, exactly as without tickets: signed out, no account API, or routes off (404). */
  const ticketWanted = (): boolean => !!issuer?.wanted();
  /** The host's ticket for a match under `rules`, or null: signed out, routes off (404), refused or too slow. Never fails the handshake. */
  async function issueTicket(rules: RuleInputs, event?: WeeklyEventDescriptor | null): Promise<MatchTicket | null> {
    if (!issuer?.wanted()) return null;
    const got = await issuer.issue({ mode: 'online', rules, declared: declared(),
      ...(event ? { event: { kind: event.kind, catalogVersion: event.catalogVersion, weekId: event.weekId, eventId: event.eventId } } : {}) });
    if (got.kind === 'issued') return got.ticket;
    if (got.kind === 'differs') { seatLog.warn(`match ticket ${got.ticket.id}: differs from the match, not verified`); return null; }
    if (got.failure.status !== 404) seatLog.warn(`match ticket: not issued (${got.failure.why}), the match is not verified`);
    return null;
  }
  /** The guest joins the host's ticket before `welcome`, so the join precedes `start` (the server bounds checkpoints from the join). */
  async function admitTicket(g: OnlineAttempt, preview: HandshakePreview): Promise<void> {
    g.run(r => { r.ticket = null; });
    const id = preview.ticket;
    if (id === undefined || !issuer || !tickets?.usable()) return;
    const got = await issuer.join({ version: CANONICAL_VERSION, declared: declared() }, { id, seed: preview.seed, rules: preview.rules });
    if (got.kind === 'failed') { seatLog.warn(`match ticket ${id}: not joined (${got.failure.why}), the match is not verified`); return; }
    if (got.kind === 'differs') { seatLog.warn(`match ticket ${id}: differs from the host's hello, the match is not verified`); return; }
    const t = got.ticket;
    g.run(r => { r.ticket = t; });
  }
  /** The seat of this match's ticket, when both sides agreed on it. */
  function seatFor(g: OnlineAttempt, result: HandshakeResult, side: 0 | 1): ReturnType<typeof createMatchSeat> | null {
    const ticket = g.run(r => { const t = r.ticket; r.ticket = null; return t; }) ?? null;
    if (!ticket || !tickets) return null;
    if (ticket.side !== side || ticket.seed !== result.seed) { seatLog.warn(`match ticket ${ticket.id}: not this match, not verified`); return null; }
    // The seat belongs to the account and profile that play it now, at match start: a sign-out, an account switch or a profile
    // switch before the log goes out does not move its result.
    const profileId = S.profile?.id ?? null, accountId = d.account?.() ?? null;
    const seat: ReturnType<typeof createMatchSeat> = createMatchSeat({
      client: tickets, ticket, timers: seatTimers, log: seatLog,
      // The end screen shows it and the next ranked search starts from it (#1449); a seat of an earlier match lands nowhere.
      onRating: r => { if (match.rate(seat, r)) d.rated?.(r); d.changed(); if (profileId !== null) d.seatClosed?.(profileId); },
      onUnsent: submission => {
        if (profileId === null || accountId === null) return;
        const award = S.lastAwards[side];
        d.unsent?.({ accountId, ticketId: ticket.id, profileId, submission, expiresAt: ticket.expiresAt, estimate: { gold: award?.gold ?? 0, xp: award?.xp ?? 0 } });
      },
    });
    return seat;
  }
  /** Ranked: the server's ticket for this pairing, within `TICKET_DEADLINE_MS` of asking; null when it did not come. */
  function awaitRankedTicket(g: OnlineAttempt): Promise<MatchTicket | null> {
    const have = g.run(r => r.rankedTicket);
    if (have) return Promise.resolve(have);
    return bounded(new Promise<MatchTicket>(resolve => { g.run(r => { r.rankedWaiter = resolve; }); }));
  }
  function rankedTicketIs(t: MatchTicket, side: 0 | 1, rules: RuleInputs): boolean {
    return t.side === side && t.mode === 'online' && t.initialFrame === 0 && ticketRulesAre(t.rules, 'online', rules);
  }
  /** Ranked guest: the ticket is the server's; hello must name exactly it. A mismatch ends the pairing, never an unverified match. */
  async function admitRanked(g: OnlineAttempt, preview: HandshakePreview): Promise<void> {
    g.run(r => { r.ticket = null; });
    const t = await awaitRankedTicket(g);
    if (!g.isCurrent()) return;
    if (!t || !rankedTicketIs(t, 1, preview.rules) || t.id !== preview.ticket || t.seed !== preview.seed || !ticketRulesAre(t.rules, 'online', QUICK_RULES)) {
      seatLog.warn(`ranked ticket ${t?.id ?? '(none)'}: ${t ? 'differs from the host\'s hello' : 'did not come'}, the pairing is dropped`);
      fail(g, new RankedFailed()); return;
    }
    g.run(r => { r.ticket = t; });
  }
  /**
   * Every reset supersedes the attempt: a late promise of an earlier one sees it is not current and does nothing, and
   * cannot reach the state below. Superseding releases the old attempt's handshake, socket, link and inbox.
   */
  const attempts = createAttempts<OnlineAttemptState>({
    fresh: () => ({ playlistChecked: false, rematchToken: 0, hs: null, link: null, linkAlive: false, inbox: null, ready: null, relinking: false, pinned: null, viaLink: false, report: null, ticket: null, rankedTicket: null, rankedWaiter: null }),
    release(r) {
      r.hs?.shake.close(); r.hs = null;
      closeSignal();
      r.link?.close(); r.link = null; r.linkAlive = false; match.setLink(false);
      r.inbox?.dispose(); r.inbox = null;
    },
  });
  const quick = createQuickMatch<OnlineAttempt>({
    fail: (a, e) => fail(a, e),
    changed: () => d.changed(),
    view: {
      acceptLeft: () => c.acceptLeft,
      setAcceptLeft: n => match.conn.acceptLeft(n),
      setAlternatives: on => match.conn.alternatives(on),
      setBackground: on => match.conn.background(on),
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

  /** Ranked search: the status screen shows the elapsed time, so it is asked to redraw once a second until a pair is seated. */
  let rankedTicker: ReturnType<typeof setInterval> | undefined;
  const stopRankedTicker = (): void => { if (rankedTicker !== undefined) { clearInterval(rankedTicker); rankedTicker = undefined; } };

  /** The last search, room or join the player started: what Retry on the search screen runs again. */
  let lastStart: (() => void) | null = null;

  function reset(): void {
    // A new attempt is the new "last online attempt": an earlier unreachable server no longer counts. Offline stays the browser's.
    if (o.reach === 'unreachable') match.setReach('ok');
    stopRankedTicker();
    clearTimeout(eventExpiryTimer); eventExpiryTimer = undefined;
    events.cancel(); selectedEvent = null; roomEvent = null;
    quick.clearWatchdog();
    attempts.supersede();   // the new attempt starts with no link, handshake, pin or link flag
    signal.forgetSeat();
    quick.clearAccepts();
    match.conn.reset();
    quick.clearAlternatives();
    quick.stopSearch();
  }
  function fail(g: OnlineAttempt, e: unknown): void {
    if (!g.isCurrent()) return;
    clearTimeout(eventExpiryTimer); eventExpiryTimer = undefined;
    if (quick.searching && selectedEvent && !eventAdmits(selectedEvent, 'searching', events.now())) e = new EventConnectError('event-expired');
    reportFailure(g, e);
    stopRankedTicker();
    // The signalling server closed on us. A socket that never opened never reached the server: unreachable, in a search too.
    // Only a search socket that opened and closed with nobody seated is the queue that ran out (`QuickNobody`).
    const closed = failureOf(e) === 'unreachable', neverOpened = closed && !signal.opened;
    const unreachable = closed && (!quick.searching || signal.paired || neverOpened);
    if (unreachable) match.setReach('unreachable');
    if (c.policy.failure === 'ranked' && !unreachable) e = new RankedFailed();   // whatever else went wrong, the player taps Ranked again
    if (quick.searching) {
      const lonely = e instanceof ConnectError && e.reason === 'signaling-closed' && !signal.paired && !neverOpened;
      const retry = !(e instanceof EventConnectError) && (!selectedEvent || eventAdmits(selectedEvent, 'searching', events.now()))
        && !lonely && !neverOpened && c.policy.retry && !(e instanceof ConnectError && e.reason === 'queue-full') && quick.canRetry();
      if (retry) { const next = attempts.supersede(); quick.clearWatchdog(); quick.clearAccepts(); startQuickAttempt(next); return; }
      if (lonely) e = new QuickNobody();
      quick.stopSearch(); quick.clearWatchdog();
      attempts.supersede();   // the handshake closed by this release rejects: that late "closed" must not replace this error
      if (c.background) { endBackground(e); return; }
    }
    match.conn.failed(failureOf(e));
    g.release();   // nothing left to release when the search above superseded it
    d.changed();
  }

  /** The background search is over (its attempt is already superseded): a notice instead of an error screen, the bot match is not touched. */
  function endBackground(e: unknown): void {
    const text = e instanceof QuickUnanswered ? t('online.bg.unanswered') : t(`online.err.${failureOf(e)}`);
    match.conn.reset();
    quick.clearAlternatives();
    d.notify(text);
    d.changed();
  }

  /** `l` is the attempt's link now; call only while `g` is current. */
  function watch(g: OnlineAttempt, l: PeerLink): void {
    g.run(r => { r.linkAlive = true; });
    match.setLink(true); signal.forgetReady();
    l.onClose(() => g.run(r => {
      if (l !== r.link) return;
      r.linkAlive = false; match.setLink(false);
      if (isLive(o.phase) || match.holdsResult()) { match.linkLost(); void reconnector.reconnect(g); d.changed(); }
      else if (o.phase === 'ended') d.changed();   // retain the match's result; the screen offers a new room
      else if (c.phase === 'connecting' || c.phase === 'found') fail(g, new HandshakeError('closed'));
    }));
  }

  /** Prepare the page certificate before opening signaling or starting the transport timer. */
  function withCertificate(g: OnlineAttempt, start: (servers: readonly IceServer[], certificate: RTCCertificate | undefined) => Promise<PeerLink>): Promise<PeerLink> {
    const go = (certificate?: RTCCertificate): Promise<PeerLink> => g.isCurrent()
      ? start(d.iceServers, certificate) : Promise.reject(new ConnectError('signaling-closed'));
    const cert = d.net.certificate?.();
    return cert ? cert.then(c => go(c ?? undefined)) : go();
  }
  /** A new link stands: the match goes on over it (both sides `sync`), the rematch handshake listens on it. Call only while `g` is current. */
  function adopt(g: OnlineAttempt, l: PeerLink): boolean {
    const held = g.run(r => {
      r.link = l; watch(g, l);
      if (c.role === 'guest') { r.inbox?.dispose(); r.inbox = bufferHello(l.channel); }
      return true;
    });
    if (!held) { l.close(); return false; }   // superseded: nobody else would close it
    showPair(g, l);
    return true;
  }
  function turnUnavailable(): void {
    match.conn.turnUnavailable();
    d.notify(t('online.turn.unavailable'));
    d.changed();
  }
  const reconnector = createReconnect<OnlineAttemptState>({
    playlist: () => o.playlist ?? undefined,
    onPlaylist: (event, serverTime) => { if (event && serverTime !== undefined) events.adopt(serverTime); roomEvent = event; },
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
  });
  /** Asked once the handshake's round trips ran: right after the channel opens ICE may still report a provisional pair. */
  function showPair(g: OnlineAttempt, l: PeerLink): void {
    void l.pairType().then(t => g.run(() => { match.conn.pairType(t); console.info(summarizeConnectSuccess(c.quick ? 'quick' : c.role ?? 'peer', t)); d.changed(); }), () => {});
  }
  /** Call only while `g` is current. */
  function begin(g: OnlineAttempt, result: HandshakeResult, side: 0 | 1, l: PeerLink): void {
    clearTimeout(eventExpiryTimer); eventExpiryTimer = undefined;
    g.run(r => {
      r.report = null;
      // The handshake is over; its listener would swallow the hello of the next one.
      r.hs?.shake.close(); r.hs = null;
      r.inbox?.clear();
    });
    match.conn.rematchAsked(false);
    stopRankedTicker();
    quick.stopSearch(); quick.clearAccepts(); quick.clearWatchdog(); quick.clearAlternatives();
    g.run(r => { r.pinned = l.remoteFingerprint; });
    const seat = seatFor(g, result, side);
    const ticket = seat?.ticket;
    const weekendFactor = ticket ? ticket.weekendFactor ?? 1 : weekendBonusAt(events.now()).factor;
    match.start({ weekendFactor, result, side, channel: l.channel, build: d.build(), now: d.now, present: () => signal.state === 'member', peerGone: () => signal.peerGone, ...(seat ? { verify: seat } : {}) });
    announceMatch();   // running: the server holds a lost seat from now on
    d.openMatch();
  }
  /** Decide once before sending start. The admitted guest follows this decision,
   * even when delivery crosses the boundary on its independently anchored clock. */
  function startHost(g: OnlineAttempt, result: HandshakeResult, host: HandshakeHost, link: PeerLink): boolean {
    if (roomEvent && !eventAdmits(roomEvent, 'host-start', events.now())) {
      fail(g, new EventConnectError('event-expired')); return false;
    }
    host.start();
    begin(g, result, 0, link);
    return true;
  }
  /** The host's finished handshake and its link, when the match can begin now. */
  const startable = (g: OnlineAttempt): { result: HandshakeResult; link: PeerLink; host: HandshakeHost } | null =>
    g.run(r => (r.ready && r.link && r.hs?.role === 'host' ? { result: r.ready, link: r.link, host: r.hs.shake } : null)) ?? null;
  /** The host makes a room and shows its code; the guest joins `code`. */
  function connect(seat: { role: 'host' } | { role: 'guest'; code: string }, timeoutMs: number, g: OnlineAttempt): Promise<PeerLink> {
    g.run(r => { r.report = { started: d.now(), role: seat.role, stage: 'transport', finished: false }; });
    return withCertificate(g, (iceServers, certificate) => {
      const common: ConnectCommon = {
        signaling: openSignal(), iceServers, iceServerSource: 'fallback', certificate, timeoutMs, keepSignaling: true,
        turn, allowTurn, onTurnUnavailable: turnUnavailable, isCurrent: g.isCurrent,
        playlist: selectedEvent ?? undefined, onPlaylist: (event, time) => learnPlaylist(g, event, time),
      };
      return d.net.connectPeer(seat.role === 'guest' ? { ...common, role: 'guest', code: seat.code } : {
        ...common, role: 'host',
        onRoom: room => g.run(() => { match.conn.roomCode(room); d.changed(); announceMatch(); }),
        card: { name: own().name, lang: getLang() === 'de' ? 'de' : 'en' },
      });
    });
  }

  async function runHost(g: OnlineAttempt, rules: RuleInputs): Promise<void> {
    const l = await connect({ role: 'host' }, HOST_WAIT_MS, g);
    await hostLink(g, l, rules);
  }
  async function hostLink(g: OnlineAttempt, l: PeerLink, rules: RuleInputs): Promise<void> {
    if (selectedEvent && (!g.run(r => r.playlistChecked) || !sameEventPlaylist(selectedEvent, roomEvent))) { l.close(); throw new EventConnectError('event-unavailable'); }
    if (roomEvent) rules = eventRuleInputs(roomEvent, 'online');
    const linked = g.run(r => {
      if (r.report) r.report.stage = 'handshake';
      if (quick.searching) quick.armWatchdog(g);
      r.link = l; watch(g, l);
      if (quick.searching) l.channel.onMessage(m => { if (g.run(s => l === s.link) && m.t === 'accept') { quick.acceptPeer(); tryStart(g); } });
      match.conn.connecting(); d.changed();
      return g.isCurrent();   // superseded by a screen update: the release already closed `l`, store nothing on the old state
    });
    if (!linked) { l.close(); return; }
    // The server re-simulates with the ticket's seed, so the ticket comes before `hello` (#1329).
    const paired = c.policy.ticket === 'paired';
    const ticket = paired ? await awaitRankedTicket(g) : ticketWanted() ? await issueTicket(rules, roomEvent) : null;
    if (paired && g.isCurrent() && (!ticket || !rankedTicketIs(ticket, 0, QUICK_RULES))) {
      seatLog.warn(`ranked ticket ${ticket?.id ?? '(none)'}: ${ticket ? 'not for this seat or these rules' : 'did not come'}, the room never runs`);
      l.close(); fail(g, new RankedFailed()); return;   // a ranked room never runs without its ticket
    }
    const host = g.run(r => {
      if (r.link !== l) return undefined;   // the link closed while the ticket was asked for
      r.ticket = ticket;
      const host = hostHandshake({ channel: l.channel, build: d.build(), rules, seed: ticket?.seed ?? newSeed(), daytime: pickDaytime(d.rng), seasons: [...(d.seasons?.() ?? [])], cosmetics: own(), now: d.now, invite: inviteOffer(), playlist: roomEvent ?? undefined, ...(ticket ? { ticket: ticket.id } : {}) });
      r.hs = { role: 'host', shake: host };
      return host;
    });
    if (!host) { l.close(); return; }
    const result = await host.result;
    if (!g.isCurrent()) return;
    countLinkJoin(host);
    g.run(r => { r.ready = result; });
    match.preview({ ...result, playlist: roomEvent });
    match.conn.found(); d.changed();
    showPair(g, l);
    if (!quick.searching) return;
    if (c.background) quick.armAccept(g);   // the player is in a bot match: they decide on the bar
    else {
      quick.armWatchdog(g, QUICK_WAIT_PEER_MS);   // the other side may be in a bot match and take its whole window
      setTimeout(() => acceptSelf(g), QUICK_START_MS);
    }
  }
  async function runGuest(g: OnlineAttempt, code: string): Promise<void> {
    const l = await connect({ role: 'guest', code }, GUEST_CONNECT_MS, g);
    await guestLink(g, l);
  }
  async function guestLink(g: OnlineAttempt, l: PeerLink): Promise<void> {
    if (selectedEvent && (!g.run(r => r.playlistChecked) || !sameEventPlaylist(selectedEvent, roomEvent))) { l.close(); throw new EventConnectError('event-unavailable'); }
    const guest = g.run(r => {
      if (r.report) r.report.stage = 'handshake';
      if (quick.searching) quick.armWatchdog(g);
      r.link = l; watch(g, l);
      r.inbox = bufferHello(l.channel);
      const guest = guestHandshake({ channel: r.inbox.channel, build: d.build(), cosmetics: own(), linkJoin: linkJoinOf(r.viaLink), admit: p => c.policy.ticket === 'paired' ? admitRanked(g, p) : admitTicket(g, p),
        expectPlaylist: roomEvent ?? undefined, ...(roomEvent ? { expectRules: eventRuleInputs(roomEvent, 'online') } : quick.searching ? { expectRules: QUICK_RULES } : {}) });
      r.hs = { role: 'guest', shake: guest };
      return guest;
    });
    if (!guest) { l.close(); return; }
    const preview = await guest.preview;
    if (!g.isCurrent()) return;
    match.preview({ rules: preview.rules, cosmetics: [preview.host, own()], playlist: roomEvent });
    match.conn.found(); d.changed();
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
    if (selectedEvent && !eventAdmits(selectedEvent, 'searching', events.now())) { fail(g, new EventConnectError('event-expired')); return; }
    if (selectedEvent) armEventExpiry(g, selectedEvent);
    g.run(r => { r.report = { started: d.now(), role: 'quick', stage: 'transport', finished: false }; });
    quick.countTry();
    match.conn.searching();
    d.changed();
    withCertificate(g, (iceServers, certificate) => {
      const signaling = openSignal();
      const search = {
        build: d.build(), pairedTimeoutMs: GUEST_CONNECT_MS,
        onSeat: (role: 'host' | 'guest', code: string) => g.run(() => {
          stopRankedTicker();
          match.conn.seated(role, code);
          announceMatch();
          d.changed();
        }),
      };
      const common: Omit<ConnectCommon, 'playlist'> = {
        signaling, iceServers, iceServerSource: 'fallback', certificate, timeoutMs: GUEST_CONNECT_MS, keepSignaling: true,
        turn, allowTurn, onTurnUnavailable: turnUnavailable, isCurrent: g.isCurrent, onPlaylist: (event, time) => learnPlaylist(g, event, time),
      };
      // A pass is a ranked search (the server's queue and ticket); a ranked socket names no playlist.
      return d.net.connectPeer(pass !== undefined
        ? { ...common, role: 'ranked', ranked: { ...search, pass, onTicket: t => { g.run(r => { r.rankedTicket = t; r.rankedWaiter?.(t); r.rankedWaiter = null; }); } } }
        : { ...common, role: 'quick', playlist: selectedEvent ?? undefined, quick: search });
    }).then(l => (c.role === 'host' ? hostLink(g, l, selectedEvent ? eventRuleInputs(selectedEvent, 'online') : QUICK_RULES) : guestLink(g, l))).catch(e => fail(g, e));
  }

  function learnPlaylist(g: OnlineAttempt, event: WeeklyEventDescriptor | null, serverTime?: number): void {
    g.run(r => {
      if (selectedEvent && !sameEventPlaylist(selectedEvent, event)) { fail(g, new EventConnectError('event-unavailable')); return; }
      r.playlistChecked = true;
      roomEvent = event;
      if (event && serverTime !== undefined) events.adopt(serverTime);
      if (!isLive(o.phase)) o.playlist = event;
    });
  }
  /** Capability succeeds before an event can open a matchmaking socket. */
  function armEventExpiry(g: OnlineAttempt, event: WeeklyEventDescriptor): void {
    clearTimeout(eventExpiryTimer);
    eventExpiryTimer = setTimeout(() => {
      if (g.isCurrent() && !signal.paired && !isLive(o.phase)) fail(g, new EventConnectError('event-expired'));
    }, Math.max(0, eventAdmissionEndsAt(event, 'searching') - events.now()));
  }
  function preparePlaylist(g: OnlineAttempt, playlist: EventPlaylist | undefined, launch: () => void): void {
    if (playlist === undefined) { launch(); return; }
    if (!isEventPlaylist(playlist)) { fail(g, new EventConnectError('event-unavailable')); return; }
    void events.current().then(event => {
      if (!g.isCurrent()) return;
      if (!sameEventPlaylist(playlist, event)) { fail(g, new EventConnectError('event-expired')); return; }
      selectedEvent = event;
      armEventExpiry(g, event);
      launch();
    }, error => fail(g, error));
  }

  const api: OnlineService = {
    currentEvent: async () => events.current(),
    eventNow: events.now,
    endPause() { match.endPause(); d.changed(); },
    dropLink() { attempts.current().run(r => r.link?.close()); },
    retry() { lastStart?.(); },
    host(rules, playlist) {
      lastStart = () => api.host(rules, playlist);
      reset();
      const g = attempts.current();
      match.conn.hosting();
      d.changed();
      preparePlaylist(g, playlist, () => {
        const r: RuleInputs = selectedEvent ? eventRuleInputs(selectedEvent, 'online') : { ...rules, mode: 'online', custom: { ...rules.custom } };
        match.preview({ rules: r, cosmetics: [own(), own()], playlist: selectedEvent });
        d.changed();
        runHost(g, r).catch(e => fail(g, e));
      });
    },
    quick(playlist) {
      lastStart = () => api.quick(playlist);
      reset();
      const g = attempts.current();
      match.conn.quick(); quick.startSearch(c.policy.alternatives);   // the alternatives timer survives a failed try (the attempt is superseded); reset() clears it
      preparePlaylist(g, playlist, () => {
        match.preview({ rules: selectedEvent ? eventRuleInputs(selectedEvent, 'online') : QUICK_RULES, cosmetics: [own(), own()], playlist: selectedEvent });
        startQuickAttempt(g);
      });
    },
    ranked() {
      lastStart = () => api.ranked();
      reset();
      if (!tickets?.usable()) { match.conn.failed('signin'); d.changed(); return; }
      const g = attempts.current();
      match.conn.quick(RANKED, d.now()); quick.startSearch(c.policy.alternatives);   // no bot or share offer; a failed try ends the search (`fail`)
      match.conn.searching();
      rankedTicker = setInterval(() => d.changed(), 1000);
      d.changed();
      void bounded(tickets.rankedPass({ version: CANONICAL_VERSION, declared: declared() })).then(reply => {
        if (!g.isCurrent()) return;
        if (!reply?.ok) { fail(g, new RankedFailed()); return; }
        match.preview({ rules: QUICK_RULES, cosmetics: [own(), own()], playlist: null });
        startQuickAttempt(g, reply.body.pass);
      });
    },
    playBotWhileWaiting() {
      if (!c.quick || !c.policy.alternatives || !quick.searching || c.phase !== 'waiting' || c.background) return;
      match.conn.background(true);
      d.startBot(selectedEvent ?? undefined);
      d.changed();
    },
    join(code, fromLink = false) {
      lastStart = () => api.join(code, fromLink);
      reset();
      const g = attempts.current();
      g.run(r => { r.viaLink = fromLink; });
      match.conn.joining(code);
      d.changed();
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
      const l = g.run(r => (r.linkAlive ? r.link : null));
      if (!l || o.phase !== 'ended' || c.rematch.mine || c.error) return;
      match.conn.rematchAsked(true);
      const token = g.run(r => ++r.rematchToken);
      match.disposeRunner();   // whichever way the match ended, the channel is the handshake's now
      profiles.get(l)?.reset();
      if (!o.playlist) {
        if (playlist) { match.conn.rematchFailed('event-unavailable'); d.changed(); return; }
        askRematch(g, l); return;
      }
      const desired = playlist ?? o.playlist;
      const expected = isEventPlaylist(desired) ? eventForWeek(desired.weekId) : null;
      if (!expected || !eventAdmits(expected, 'rematch', events.now())) { match.conn.rematchFailed('event-expired'); d.changed(); return; }
      clearTimeout(eventExpiryTimer);
      eventExpiryTimer = setTimeout(() => {
        if (!g.isCurrent() || g.run(r => r.rematchToken) !== token || o.phase !== 'ended') return;
        g.run(r => { r.rematchToken++; r.hs?.shake.close(); r.hs = null; });
        match.conn.rematchAsked(false); d.changed();
      }, Math.max(0, eventAdmissionEndsAt(expected, 'rematch') - events.now()));
      void events.current().then(async current => {
        if (!g.isCurrent() || g.run(r => r.rematchToken) !== token) return;
        if (!sameEventPlaylist(expected, current)) throw new EventConnectError('event-expired');
        const sig = signal.current();
        if (!sig) throw new EventConnectError('event-unavailable');
        if (!sameEventPlaylist(signal.playlist ?? roomEvent, expected)) {
          announceMatch();
          const renewed = await events.renewal(sig, expected, c.role === 'host');
          if (!g.isCurrent() || g.run(r => r.rematchToken) !== token) return;
          roomEvent = renewed;
        }
        askRematch(g, l, expected);
      }).catch(error => g.run(r => { if (r.rematchToken === token) { match.conn.rematchFailed(failureOf(error)); d.changed(); } }));
    },
    recordReplay() {
      if (!d.replay || !o.runner || recordedRunner === o.runner || o.phase !== 'ended' || o.endReason !== 'over') return;
      recordedRunner = o.runner;
      try {
        const log = onlineMatchLog(app);
        const doc = log && replayFromOnlineLog(log, d.replay.meta());
        if (doc) d.replay.save(doc);
      } catch (error) { console.warn('Replay recording failed', error); }
    },
    exportLog() {
      const log = onlineMatchLog(app);
      if (log) d.download(`wobble-beach-log-${log.seed}-${log.side === 0 ? 'host' : 'guest'}.json`, JSON.stringify(log));
    },
    leave() {
      d.leaving?.();
      // Giving up in a match: the other side hears `leave` (`leaveOnline`); the link stays open a moment so it gets out.
      // Taken off the attempt first, so the reset below does not close it at once.
      const l = isLive(o.phase) ? attempts.current().run(r => { const l = r.link; r.link = null; return l; }) : null;
      if (l) setTimeout(() => l.close(), LEAVE_GRACE_MS);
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
    const rules = event ? eventRuleInputs(event, 'online') : o.rules;
    if (c.role === 'host') {
      // Every rematch is a new match on a new ticket (#1329).
      const hostRematch = (ticket: MatchTicket | null) => g.run(r => {
        if (!current()) return;
        r.ticket = ticket;
        const host = hostHandshake({ channel: l.channel, build: d.build(), rules, seed: ticket?.seed ?? newSeed(), daytime: pickDaytime(d.rng), seasons: [...(d.seasons?.() ?? [])], cosmetics: own(), now: d.now, invite: inviteOffer(), playlist: event, ...(ticket ? { ticket: ticket.id } : {}) });
        r.hs = { role: 'host', shake: host };
        // The guest answers the hello only once it asked for the rematch too, so a result means both asked.
        void host.result.then(result => {
          if (!current()) return;
          countLinkJoin(host);
          if (startHost(g, result, host, l)) d.rematchStarted?.();
        }, e => { if (current()) { match.conn.rematchFailed(failureOf(e)); d.changed(); } });
      });
      if (ticketWanted()) void issueTicket(rules, event).then(hostRematch); else hostRematch(null);
    }
    g.run(r => {
      if (c.role !== 'host') {
        const guest = guestHandshake({ channel: r.inbox?.channel ?? l.channel, build: d.build(), cosmetics: own(), linkJoin: linkJoinOf(r.viaLink), expectRules: rules, expectPlaylist: event, admit: p => admitTicket(g, p) });
        r.hs = { role: 'guest', shake: guest };
        void guest.preview.catch(e => { if (current()) { match.conn.rematchFailed(failureOf(e)); d.changed(); } });
        void guest.started.then(result => { if (current()) { begin(g, result, 1, l); d.rematchStarted?.(); } }, () => {});
      }
    });
    d.changed();
  }
}
