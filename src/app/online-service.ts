import { equippedBall } from '../data/balls';
import { pickDaytime } from '../data/daytime';
import type { SeasonId } from '../data/seasons';
import type { Channel } from '../net/channel';
import type { ProfiledChannel } from '../net/channel-profile';
import { CONNECT_TIMEOUT_MS, QUICK_ACCEPT_MS, QUICK_ALTERNATIVES_MS, SIGNAL_PATH, ICE_SERVERS, type IceServer } from '../config/net';
import { getLang, t } from '../i18n';
import { COLOR_NAMES } from '../data/colors';
import { QUICK_RULES, type RuleInputs } from '../config/rules';
import type { OnlineFailure } from '../config/online-view';
import type { OnlineActions } from '../ui/contracts/online';
import type { SessionDeps } from '../game/session';
import { onlineMatchLog, replayFromOnlineLog } from '../game/online-log';
import { isLive, onlineMatch } from '../game/online-match';
import type { AppState } from '../game/state';
import { guestHandshake, hostHandshake, HandshakeError, type HandshakeGuest, type HandshakeHost, type HandshakeResult } from '../net/handshake';
import type { Cosmetics } from '../net/protocol';
import { iceServersReport, summarizeConnectSuccess } from '../net/connect-diagnostics';
import { CONNECT_TRANSPORT_REASONS, CONNECT_HANDSHAKE_REASONS, CONNECT_ICE_STATES, CONNECT_GATHERING_STATES,
  CONNECT_CANDIDATE_TYPES, CONNECT_FAILURE_MAX_MS, isConnectReportValue, isConnectReportBuild,
  isConnectFailureReport, ROUTES, SIGNAL_IDLE_MS, type ConnectFailureReport } from '../../packages/shared/src/protocol';
import { bufferHello, type HelloInbox } from '../net/hello-inbox';
import { connectSignaling, type Signaling } from '../net/signaling';
import { ConnectError, connectPeer, pageCertificate, type PeerLink } from '../net/webrtc';
import type { Rng } from '../sim/rng';
import { defaultSkinRef } from '../config/skin';
import { countryCode } from '../data/countries';
import { levelFor } from '../profile/economy';
import { requestDeadline } from './request-deadline';

/** A host may wait this long for a friend to type the code; a guest gives up sooner, it knows the room exists. The server drops a lone host's room after the same time (it cannot be refreshed), so both read `SIGNAL_IDLE_MS`. */
export const HOST_WAIT_MS = SIGNAL_IDLE_MS;
export const GUEST_CONNECT_MS = CONNECT_TIMEOUT_MS;

/** What the player sees for a way the connection or handshake ended. */
export function failureOf(e: unknown): OnlineFailure {
  if (e instanceof ConnectError) {
    switch (e.reason) {
      case 'not-found': return 'not-found';
      case 'full': return 'full';
      case 'queue-full': return 'queue-full';
      case 'room-expired': return 'room-expired';
      default: return 'no-direct';   // timeout, ICE, or a signaling server that cannot be reached
    }
  }
  if (e instanceof QuickNobody) return 'nobody';
  if (e instanceof HandshakeError) return e.reason === 'version' ? 'version' : e.reason === 'closed' ? 'closed' : 'other';
  return 'other';
}

/** The quick-match socket closed while it waited and nobody came. */
class QuickNobody extends Error {}
/** A match found in the background got no "SPIELEN" within `QUICK_ACCEPT_MS`. */
class QuickUnanswered extends Error {}

/** `ws://host/api/signal` next to the page; Caddy (production) and the Vite proxy (dev) forward `/api`. */
export function signalUrlFor(loc: Pick<Location, 'protocol' | 'host'>): string {
  return `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}${SIGNAL_PATH}`;
}

export interface OnlineDeps {
  app: AppState;
  signalUrl: string;
  /** Production fetches credentials per attempt; explicit static lists keep deterministic transport adapters synchronous. */
  iceServers: readonly IceServer[] | (() => Promise<readonly IceServer[]>);
  /** The build id both sides compare; a function so the debug hook can override it. */
  build(): string;
  /** Monotonic milliseconds (`performance.now`). */
  now(): number;
  /** The one non-simulation random source: seeds, a random ball. */
  rng: Rng;
  /** The seasons this device shows now; as host they go to the guest in `hello`. Default: none. */
  seasons?(): readonly SeasonId[];
  ballStyleCount: number;
  /** Same optional device recorder destination as local matches. */
  replay?: SessionDeps['replay'];
  /** The match begins: close the menu, hide the screens. */
  openMatch(): void;
  /** Something the screens show changed behind their back. */
  changed(): void;
  /** A local bot match begins (mode, settings and a new game); the quick-match search goes on behind it. */
  startBot(): void;
  /** A short message outside any screen (a toast): the background search ended. */
  notify(text: string): void;
  /** Hands a file to the player (a browser download); `app/wiring.ts` implements it. */
  download(name: string, text: string): void;
  /** The network adapters; tests pass fakes. */
  /** Optional test transport decorator; production omits it. */
  profileChannel?: (channel: Channel) => ProfiledChannel;
  /** Invite achievement: the host's token, the guest's own id for hashing, and the host's record of a link-joined guest. */
  invite?: { token(): string | null; guestId(): string | null; record(hash: string): void };
  /** `certificate`: the page's one DTLS certificate (`pageCertificate`); without it every link shows a new fingerprint and no reconnect is accepted. */
  net?: { connectSignaling: typeof connectSignaling; connectPeer: typeof connectPeer; certificate?: () => Promise<RTCCertificate | null> };
}

/** Pause between two tries to find the other side again inside the match deadline. */
const RELINK_RETRY_MS = 500;
/** After `full` (the old socket may still hold the seat) the pause doubles up to this, so one stuck seat does not use up the join and ICE budgets. */
/** How often the host checks whether the match flag it told the server is still true. */
const MATCH_FLAG_POLL_MS = 1000;
const RELINK_FULL_MAX_MS = 4000;
/** A `leave` sent just before the link closes needs this long to get out; closing at once may drop it. */
const LEAVE_GRACE_MS = 300;
/** Quick match: the host starts the match this long after the pair is found, without a kickoff button. */
const QUICK_START_MS = 1500;
/** Quick match: pairings tried before the last error is shown. */
const QUICK_TRIES = 3;
/** Quick match: from the open link, the handshake and the auto start have this long; a silent stranger counts as a failed pairing. */
const QUICK_HANDSHAKE_MS = 15_000;
/** Quick match: after our own yes, the other side may still take its whole `QUICK_ACCEPT_MS` window (it started a little later than ours). */
const QUICK_WAIT_PEER_MS = QUICK_ACCEPT_MS + QUICK_HANDSHAKE_MS;

export interface OnlineService extends OnlineActions {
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
  let recordedRunner: typeof o.runner = null;
  let link: PeerLink | null = null;
  /** What the host last told the server on this socket (`match` message); undefined until it did. A new socket starts over. */
  let announced: boolean | undefined;
  /** The host says whether a match runs; the server holds a lost seat only while it does. Sent once per change and per socket. */
  function announceMatch(): void {
    if (c.role !== 'host' || sigState !== 'member' || !sig) return;
    const running = isLive(o.phase);
    if (announced === running) return;
    announced = running;
    sig.send({ t: 'match', running });
  }
  /** The link is open; false from its close until a reconnect found a new one. */
  let linkAlive = false;
  let hs: HandshakeHost | HandshakeGuest | null = null;
  /** The signaling socket stays open for the whole session: the room (and its code) lives as long as one member is in it. */
  let sig: Signaling | null = null;
  /** `outside`: open, but the server has not seated it (not yet, or its join failed); `dead`: a new socket is needed. */
  let sigState: 'dead' | 'outside' | 'member' = 'dead';
  /** The listener of the guest's last `ready` on this socket since the link was last up: a rejoining host offers to it at once. */
  let heardReady: number | undefined;
  let relinking = false;
  /** The DTLS fingerprint of the peer the match began with: a reconnect is accepted only from it, never from whoever took the freed seat. */
  let pinned: string | null = null;
  /** The seat token the server gave this client in the room (`room` or `joined`): a rejoin presents it to get its freed seat back. */
  let seat: string | undefined;
  /** The current guest attempt came from a room link; set by `join`, cleared by every reset. */
  let viaLink = false;
  /** A quick match is looking for its pair (until the match begins): a failed pairing starts over instead of ending. */
  let searching = false;
  let quickTries = 0;
  /** The server paired the current quick socket (`peer-joined` or `joined`): closing before is "nobody there", after is a failed pairing. */
  let paired = false;
  const closeSignaling = (): void => { sig?.close(); sig = null; sigState = 'dead'; if (flagTimer !== undefined) { clearInterval(flagTimer); flagTimer = undefined; } };
  /** A match ends in several places (result, forfeit, AFK, lost link): while a signaling socket is open, look at the phase once a second instead of hooking each one. */
  let flagTimer: ReturnType<typeof setInterval> | undefined;
  /** Bumped by every reset: a late promise of an earlier attempt sees it is not current and does nothing. */
  let gen = 0;
  let attempt: { gen: number; started: number; role: ConnectFailureReport['role']; stage: 'transport' | 'handshake'; finished: boolean } | null = null;

  /** Best effort only: never serialize an exception, candidate string, room, profile or full user agent. */
  function reportFailure(e: unknown): void {
    const a = attempt;
    if (!a || a.gen !== gen || a.finished) return;
    a.finished = true; // teardown can reject the handshake again
    if (e instanceof QuickUnanswered || (searching && e instanceof ConnectError && e.reason === 'signaling-closed' && !paired)) return;
    try {
      const diag = e instanceof ConnectError ? e.diagnostics : undefined;
      const names = <T extends string>(seen: readonly string[], allowed: readonly T[]) => [...new Set(seen.filter(s => isConnectReportValue(s, allowed)))];
      const reason: ConnectFailureReport['reason'] = e instanceof HandshakeError ? `handshake-${isConnectReportValue(e.reason, CONNECT_HANDSHAKE_REASONS) ? e.reason : 'error'}`
        : e instanceof ConnectError && isConnectReportValue(e.reason, CONNECT_TRANSPORT_REASONS) ? (a.stage === 'handshake' && e.reason === 'timeout' ? 'handshake-timeout' : e.reason)
        : `${a.stage}-error`;
      const ua = globalThis.navigator?.userAgent ?? '';
      const browser = /Firefox|FxiOS/i.test(ua) ? 'firefox' : /Chrome|Chromium|CriOS|Edg|OPR/i.test(ua) ? 'chromium' : /Safari/i.test(ua) ? 'safari' : 'other';
      const build = d.build(), elapsed = d.now() - a.started;
      const report: ConnectFailureReport = { reason, role: a.role,
        elapsedMs: Number.isFinite(elapsed) ? Math.max(0, Math.min(CONNECT_FAILURE_MAX_MS, Math.round(elapsed))) : 0,
        ice: names(diag?.ice.map(s => s.state) ?? [], CONNECT_ICE_STATES),
        gathering: names(diag?.gathering.map(s => s.state) ?? [], CONNECT_GATHERING_STATES),
        local: names(diag?.local ?? [], CONNECT_CANDIDATE_TYPES), remote: names(diag?.remote ?? [], CONNECT_CANDIDATE_TYPES),
        build: isConnectReportBuild(build) ? build : 'unknown', browser,
        ...(diag ? { iceServers: iceServersReport(diag) } : {}) };
      if (!isConnectFailureReport(report)) return;
      const body = JSON.stringify(report);
      const url = new URL(ROUTES.connectFailure.path.slice(1), d.signalUrl);
      if (url.protocol !== 'ws:' && url.protocol !== 'wss:') return;
      url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:';
      url.username = ''; url.password = ''; url.search = ''; url.hash = '';
      // Best effort: the status and body are never read. An older API that rejects the newer report shape (400) is the same no-op as 404, 429 or a network error.
      void requestDeadline(signal => globalThis.fetch(url.href, { method: ROUTES.connectFailure.method, credentials: 'omit',
        referrerPolicy: 'no-referrer', redirect: 'error', headers: { 'Content-Type': 'application/json' }, body, signal }), 5000).catch(() => {});
    } catch { /* Reporting must never change the connection failure or the player's flow. */ }
  }
  let ready: HandshakeResult | null = null;
  /** The guest's tap on the link: a rematch hello that comes before the guest asked for one is kept for its handshake. */
  let inbox: HelloInbox | null = null;

  /** Releases this attempt's resources; its caller owns generation fencing, timers and presentation state. */
  function disposeAttemptResources(): void {
    hs?.close(); hs = null;
    closeSignaling();
    link?.close(); link = null; linkAlive = false; match.setLink(false);
    inbox?.dispose(); inbox = null;
  }

  /** Quick match: ends an attempt whose link opened but never became a match. */
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  /** Background search, match found: counts `acceptLeft` down to the end of the window. */
  let acceptTimer: ReturnType<typeof setInterval> | undefined;
  /** Quick match: switches the alternatives on 20 s after the first click. */
  let altTimer: ReturnType<typeof setTimeout> | undefined;
  const clearWatchdog = (): void => {
    if (watchdog !== undefined) { clearTimeout(watchdog); watchdog = undefined; }
    if (acceptTimer !== undefined) { clearInterval(acceptTimer); acceptTimer = undefined; }
    match.conn.acceptLeft(null);
  };
  const clearAlternatives = (): void => {
    if (altTimer !== undefined) { clearTimeout(altTimer); altTimer = undefined; }
    match.conn.alternatives(false); match.conn.background(false);
  };
  /** Background search: the player decides on the bar; 15 s without an answer count as a failed pairing. */
  function armAccept(g: number): void {
    clearWatchdog();
    match.conn.acceptLeft(Math.ceil(QUICK_ACCEPT_MS / 1000));
    acceptTimer = setInterval(() => {
      if (g !== gen) return;
      match.conn.acceptLeft(Math.max(0, (c.acceptLeft ?? 0) - 1));
      if (c.acceptLeft === 0) fail(g, new QuickUnanswered()); else d.changed();
    }, 1000);
  }
  function armWatchdog(g: number, ms = QUICK_HANDSHAKE_MS): void {
    clearWatchdog();
    watchdog = setTimeout(() => { watchdog = undefined; fail(g, new ConnectError('timeout')); }, ms);
  }
  /** Quick match: this side's player wants the match (foreground: at once; background: pressed SPIELEN), the other side's `accept` is in. */
  let selfAccepted = false, peerAccepted = false;
  function reset(): void {
    clearWatchdog();
    attempt = null;
    gen++;
    disposeAttemptResources();
    relinking = false; viaLink = false; pinned = null; seat = undefined;
    ready = null; selfAccepted = false; peerAccepted = false;
    match.conn.reset();
    clearAlternatives();
    searching = false;
  }
  /** Ends the attempt in progress without touching what the screens show. */
  function dropAttempt(): void {
    clearWatchdog();
    disposeAttemptResources();
    ready = null; selfAccepted = false; peerAccepted = false;
  }
  function fail(g: number, e: unknown): void {
    if (g !== gen) return;
    reportFailure(e);
    if (searching) {
      const lonely = e instanceof ConnectError && e.reason === 'signaling-closed' && !paired;
      const retry = !lonely && !(e instanceof ConnectError && e.reason === 'queue-full') && quickTries < QUICK_TRIES;
      if (retry) { const next = ++gen; dropAttempt(); startQuickAttempt(next); return; }
      if (lonely) e = new QuickNobody();
      searching = false; clearWatchdog();
      gen++;   // the handshake closed below rejects: that late "closed" must not replace this error
      if (c.background) { endBackground(e); return; }
    }
    match.conn.failed(failureOf(e));
    disposeAttemptResources();
    d.changed();
  }

  /** The background search is over: a notice instead of an error screen, the bot match is not touched. */
  function endBackground(e: unknown): void {
    disposeAttemptResources();
    ready = null;
    const text = e instanceof QuickUnanswered ? t('online.bg.unanswered') : t(`online.err.${failureOf(e)}`);
    match.conn.reset();
    clearAlternatives();
    d.notify(text);
    d.changed();
  }

  /** The profile of this device, or the typed name and chosen colour of a guest session. */
  function own(): Cosmetics {
    const p = S.profile;
    const name = (p?.name ?? S.playerNames[0]).slice(0, 18) || t('menu.player');
    const choice = p?.color ?? S.playerColor;
    const color = choice === 'random' ? COLOR_NAMES[Math.floor(d.rng.next() * COLOR_NAMES.length)] : choice;
    const skin = p?.skin ?? defaultSkinRef();
    const level = p ? levelFor(S.stats[p.id]?.xp ?? 0) : null;
    return { ball: equippedBall(p), name, color, skin: { id: skin.id, parts: [...skin.parts] }, country: p ? countryCode(p.country, 'XX') : 'XX', level };
  }
  const inviteOffer = (): string | undefined => d.invite?.token() ?? undefined;
  /** The guest's side of the invite: only a guest that came through the room link, and has a profile, answers. */
  const linkJoinOf = (): { profileId: string } | undefined => { const id = viaLink ? d.invite?.guestId() : null; return id ? { profileId: id } : undefined; };
  const countLinkJoin = (host: HandshakeHost): void => { const h = host.linkJoin(); if (h) d.invite?.record(h); };
  const newSeed = (): number => Math.floor(d.rng.next() * 0x100000000);

  function watch(g: number, l: PeerLink): void {
    linkAlive = true; match.setLink(true); heardReady = undefined;
    l.onClose(() => {
      if (g !== gen || l !== link) return;
      linkAlive = false; match.setLink(false);
      if (isLive(o.phase) || match.holdsResult()) { match.linkLost(); void reconnect(g); d.changed(); }
      else if (o.phase === 'ended') d.changed();   // retain the match's result; the screen offers a new room
      else if (c.phase === 'connecting' || c.phase === 'found') fail(g, new HandshakeError('closed'));
    });
  }

  /** Resolve credentials before opening signaling or starting connectPeer's timer; late responses cannot revive a cancelled attempt. */
  function withIce(g: number, start: (servers: readonly IceServer[], source: 'api' | 'fallback', certificate: RTCCertificate | undefined) => Promise<PeerLink>): Promise<PeerLink> {
    const cert = d.net.certificate?.();
    const go = (servers: readonly IceServer[], source: 'api' | 'fallback'): Promise<PeerLink> => !cert ? start(servers, source, undefined)
      : cert.then(c => { if (g !== gen) throw new ConnectError('signaling-closed'); return start(servers, source, c ?? undefined); });
    if (typeof d.iceServers !== 'function') return go(d.iceServers, 'fallback');
    return d.iceServers().then(servers => {
      if (g !== gen) throw new ConnectError('signaling-closed');
      return go(servers, servers === ICE_SERVERS ? 'fallback' : 'api');
    });
  }
  /**
   * Finds the other side again in the room under the same code; nobody leaves the room for it. The socket is the one
   * that is open: a member says where it is, one outside joins again, and a dead one is replaced by a new one that joins.
   * Refuses when the session this attempt belongs to is over: the shared socket and role are the next session's then.
   */
  async function relink(g: number, timeoutMs: number): Promise<PeerLink> {
    const started = d.now();
    return withIce(g, (iceServers, iceServerSource, certificate) => {
      const remaining = timeoutMs - (d.now() - started);
      if (g !== gen || remaining <= 0) throw new ConnectError('timeout');
      if (sigState === 'dead') {
        closeSignaling();
        sig = d.net.connectSignaling(d.signalUrl);
        track(sig);
      }
      // This attempt owns this socket: a late settle must never touch a later session.
      const mine = sig!;
      return d.net.connectPeer({
        role: c.role!, code: c.code, signaling: mine, iceServers, iceServerSource, certificate, timeoutMs: remaining, keepSignaling: true,
        rejoin: { reuse: sigState === 'member', peerReady: c.role === 'host' ? heardReady : undefined, seat },
      }).finally(() => { if (g !== gen) mine.close(); });
    });
  }
  /** Follows a socket: whether the server seated it, and what it heard of the other side (it may hear before we start to wait). */
  function track(s: Signaling): void {
    sigState = 'outside'; heardReady = undefined; announced = undefined;
    flagTimer ??= setInterval(announceMatch, MATCH_FLAG_POLL_MS);
    paired = false;
    s.onClose(() => { if (sig === s) sigState = 'dead'; });
    s.onMessage(m => {
      if (sig !== s) return;
      if (m.t === 'room' || m.t === 'joined') { sigState = 'member'; seat = m.seat; }
      if (m.t === 'peer-joined' || m.t === 'joined') paired = true;
      else if (m.t === 'signal' && m.data.kind === 'ready') heardReady = m.data.listener;
    });
  }
  /** A new link stands: the match goes on over it (both sides `sync`), the rematch handshake listens on it. */
  function adopt(g: number, l: PeerLink): void {
    link = l; watch(g, l);
    if (c.role === 'guest') { inbox?.dispose(); inbox = bufferHello(l.channel); }
    showPair(g, l);
  }
  /** A committed result may need replay after loss; the match stays ended during that bounded recovery. */
  const canRelink = (): boolean => o.phase === 'reconnecting' || (match.holdsResult() && o.reconnectSince !== null);
  /** Retries a held match or terminal result replay until the shared deadline. */
  async function reconnect(g: number): Promise<void> {
    if (relinking) return;
    relinking = true;
    let fulls = 0;
    try {
      while (g === gen && canRelink()) {
        match.checkDeadlines();
        const deadline = match.reconnectDeadline();
        if (!canRelink() || deadline === null || d.now() >= deadline) { d.changed(); return; }
        try {
          const l = await relink(g, deadline - d.now());
          if (g !== gen) { l.close(); return; }
          // Anyone with the room code may take the freed seat: only the peer the match began with gets the seed and the match.
          if (pinned === null || l.remoteFingerprint !== pinned) { l.close(); throw new ConnectError('peer-left'); }
          // A suspended tab may not have ticked while the transport promise was pending.
          match.checkDeadlines();
          const currentDeadline = match.reconnectDeadline();
          if (!canRelink() || currentDeadline === null || d.now() >= currentDeadline) {
            l.close(); d.changed(); return;
          }
          adopt(g, l);
          match.linkRestored(l.channel);
          d.changed();
          announceMatch();   // a new socket: re-state whether the match runs
          return;
        } catch (e) {
          if (g !== gen) return;
          const pause = e instanceof ConnectError && e.reason === 'full' ? Math.min(RELINK_RETRY_MS * 2 ** fulls++, RELINK_FULL_MAX_MS) : RELINK_RETRY_MS;
          await new Promise<void>(resolve => { setTimeout(resolve, pause); });
        }
      }
    } finally { if (g === gen) relinking = false; }
  }
  /** Asked once the handshake's round trips ran: right after the channel opens ICE may still report a provisional pair. */
  function showPair(g: number, l: PeerLink): void {
    void l.pairType().then(t => { if (g === gen) { match.conn.pairType(t); console.info(summarizeConnectSuccess(c.quick ? 'quick' : c.role ?? 'peer', t)); d.changed(); } }, () => {});
  }
  function begin(result: HandshakeResult, side: 0 | 1, l: PeerLink): void {
    attempt = null;
    // The handshake is over; its listener would swallow the hello of the next one.
    hs?.close(); hs = null;
    inbox?.clear();
    match.conn.rematchAsked(false);
    searching = false; selfAccepted = false; peerAccepted = false; clearWatchdog(); clearAlternatives();
    pinned = l.remoteFingerprint;
    match.start({ result, side, channel: l.channel, build: d.build(), now: d.now });
    announceMatch();   // running: the server holds a lost seat from now on
    d.openMatch();
  }
  function connect(role: 'host' | 'guest', code: string | undefined, timeoutMs: number, g: number): Promise<PeerLink> {
    attempt = { gen: g, started: d.now(), role, stage: 'transport', finished: false };
    return withIce(g, (iceServers, iceServerSource, certificate) => {
      const signaling = d.net.connectSignaling(d.signalUrl);
      sig = signaling; track(signaling);
      return d.net.connectPeer({
        role, code, signaling, iceServers, iceServerSource, certificate, timeoutMs, keepSignaling: true,
        onRoom: room => { if (g === gen) { match.conn.roomCode(room); d.changed(); announceMatch(); } },
        card: role === 'host' ? { name: own().name, lang: getLang() } : undefined,
      });
    });
  }

  async function runHost(g: number, rules: RuleInputs): Promise<void> {
    const l = await connect('host', undefined, HOST_WAIT_MS, g);
    await hostLink(g, l, rules);
  }
  async function hostLink(g: number, l: PeerLink, rules: RuleInputs): Promise<void> {
    if (g !== gen) { l.close(); return; }
    if (attempt) attempt.stage = 'handshake';
    if (searching) armWatchdog(g);
    link = l; watch(g, l);
    if (searching) l.channel.onMessage(m => { if (g === gen && l === link && m.t === 'accept') { peerAccepted = true; tryStart(g); } });
    match.conn.connecting(); d.changed();
    const host = hostHandshake({ channel: l.channel, build: d.build(), rules, seed: newSeed(), daytime: pickDaytime(d.rng), seasons: [...(d.seasons?.() ?? [])], cosmetics: own(), now: d.now, invite: inviteOffer() });
    hs = host;
    const result = await host.result;
    if (g !== gen) return;
    countLinkJoin(host);
    ready = result; match.preview(result);
    match.conn.found(); d.changed();
    showPair(g, l);
    if (!searching) return;
    if (c.background) armAccept(g);   // the player is in a bot match: they decide on the bar
    else {
      armWatchdog(g, QUICK_WAIT_PEER_MS);   // the other side may be in a bot match and take its whole window
      setTimeout(() => acceptSelf(g), QUICK_START_MS);
    }
  }
  async function runGuest(g: number, code: string): Promise<void> {
    const l = await connect('guest', code, GUEST_CONNECT_MS, g);
    await guestLink(g, l);
  }
  async function guestLink(g: number, l: PeerLink): Promise<void> {
    if (g !== gen) { l.close(); return; }
    if (attempt) attempt.stage = 'handshake';
    if (searching) armWatchdog(g);
    link = l; watch(g, l);
    inbox = bufferHello(l.channel);
    const guest = guestHandshake({ channel: l.channel, build: d.build(), cosmetics: own(), linkJoin: linkJoinOf(), ...(searching ? { expectRules: QUICK_RULES } : {}) });
    hs = guest;
    const preview = await guest.preview;
    if (g !== gen) return;
    match.preview({ rules: preview.rules, cosmetics: [preview.host, own()] });
    match.conn.found(); d.changed();
    showPair(g, l);
    if (searching && c.background) armAccept(g);   // the player decides on the bar; the host starts after our `accept`
    else {
      if (searching) armWatchdog(g, QUICK_WAIT_PEER_MS);
      l.channel.send({ t: 'accept' });
    }
    const result = await guest.started;
    if (g !== gen) return;
    // A host that starts before our player said yes cannot replace their bot match: the pairing counts as failed.
    if (searching && c.background && !selfAccepted) { fail(g, new HandshakeError('invalid')); return; }
    begin(result, 1, l);
  }

  /** The host starts a quick match once both players want it. */
  function tryStart(g: number): void {
    if (g !== gen || !searching || c.role !== 'host' || c.phase !== 'found' || !selfAccepted || !peerAccepted || !ready || !link || !hs) return;
    (hs as HandshakeHost).start();
    begin(ready, 0, link);
  }
  /** This side's player wants the match: the guest says so, the host starts as soon as the guest did too. */
  function acceptSelf(g: number): void {
    if (g !== gen || !searching || c.phase !== 'found' || selfAccepted) return;
    selfAccepted = true;
    armWatchdog(g, QUICK_WAIT_PEER_MS);   // also ends the countdown
    if (c.role === 'guest') link?.channel.send({ t: 'accept' }); else tryStart(g);
    d.changed();
  }

  /** One pairing try on a new socket: the server seats us, then it is an ordinary host or guest link. */
  function startQuickAttempt(g: number): void {
    attempt = { gen: g, started: d.now(), role: 'quick', stage: 'transport', finished: false };
    quickTries++;
    match.conn.searching();
    d.changed();
    withIce(g, (iceServers, iceServerSource, certificate) => {
      const signaling = d.net.connectSignaling(d.signalUrl);
      sig = signaling; track(signaling);
      return d.net.connectPeer({
        role: 'quick', signaling, iceServers, iceServerSource, certificate, timeoutMs: GUEST_CONNECT_MS, keepSignaling: true,
        quick: {
          build: d.build(), pairedTimeoutMs: GUEST_CONNECT_MS,
          onSeat: (role, code) => {
            if (g !== gen) return;
            match.conn.seated(role, code);
            announceMatch();
            d.changed();
          },
        },
      });
    }).then(l => (c.role === 'host' ? hostLink(g, l, QUICK_RULES) : guestLink(g, l))).catch(e => fail(g, e));
  }

  const api: OnlineService = {
    endPause() { match.endPause(); d.changed(); },
    dropLink() { link?.close(); },
    host(rules) {
      reset();
      const g = gen;
      match.conn.hosting();
      const r: RuleInputs = { ...rules, mode: 'online', custom: { ...rules.custom } };
      match.preview({ rules: r, cosmetics: [own(), own()] });
      d.changed();
      runHost(g, r).catch(e => fail(g, e));
    },
    quick() {
      reset();
      const g = gen;
      match.conn.quick(); searching = true; quickTries = 0;
      altTimer = setTimeout(() => { altTimer = undefined; match.conn.alternatives(true); d.changed(); }, QUICK_ALTERNATIVES_MS);   // survives a failed try (`gen` moves on); reset() clears it
      match.preview({ rules: QUICK_RULES, cosmetics: [own(), own()] });
      startQuickAttempt(g);
    },
    playBotWhileWaiting() {
      if (!c.quick || !searching || c.phase !== 'waiting' || c.background) return;
      match.conn.background(true);
      d.startBot();
      d.changed();
    },
    join(code, fromLink = false) {
      reset();
      viaLink = fromLink;
      const g = gen;
      match.conn.joining(code);
      d.changed();
      runGuest(g, code).catch(e => fail(g, e));
    },
    start() {
      if (searching) { acceptSelf(gen); return; }   // quick match: both sides say yes
      if (c.role !== 'host' || c.phase !== 'found' || !ready || !link || !hs) return;
      (hs as HandshakeHost).start();
      begin(ready, 0, link);
    },
    rematch() {
      if (!link || !linkAlive || o.phase !== 'ended' || c.rematch.mine || c.error) return;
      const g = gen;
      match.conn.rematchAsked(true);
      match.disposeRunner();   // whichever way the match ended, the channel is the handshake's now
      profiles.get(link)?.reset();
      askRematch(g, link);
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
      // Giving up in a match: the other side hears `leave` (`leaveOnline`); the link stays open a moment so it gets out.
      const l = isLive(o.phase) ? link : null;
      if (l) { link = null; setTimeout(() => l.close(), LEAVE_GRACE_MS); }
      reset();
      match.leave();
      d.changed();
    },
  };
  return api;
  /** The rematch handshake on a link that is up. */
  function askRematch(g: number, l: PeerLink): void {
    if (c.role === 'host') {
      const host = hostHandshake({ channel: l.channel, build: d.build(), rules: o.rules, seed: newSeed(), daytime: pickDaytime(d.rng), seasons: [...(d.seasons?.() ?? [])], cosmetics: own(), now: d.now, invite: inviteOffer() });
      hs = host;
      // The guest answers the hello only once it asked for the rematch too, so a result means both asked.
      void host.result.then(result => {
        if (g !== gen) return;
        countLinkJoin(host);
        host.start();
        begin(result, 0, l);
      }, e => { if (g === gen) { match.conn.rematchFailed(failureOf(e)); d.changed(); } });
    } else {
      const guest = guestHandshake({ channel: inbox?.channel ?? l.channel, build: d.build(), cosmetics: own(), linkJoin: linkJoinOf(), expectRules: o.rules });
      hs = guest;
      void guest.preview.catch(e => { if (g === gen) { match.conn.rematchFailed(failureOf(e)); d.changed(); } });
      void guest.started.then(result => { if (g === gen) begin(result, 1, l); }, () => {});
    }
    d.changed();
  }
}
