import { equippedBall } from '../data/balls';
import { pickDaytime } from '../data/daytime';
import type { SeasonId } from '../data/seasons';
import type { Channel } from '../net/channel';
import type { ProfiledChannel } from '../net/channel-profile';
import { CONNECT_TIMEOUT_MS, SIGNAL_PATH, ICE_SERVERS, type IceServer } from '../config/net';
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
import { summarizeConnectSuccess } from '../net/connect-diagnostics';
import { SIGNAL_IDLE_MS } from '@wobble/shared/protocol';
import { bufferHello, type HelloInbox } from '../net/hello-inbox';
import { connectSignaling } from '../net/signaling';
import { ConnectError, connectPeer, pageCertificate, type PeerLink } from '../net/webrtc';
import type { Rng } from '../sim/rng';
import { defaultSkinRef } from '../config/skin';
import { countryCode } from '../data/countries';
import { levelFor } from '../profile/economy';
import { sendConnectFailureReport, type ConnectAttempt } from './online/connect-report';
import { createAttempts, type Attempt } from './online/attempt';
import { createQuickMatch, QuickNobody, QuickUnanswered, QUICK_START_MS, QUICK_WAIT_PEER_MS } from './online/quick-match';
import { createSignalSession } from './online/signal-session';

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
  /** A rematch handshake succeeded and its match begins (not the first match of a link); the rematch achievement counts it. */
  rematchStarted?(): void;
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

/** What one connect attempt owns; a fresh record is where every reset starts. Reached only through `Attempt.run`. */
interface OnlineAttemptState {
  hs: HandshakeHost | HandshakeGuest | null;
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
}
type OnlineAttempt = Attempt<OnlineAttemptState>;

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
  /** What the host last told the server on this socket (`match` message); undefined until it did. A new socket starts over. */
  let announced: boolean | undefined;
  /** The host says whether a match runs; the server holds a lost seat only while it does. Sent once per change and per socket. */
  function announceMatch(): void {
    const sig = signal.current();
    if (c.role !== 'host' || signal.state !== 'member' || !sig) return;
    const running = isLive(o.phase);
    if (announced === running) return;
    announced = running;
    sig.send({ t: 'match', running });
  }
  const signal = createSignalSession();
  /** A match ends in several places (result, forfeit, AFK, lost link): while a signaling socket is open, look at the phase once a second instead of hooking each one. */
  let flagTimer: ReturnType<typeof setInterval> | undefined;
  /** A new socket: nothing was announced on it yet, and the match flag is watched while it is open. */
  const openSignal = () => {
    const s = signal.open(() => d.net.connectSignaling(d.signalUrl));
    announced = undefined;
    flagTimer ??= setInterval(announceMatch, MATCH_FLAG_POLL_MS);
    return s;
  };
  const closeSignal = (): void => {
    signal.close();
    if (flagTimer !== undefined) { clearInterval(flagTimer); flagTimer = undefined; }
  };
  /**
   * Every reset supersedes the attempt: a late promise of an earlier one sees it is not current and does nothing, and
   * cannot reach the state below. Superseding releases the old attempt's handshake, socket, link and inbox.
   */
  const attempts = createAttempts<OnlineAttemptState>({
    fresh: () => ({ hs: null, link: null, linkAlive: false, inbox: null, ready: null, relinking: false, pinned: null, viaLink: false, report: null }),
    release(r) {
      r.hs?.close(); r.hs = null;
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

  function reset(): void {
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
    reportFailure(g, e);
    if (quick.searching) {
      const lonely = e instanceof ConnectError && e.reason === 'signaling-closed' && !signal.paired;
      const retry = !lonely && !(e instanceof ConnectError && e.reason === 'queue-full') && quick.canRetry();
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
  const linkJoinOf = (r: OnlineAttemptState): { profileId: string } | undefined => { const id = r.viaLink ? d.invite?.guestId() : null; return id ? { profileId: id } : undefined; };
  const countLinkJoin = (host: HandshakeHost): void => { const h = host.linkJoin(); if (h) d.invite?.record(h); };
  const newSeed = (): number => Math.floor(d.rng.next() * 0x100000000);

  /** `l` is the attempt's link now; call only while `g` is current. */
  function watch(g: OnlineAttempt, l: PeerLink): void {
    g.run(r => { r.linkAlive = true; });
    match.setLink(true); signal.forgetReady();
    l.onClose(() => g.run(r => {
      if (l !== r.link) return;
      r.linkAlive = false; match.setLink(false);
      if (isLive(o.phase) || match.holdsResult()) { match.linkLost(); void reconnect(g); d.changed(); }
      else if (o.phase === 'ended') d.changed();   // retain the match's result; the screen offers a new room
      else if (c.phase === 'connecting' || c.phase === 'found') fail(g, new HandshakeError('closed'));
    }));
  }

  /** Resolve credentials before opening signaling or starting connectPeer's timer; late responses cannot revive a cancelled attempt. */
  function withIce(g: OnlineAttempt, start: (servers: readonly IceServer[], source: 'api' | 'fallback', certificate: RTCCertificate | undefined) => Promise<PeerLink>): Promise<PeerLink> {
    const cert = d.net.certificate?.();
    const go = (servers: readonly IceServer[], source: 'api' | 'fallback'): Promise<PeerLink> => !cert ? start(servers, source, undefined)
      : cert.then(c => { if (!g.isCurrent()) throw new ConnectError('signaling-closed'); return start(servers, source, c ?? undefined); });
    if (typeof d.iceServers !== 'function') return go(d.iceServers, 'fallback');
    return d.iceServers().then(servers => {
      if (!g.isCurrent()) throw new ConnectError('signaling-closed');
      return go(servers, servers === ICE_SERVERS ? 'fallback' : 'api');
    });
  }
  /**
   * Finds the other side again in the room under the same code; nobody leaves the room for it. The socket is the one
   * that is open: a member says where it is, one outside joins again, and a dead one is replaced by a new one that joins.
   * Refuses when the session this attempt belongs to is over: the shared socket and role are the next session's then.
   */
  async function relink(g: OnlineAttempt, timeoutMs: number): Promise<PeerLink> {
    const started = d.now();
    return withIce(g, (iceServers, iceServerSource, certificate) => {
      const remaining = timeoutMs - (d.now() - started);
      if (!g.isCurrent() || remaining <= 0) throw new ConnectError('timeout');
      if (signal.state === 'dead') {
        closeSignal();
        openSignal();
      }
      // This attempt owns this socket: a late settle must never touch a later session.
      const mine = signal.current()!;
      return d.net.connectPeer({
        role: c.role!, code: c.code, signaling: mine, iceServers, iceServerSource, certificate, timeoutMs: remaining, keepSignaling: true,
        rejoin: { reuse: signal.state === 'member', peerReady: c.role === 'host' ? signal.heardReady : undefined, seat: signal.seat },
      }).finally(() => { if (!g.isCurrent()) mine.close(); });
    });
  }
  /** A new link stands: the match goes on over it (both sides `sync`), the rematch handshake listens on it. Call only while `g` is current. */
  function adopt(g: OnlineAttempt, l: PeerLink): void {
    g.run(r => {
      r.link = l; watch(g, l);
      if (c.role === 'guest') { r.inbox?.dispose(); r.inbox = bufferHello(l.channel); }
    });
    showPair(g, l);
  }
  /** A committed result may need replay after loss; the match stays ended during that bounded recovery. */
  const canRelink = (): boolean => o.phase === 'reconnecting' || (match.holdsResult() && o.reconnectSince !== null);
  /** Retries a held match or terminal result replay until the shared deadline. */
  async function reconnect(g: OnlineAttempt): Promise<void> {
    if (g.run(r => { if (r.relinking) return false; r.relinking = true; return true; }) !== true) return;
    let fulls = 0;
    try {
      while (g.isCurrent() && canRelink()) {
        match.checkDeadlines();
        const deadline = match.reconnectDeadline();
        if (!canRelink() || deadline === null || d.now() >= deadline) { d.changed(); return; }
        try {
          const l = await relink(g, deadline - d.now());
          if (!g.isCurrent()) { l.close(); return; }
          // Anyone with the room code may take the freed seat: only the peer the match began with gets the seed and the match.
          const pinned = g.run(r => r.pinned) ?? null;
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
          if (!g.isCurrent()) return;
          const pause = e instanceof ConnectError && e.reason === 'full' ? Math.min(RELINK_RETRY_MS * 2 ** fulls++, RELINK_FULL_MAX_MS) : RELINK_RETRY_MS;
          await new Promise<void>(resolve => { setTimeout(resolve, pause); });
        }
      }
    } finally { g.run(r => { r.relinking = false; }); }
  }
  /** Asked once the handshake's round trips ran: right after the channel opens ICE may still report a provisional pair. */
  function showPair(g: OnlineAttempt, l: PeerLink): void {
    void l.pairType().then(t => g.run(() => { match.conn.pairType(t); console.info(summarizeConnectSuccess(c.quick ? 'quick' : c.role ?? 'peer', t)); d.changed(); }), () => {});
  }
  /** Call only while `g` is current. */
  function begin(g: OnlineAttempt, result: HandshakeResult, side: 0 | 1, l: PeerLink): void {
    g.run(r => {
      r.report = null;
      // The handshake is over; its listener would swallow the hello of the next one.
      r.hs?.close(); r.hs = null;
      r.inbox?.clear();
    });
    match.conn.rematchAsked(false);
    quick.stopSearch(); quick.clearAccepts(); quick.clearWatchdog(); quick.clearAlternatives();
    g.run(r => { r.pinned = l.remoteFingerprint; });
    match.start({ result, side, channel: l.channel, build: d.build(), now: d.now });
    announceMatch();   // running: the server holds a lost seat from now on
    d.openMatch();
  }
  /** The host's finished handshake and its link, when the match can begin now. */
  const startable = (g: OnlineAttempt): { result: HandshakeResult; link: PeerLink; host: HandshakeHost } | null =>
    g.run(r => (r.ready && r.link && r.hs ? { result: r.ready, link: r.link, host: r.hs as HandshakeHost } : null)) ?? null;
  function connect(role: 'host' | 'guest', code: string | undefined, timeoutMs: number, g: OnlineAttempt): Promise<PeerLink> {
    g.run(r => { r.report = { started: d.now(), role, stage: 'transport', finished: false }; });
    return withIce(g, (iceServers, iceServerSource, certificate) => {
      const signaling = openSignal();
      return d.net.connectPeer({
        role, code, signaling, iceServers, iceServerSource, certificate, timeoutMs, keepSignaling: true,
        onRoom: room => g.run(() => { match.conn.roomCode(room); d.changed(); announceMatch(); }),
        card: role === 'host' ? { name: own().name, lang: getLang() } : undefined,
      });
    });
  }

  async function runHost(g: OnlineAttempt, rules: RuleInputs): Promise<void> {
    const l = await connect('host', undefined, HOST_WAIT_MS, g);
    await hostLink(g, l, rules);
  }
  async function hostLink(g: OnlineAttempt, l: PeerLink, rules: RuleInputs): Promise<void> {
    const host = g.run(r => {
      if (r.report) r.report.stage = 'handshake';
      if (quick.searching) quick.armWatchdog(g);
      r.link = l; watch(g, l);
      if (quick.searching) l.channel.onMessage(m => { if (g.run(s => l === s.link) && m.t === 'accept') { quick.acceptPeer(); tryStart(g); } });
      match.conn.connecting(); d.changed();
      const host = hostHandshake({ channel: l.channel, build: d.build(), rules, seed: newSeed(), daytime: pickDaytime(d.rng), seasons: [...(d.seasons?.() ?? [])], cosmetics: own(), now: d.now, invite: inviteOffer() });
      r.hs = host;
      return host;
    });
    if (!host) { l.close(); return; }
    const result = await host.result;
    if (!g.isCurrent()) return;
    countLinkJoin(host);
    g.run(r => { r.ready = result; });
    match.preview(result);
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
    const l = await connect('guest', code, GUEST_CONNECT_MS, g);
    await guestLink(g, l);
  }
  async function guestLink(g: OnlineAttempt, l: PeerLink): Promise<void> {
    const guest = g.run(r => {
      if (r.report) r.report.stage = 'handshake';
      if (quick.searching) quick.armWatchdog(g);
      r.link = l; watch(g, l);
      r.inbox = bufferHello(l.channel);
      const guest = guestHandshake({ channel: l.channel, build: d.build(), cosmetics: own(), linkJoin: linkJoinOf(r), ...(quick.searching ? { expectRules: QUICK_RULES } : {}) });
      r.hs = guest;
      return guest;
    });
    if (!guest) { l.close(); return; }
    const preview = await guest.preview;
    if (!g.isCurrent()) return;
    match.preview({ rules: preview.rules, cosmetics: [preview.host, own()] });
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
    s.host.start();
    begin(g, s.result, 0, s.link);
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
  function startQuickAttempt(g: OnlineAttempt): void {
    g.run(r => { r.report = { started: d.now(), role: 'quick', stage: 'transport', finished: false }; });
    quick.countTry();
    match.conn.searching();
    d.changed();
    withIce(g, (iceServers, iceServerSource, certificate) => {
      const signaling = openSignal();
      return d.net.connectPeer({
        role: 'quick', signaling, iceServers, iceServerSource, certificate, timeoutMs: GUEST_CONNECT_MS, keepSignaling: true,
        quick: {
          build: d.build(), pairedTimeoutMs: GUEST_CONNECT_MS,
          onSeat: (role, code) => g.run(() => {
            match.conn.seated(role, code);
            announceMatch();
            d.changed();
          }),
        },
      });
    }).then(l => (c.role === 'host' ? hostLink(g, l, QUICK_RULES) : guestLink(g, l))).catch(e => fail(g, e));
  }

  const api: OnlineService = {
    endPause() { match.endPause(); d.changed(); },
    dropLink() { attempts.current().run(r => r.link?.close()); },
    host(rules) {
      reset();
      const g = attempts.current();
      match.conn.hosting();
      const r: RuleInputs = { ...rules, mode: 'online', custom: { ...rules.custom } };
      match.preview({ rules: r, cosmetics: [own(), own()] });
      d.changed();
      runHost(g, r).catch(e => fail(g, e));
    },
    quick() {
      reset();
      const g = attempts.current();
      match.conn.quick(); quick.startSearch();   // the alternatives timer survives a failed try (the attempt is superseded); reset() clears it
      match.preview({ rules: QUICK_RULES, cosmetics: [own(), own()] });
      startQuickAttempt(g);
    },
    playBotWhileWaiting() {
      if (!c.quick || !quick.searching || c.phase !== 'waiting' || c.background) return;
      match.conn.background(true);
      d.startBot();
      d.changed();
    },
    join(code, fromLink = false) {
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
      s.host.start();
      begin(g, s.result, 0, s.link);
    },
    rematch() {
      const g = attempts.current();
      const l = g.run(r => (r.linkAlive ? r.link : null));
      if (!l || o.phase !== 'ended' || c.rematch.mine || c.error) return;
      match.conn.rematchAsked(true);
      match.disposeRunner();   // whichever way the match ended, the channel is the handshake's now
      profiles.get(l)?.reset();
      askRematch(g, l);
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
  function askRematch(g: OnlineAttempt, l: PeerLink): void {
    g.run(r => {
      if (c.role === 'host') {
        const host = hostHandshake({ channel: l.channel, build: d.build(), rules: o.rules, seed: newSeed(), daytime: pickDaytime(d.rng), seasons: [...(d.seasons?.() ?? [])], cosmetics: own(), now: d.now, invite: inviteOffer() });
        r.hs = host;
        // The guest answers the hello only once it asked for the rematch too, so a result means both asked.
        void host.result.then(result => {
          if (!g.isCurrent()) return;
          countLinkJoin(host);
          host.start();
          begin(g, result, 0, l);
          d.rematchStarted?.();
        }, e => g.run(() => { match.conn.rematchFailed(failureOf(e)); d.changed(); }));
      } else {
        const guest = guestHandshake({ channel: r.inbox?.channel ?? l.channel, build: d.build(), cosmetics: own(), linkJoin: linkJoinOf(r), expectRules: o.rules });
        r.hs = guest;
        void guest.preview.catch(e => g.run(() => { match.conn.rematchFailed(failureOf(e)); d.changed(); }));
        void guest.started.then(result => g.run(() => { begin(g, result, 1, l); d.rematchStarted?.(); }), () => {});
      }
    });
    d.changed();
  }
}
