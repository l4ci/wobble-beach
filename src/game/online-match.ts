import { clearMatchVariant } from './match-variant';
import { matchArena } from '../config/arenas';
import { setDaytimes } from '../data/daytime';
import { COLORS, DEFAULT_COLOR, fallbackColor, type ColorName } from '../data/colors';
import { DEPARTURE_VERIFIED, OVER_GRACE_MS, RECONNECT_MS, SCORELESS_ABANDON_MS } from '../config/net';
import type { Channel } from '../net/channel';
import type { HandshakeResult } from '../net/handshake';
import type { createLockstep } from '../net/lockstep';
import { isAfkSettle, isPauseWire, type Cosmetics, type NetMsg, type PauseReason } from '../net/protocol';
import type { createRunner } from '../net/runner';
import type { switchChannel } from '../net/switch-channel';
import { toSeats } from '../net/seats';
import { checksumMatch } from '../sim/checksum';
import { restartMatch } from '../sim/match';
import { resetMatchInPlace } from '../sim/snapshot';
import { seededRng } from '../sim/rng';
import type { InputFrame, MatchState, Side } from '../sim/types';
import type { FramePair, InputLog } from '../sim/replay';
import type { ReactionId } from '../config/reactions';
import type { Profile } from '../config/types';
import { speedFactor, type RuleInputs, type TeamRules } from '../config/rules';
import { TEAM_W } from '../config/tower';
import { TICK_HZ, W } from '../config/constants';
import { MATCH_CHECKPOINT_STRIDE, eventForWeek, type Spectators, type WeeklyEventDescriptor } from '@wobble/shared/protocol';
import { resetCamera } from './camera';
import { handleSimEvents } from './effects-bridge';
import { resetFaces } from './faces';
import { showZoom } from './hud-state';
import { isLive, matchConfig, resetMatchHud } from './match-rules';
export { isLive } from './match-rules';
import { assignOnlineSkins } from './skins';
import { onlineTeamMatch, paintTeam } from './team-match';
import { visibleFeatures } from '../profile/features';
import type { createPauseControl } from './online-control';
import type { PauseStart } from './pause-machine';
import type { sendHistory } from './online-history';
import { onlineConn, type OnlineConnOps } from './online-conn';
import { afkHolds, afkStep, type AfkEvent } from './afk-machine';
import { afkEndView, evidenceOf } from './online-terminal';
import { t } from '../i18n';
import type { OnlineReach, OnlineView } from '../config/online-view';
import type { AfkOutcome, OnlineEvent, ScoredDeparture } from './online-terminal';
import { freshOnlineMatch, type AppState, type OnlineEnd, type OnlineMatchFields, type Session } from './state';
import type { TickDeps } from './session';

/**
 * Ticks between two checksum checkpoints, the ticket's checkpoint stride; with the 2–4 tick delay a forged frame is flagged well
 * inside 60 ticks.
 */
const CHECKSUM_EVERY = MATCH_CHECKPOINT_STRIDE;
const CHECKPOINTS_KEPT = 40;
/** A peer's `sync` makes this side resend at most once per this many milliseconds; a later one waits, it is not lost. */
export const SYNC_RESEND_MS = 250;

/**
 * The factories only a running match uses: lockstep, runner, pause control, channel switch. They arrive with the game-view
 * chunk (#2088); the app installs them when it loads, before any start. The lobby and the menu work without them.
 */
export interface OnlineKit {
  createLockstep: typeof createLockstep;
  createRunner: typeof createRunner;
  createPauseControl: typeof createPauseControl;
  switchChannel: typeof switchChannel;
}
let kit: OnlineKit | null = null;
/** Installs the game-view factories; `null` takes them away again (tests). */
export function installOnlineKit(k: OnlineKit | null): void { kit = k; }

let tellHistory: typeof sendHistory | null = null;
/** The answer to a page that lost the match (#2964); it comes with the code of the way back. Without it that page gets none. */
export function installHistory(send: typeof sendHistory): void { tellHistory = send; }

const isColor = (c: string): c is ColorName => Object.prototype.hasOwnProperty.call(COLORS, c);
const firstFree = (taken: ColorName): ColorName => fallbackColor([taken]) as ColorName;

/** `[host, guest]` colours: the host keeps its own; the guest too, unless it is equal or unknown, then the first free one in `FALLBACK_ORDER`. */
export function onlineColors(c: readonly [Pick<Cosmetics, 'color'>, Pick<Cosmetics, 'color'>]): [ColorName, ColorName] {
  const host = isColor(c[0].color) ? c[0].color : DEFAULT_COLOR;
  const guest = isColor(c[1].color) && c[1].color !== host ? c[1].color : firstFree(host);
  return [host, guest];
}

/** Which profile plays on `side`: only the one on this device, the opponent's belongs to their own statistics. */
export function onlineProfileAt(s: Pick<Session, 'online' | 'profile'>, side: number): Profile | null {
  return s.online.side === side ? s.profile : null;
}

export interface OnlineStart {
  /** Server ticket decision, or the app-owned UTC decision for an unticketed match. */
  weekendFactor?: number;
  result: HandshakeResult; side: Side; channel: Channel;
  /** The build id both sides agreed on; it goes into the input log. */
  build: string;
  /** Monotonic milliseconds; pause and reconnect deadlines run on it. Default: a clock that stands still. */
  now?: () => number;
  /** Whether this device still holds its signaling seat at a reconnect timeout. */
  present?: () => boolean;
  /** Positive signaling evidence that the opponent left its seat. Unknown defaults to false. */
  peerGone?: () => boolean;
  /** The seat of the match's server ticket (#1329), when it has one. */
  verify?: OnlineVerify;
  /** Shows the match to spectators (#2895). */
  watch?: OnlineWatch;
  /** The first tick waits this long: the host's part of a common start (#2925). */
  startDelayMs?: number;
  /** Whether the leading side may run slower now (#2925); the server can switch it off, also in a running match. */
  aligned?: () => boolean;
  /** What a closed page knew of the pauses (#2964, `online-resume.ts`). */
  pauses?: PauseStart;
}

/** The part of a match both sides have confirmed, as spectators may see it. */
export interface WatchLog {
  /** Ticks that ran the sim so far; frozen ticks after the game over never count. */
  readonly ticks: number;
  /** No tick comes after these. */
  readonly ended: boolean;
  frames(from: number, to: number): FramePair[];
  /** The points now. */
  readonly score: readonly [number, number];
  /** The state checksum after `ticks` ticks, while this side still has that checkpoint. */
  sum(ticks: number): number | undefined;
}
/** Asked once per game tick and once at the end of the match, whichever way it ended. */
export interface OnlineWatch { step(log: WatchLog): void }
const watches = new WeakMap<AppState, { port: OnlineWatch; log: WatchLog & { ended: boolean } }>();

function startWatch(app: AppState, port: OnlineWatch): void {
  const o = app.session.online, { lockstep, runner, checkpoints } = o;
  watches.set(app, { port, log: { get ticks() { return runner!.stepped; }, get score() { return app.session.match.score; }, ended: false, frames: (from, to) => lockstep!.framesBetween(from, to), sum: ticks => checkpoints.get(ticks - 1) } });
}
function endWatch(app: AppState): void {
  const w = watches.get(app);
  if (!w) return;
  watches.delete(app);
  w.log.ended = true; w.port.step(w.log);
}

/**
 * What a server ticket's seat hears of the match (#1078 slice 5): every confirmed frame pair that ran the sim, in order (frozen
 * ticks after the game over never), whether the match stands (link down, paused), and once its end with the log.
 */
export interface OnlineVerify {
  confirmed(tick: number, pair: readonly [InputFrame, InputFrame]): void;
  idle(on: boolean): void;
  ended(end: { frames: InputLog['frames']; checksum: number; leaving: boolean }): void;
}
interface VerifyState { port: OnlineVerify; idle: boolean; done: boolean }
const verifies = new WeakMap<AppState, VerifyState>();

/** The match stands while it is live but not playing: no frames flow, so the seat keeps its presence by status reads. */
function syncVerifyIdle(app: AppState): void {
  const v = verifies.get(app), o = app.session.online;
  if (!v || v.done) return;
  const idle = o.phase !== 'playing' || !o.control?.playing;
  if (idle !== v.idle) { v.idle = idle; v.port.idle(idle); }
}

/** The match is over for everyone who follows it: spectators get their last ticks, the seat its log once: the frames of the ticks that ran the sim, the checksum of the confirmed state after them. */
function endVerify(app: AppState, leaving: boolean): void {
  endWatch(app);
  const v = verifies.get(app), o = app.session.online;
  if (!v || v.done) return;
  v.done = true;
  let frames: InputLog['frames'] = [];
  try { if (o.lockstep && o.runner) frames = o.lockstep.framesThrough(o.runner.stepped); } catch { frames = []; }
  v.port.ended({ frames, checksum: checksumMatch(app.session.match), leaving });
}

/** The rating outcome of a seat's ticket (#1424); a seat of an earlier match (a new one started since) is ignored. True when it landed. */
function rateOnline(app: AppState, port: OnlineVerify, rating: NonNullable<OnlineView['rating']>): boolean {
  if (verifies.get(app)?.port !== port) return false;
  app.session.online.rating = rating;
  return true;
}

/** This side has paused (menu or lost focus): the single definition of "the player is paused". Settings and routing add their own conditions on top (e.g. a locked control, the match phase). */
export const isPaused = (o: Pick<Session['online'], 'pauseLocal'>): boolean => o.pauseLocal !== null;

const END_MESSAGES: Partial<Record<OnlineEnd, () => string>> = {
  afk: () => t('online.msg.afkNone'),
  abandoned: () => t('online.msg.abandoned'),
  disconnected: () => t('online.msg.disconnected'),
  left: () => t('online.msg.left'),
};

/**
 * Two against two (#3000): an early end has no winner, whoever caused it. With both people on one side a win would go to the
 * bots, and the player who stays did nothing for one either.
 */
const TEAM_END_MESSAGES: Partial<Record<OnlineEnd, () => string>> = {
  afk: () => t('team.online.afk'), left: () => t('team.online.left'), peerGaveUp: () => t('team.online.left'), gaveUp: () => t('team.online.gaveUp'),
  forfeit: () => t('online.msg.abandoned'), scoreless: () => t('online.msg.abandoned'), simultaneous: () => t('online.msg.abandoned'),
};
const withoutWinner = ({ id, evidence }: AfkOutcome): AfkOutcome => ({ kind: 'unscored', id, reason: 'untouched', evidence });

/** Nobody is paused and the link is not lost: the one reset of the pause and reconnect fields. */
function clearPause(o: Session['online']): void {
  o.pauseLocal = null; o.pauseRemote = null; o.pauseSince = null; o.reconnectSince = null;
}

/** The one writer of `connectionAlive`: the transport link is open. */
function setLink(o: Session['online'], alive: boolean): void { o.connectionAlive = alive; }
/** Tells the peer where this side is (`sync`), so it sends what this side lacks. */
function sendSync(o: Session['online']): void {
  if (o.runner) o.channel?.send({ t: 'sync', match: o.seed, next: o.runner.ticks, remoteNext: o.lockstep!.remoteNext, verified: o.runner.verifiedThrough });
}

/** Derives the phase from who is paused and whether the link is there. */
function refreshPhase(o: Session['online']): void {
  if (!isLive(o.phase)) return;
  if (!o.pauseLocal && !o.pauseRemote) o.pauseSince = null;
  o.phase = o.reconnectSince !== null ? 'reconnecting' : o.pauseLocal ? 'paused-local' : o.pauseRemote ? 'paused-remote' : 'playing';
}

/**
 * The one transition to `ended`, for every reason. The held game-over events are dropped, so nothing is recorded:
 * a settled `over` takes them before it ends the match.
 */
function endOnline(o: Session['online'], reason: OnlineEnd, message = END_MESSAGES[reason]?.() ?? ''): void {
  if (!isLive(o.phase)) return;
  o.onEnd?.();
  o.phase = 'ended'; o.endReason = reason; o.message = (o.team && TEAM_END_MESSAGES[reason]?.()) || message; o.held = [];
  if (reason !== 'afk') { o.terminal.cancelAfk(); afkDispatch(o, { t: 'abort' }); }
  clearPause(o);
}

/** This side pauses (menu or lost focus): it stops sampling, the other side waits in the lockstep and shows why. */
function pauseOnline(app: AppState, reason: PauseReason): void {
  const o = app.session.online;
  if (!isLive(o.phase) || isPaused(o) || o.control?.locked) return;
  o.pauseLocal = reason;
  o.pauseSince ??= o.now();
  o.control?.change(reason);
  refreshPhase(o);
}
function resumeOnline(app: AppState): void {
  const o = app.session.online;
  if (!isLive(o.phase) || !isPaused(o) || o.control?.locked) return;
  o.pauseLocal = null;
  o.control?.change(null);
  refreshPhase(o);
}

/**
 * An ended match whose result a peer may still lack keeps its transport for replay: a pause result or committed AFK outcome,
 * or a settled `over` for `OVER_GRACE_MS` (the peer may not have this side's final checkpoint yet; the lockstep, though its
 * runner is disposed, still holds it for a `sync`).
 */
function holdsResult(o: Session['online']): boolean {
  if (o.phase !== 'ended') return false;
  if (o.control?.result || o.terminal.outcome) return true;
  return o.endReason === 'over' && o.settledAt !== null && !o.peerSettled && (o.reconnectSince !== null || o.now() - o.settledAt < OVER_GRACE_MS);
}

/**
 * An ambiguous link loss freezes attributed pause time and opens the reconnect window. An unranked confirmed-scoreless pause
 * has the short one: it ends without a result either way. A ranked 0:0 departure can count (#1332), so it waits as long as a
 * match with a score (#1410).
 */
function linkLost(app: AppState): void {
  const o = app.session.online;
  if (!isLive(o.phase) && !holdsResult(o)) return;
  if (o.reconnectSince !== null) { setLink(o, false); o.control?.disconnect(); return; }
  o.goneSince = o.phase === 'playing' ? Math.min(o.heardAt, o.now()) : o.now();
  o.reconnectWindow = o.endReason === 'over' ? OVER_GRACE_MS : o.control?.confirmedScoreless && !o.conn.policy.scorelessDepartureCounts ? SCORELESS_ABANDON_MS : RECONNECT_MS;
  o.reconnectSince = o.now(); o.reconnectLeft = Math.ceil(o.reconnectWindow / 1000);
  setLink(o, false); o.control?.disconnect();
  refreshPhase(o);
}
/**
 * Absolute local deadline, shared by the game tick and transport retry loop. A side that is away gets what its closed pages left of
 * the window (#2964), so closing the page again and again gives no extra time; the other side's losses of the link do not count there.
 */
function reconnectDeadline(app: AppState): number | null {
  const o = app.session.online;
  if (o.reconnectSince === null) return null;
  const gone = !o.present() ? o.side : o.peerGone() ? 1 - o.side : null;
  return o.reconnectSince + o.reconnectWindow - (gone === null || o.returned || o.endReason === 'over' ? 0 : Math.min(o.away[gone]!, o.reconnectWindow));
}
/**
 * A new link stands: from now on the runner talks over it. Both sides say where they are (`sync`) and, on hearing it,
 * send what the other lacks; the old link may have lost frames and checkpoints, and the channel must not lose any.
 */
function linkRestored(app: AppState, channel: Channel): void {
  const o = app.session.online;
  if (o.reconnectSince === null || !o.channel || !o.runner) return;
  if (o.phase !== 'reconnecting' && !holdsResult(o)) return;
  checkDeadlines(app);
  if (o.reconnectSince === null) return;
  o.returning = false;
  o.channel.swap(channel); o.runner.relinked(); setLink(o, true);
  o.control?.reconnect();
  if (o.endReason === 'over') o.channel.send({ t: 'settled', match: o.seed });
  sendSync(o);
}

function receive(app: AppState, msg: NetMsg): void {
  const o = app.session.online;
  const deadline = reconnectDeadline(app);
  o.heardAt = o.now();
  if (deadline !== null && o.heardAt >= deadline) checkDeadlines(app);
  if (msg.t === 'settled') {   // also after this side settled, and before: it only says the peer needs nothing more from us
    if (msg.match === o.seed && (isLive(o.phase) || o.phase === 'ended')) o.peerSettled = true;
    return;
  }
  if (!isLive(o.phase) && !(o.phase === 'ended' && ((o.control?.result && msg.t === 'pause-sync') || (o.terminal.outcome && msg.t.startsWith('afk-')) || (msg.t === 'sync' && holdsResult(o))))) return;
  if (msg.t === 'afk-state' || isAfkSettle(msg)) {
    const r = o.runner;
    afkDispatch(o, { t: 'wire', msg, now: o.now(), live: isLive(o.phase), runner: r ? { ticks: r.ticks, confirmed: r.confirmedTicks, maxPrediction: r.netStats().maxPredictionTicks } : null });
    return;
  }
  if (isPauseWire(msg)) { o.control?.receive(msg); return; }
  switch (msg.t) {
    case 'react':
      // Cosmetic and out of band: a stale match is dropped; the receiver runs its own gate, so a flooding peer shows at most what the gate allows.
      if (msg.match === o.seed && !o.team && visibleFeatures(app.session).reactions) app.session.reactions.send((1 - o.side) as Side, msg.id, o.now());
      break;
    case 'leave':
      if (msg.match !== o.seed) break;
      finishDeparture(app, 'left', 'quit');
      break;
    case 'giveUp':
      // The sender loses; this side ends as the departure's winner. Only a live match takes it: after any end it is stale.
      if (msg.match !== o.seed) break;
      finishDeparture(app, 'peerGaveUp', 'quit');
      break;
    case 'sync': {
      if (msg.match !== o.seed || !o.lockstep) break;
      if (msg.next === 0) {   // the page of the other side lost the match: it gets the inputs, once per link
        if (!o.returning && o.channel) { o.returning = true; tellHistory?.(o.channel, o.lockstep, o.seed); }
        if (o.lockstep.verifiedThrough >= 0) break;   // else it may as well be a page that has not run a tick yet
      }
      // Frames the peer verified it has run, it does not need again, whatever its `remoteNext` says.
      const checkpointsFrom = msg.verified + 1;
      o.syncPending = { from: Math.max(msg.remoteNext, checkpointsFrom - o.delay, 0), checkpointsFrom };
      serveSync(app);
      break;
    }
    default: break;
  }
}

/** Answers the waiting `sync`, at most once per `SYNC_RESEND_MS`: a peer repeating it cannot make this side resend its history at its rate. */
function serveSync(app: AppState): void {
  const o = app.session.online, want = o.syncPending, now = o.now();
  if (!want || !o.lockstep || now - o.syncAt < SYNC_RESEND_MS) return;
  o.syncPending = null; o.syncAt = now;
  o.lockstep.resendFrom(want.from, want.checkpointsFrom);
  o.runner?.flush();
}

/** Feeds one event to the AFK machine (`afk-machine.ts`) and runs its effects in order; the only writer of `afkProtocol`. */
function afkDispatch(o: Session['online'], event: AfkEvent): void {
  const next = afkStep(o.afkProtocol, event, { side: o.side, match: o.seed, delay: o.delay, terminal: o.terminal });
  o.afkProtocol = next.state;
  for (const fx of next.effects) {
    switch (fx.k) {
      case 'send': o.channel?.send(fx.msg); break;
      case 'begin': o.terminal.beginAfk(fx.epoch); break;
      case 'cancel': o.terminal.cancelAfk(); break;
      case 'commit': {   // both peers agreed: the match ends here, and a scored one reaches the rewards seam once (`tick`)
        const out = o.team ? withoutWinner(fx.outcome) : fx.outcome;
        if (!o.terminal.commitAfk(fx.epoch, out)) break;
        o.afkEnd = afkEndView(out);
        endOnline(o, 'afk', out.kind === 'scored' ? t('online.msg.afkWin', { name: o.cosmetics[out.winner].name }) : t(out.reason === 'untouched' ? 'online.msg.afkNone' : 'online.msg.afkTie'));
        break;
      }
      case 'desync': endOnline(o, 'desync', t('online.msg.desync', { tick: fx.tick })); break;
      case 'view': o.afk = fx.afk; break;
    }
  }
}

/** Moves the inactivity clocks and the settlement; only a running, unpaused, connected match counts. */
function tickAfk(app: AppState): void {
  const o = app.session.online, r = o.runner;
  afkDispatch(o, {
    t: 'tick', now: o.now(), live: isLive(o.phase), playing: o.phase === 'playing', unpaused: !!o.control?.playing, offline: o.reconnectSince !== null,
    matchOver: app.session.match.phase === 'over', naturalPending: o.settleAt !== null,
    runner: r ? { ticks: r.ticks, confirmed: r.confirmedTicks } : null, evidence: () => evidenceOf(app.session.match),
  });
}

/** Judges the pause and reconnect deadlines against `now()`; called every tick, also while nothing else runs. */
function checkDeadlines(app: AppState): void {
  const o = app.session.online, now = o.now();
  o.control?.tick();
  tickAfk(app);
  const deadline = reconnectDeadline(app);
  if (deadline !== null) {
    const left = deadline - now;
    if (left <= 0) {
      if (o.phase === 'ended') { o.reconnectSince = null; o.control?.disconnect(); }
      else if (!o.present()) finishDeparture(app, 'disconnected', 'silent', (1 - o.side) as Side);
      else if (o.peerGone()) finishDeparture(app, 'disconnected', 'silent');
      else {   // P2P-only failure with both seats present identifies no leaver
        confirmBuffered(o);
        if (isLive(o.phase) && !settleOver(app)) endOnline(o, 'disconnected');
      }
    } else o.reconnectLeft = Math.ceil(left / 1000);
    return;
  }
}

/**
 * Whether a departure now counts as the leaver's loss: once a point was played, and in a ranked match also at 0:0 once the
 * server holds a mutual state and rates it (R5; #1332, D1 on #88). How the seat left decides which link the server has from
 * the leaver: a `quit` (menu leave, or a received `leave`) uploads its final checkpoint, which links the first stride; a
 * `silent` leaver (closed tab, lost network) has sent only its periodic checkpoints, the first one after tick 119. Both seats
 * ran a tick once `verifiedThrough` (a tick index) reached it, so the leaver could commit that link.
 */
export function departureCounts(o: Session['online'], match: MatchState, how: 'quit' | 'silent'): boolean {
  if (o.team) return false;
  const e = evidenceOf(match);
  if (e.score.some(n => n > 0) || e.sets.some(n => n > 0) || e.setScores.some(p => p.some(n => n > 0))) return true;
  return o.conn.policy.scorelessDepartureCounts && (o.runner?.verifiedThrough ?? -1) >= DEPARTURE_VERIFIED[how];
}

/** The departure `winner` gets when the other seat leaves now, or null when it does not count. Its id (`<seed>:departure`) is the receipt. */
function departureOf(o: Session['online'], match: MatchState, how: 'quit' | 'silent', winner: Side): ScoredDeparture | null {
  return departureCounts(o, match, how) ? { kind: 'departure', id: `${o.seed}:departure`, winner, evidence: evidenceOf(match) } : null;
}

/**
 * Confirms the inputs of both sides that are already here before a live match is judged for its end (#2775): a burst can bring
 * the deciding inputs and the `leave` between two ticks. A pause or a lost link does not hold them, since the leaver may have run
 * them before; the agreed AFK cutoff does, as on the other side. The match must end right after.
 */
function confirmBuffered(o: Session['online']): void {
  if (isLive(o.phase) && o.tickDeps) o.runner?.confirmBuffered(() => afkHolds(o.afkProtocol, o.runner!.confirmedTicks));
}

/** The scored departure this side's own quit counts as (the other side wins), or null: no live match, nothing to count yet, or a finished match (`leave` settles its court result). Confirms the buffered inputs, so call it only when the leave follows. */
export function quitDeparture(s: Pick<Session, 'online' | 'match'>): ScoredDeparture | null {
  const o = s.online;
  confirmBuffered(o);
  return isLive(o.phase) && !o.held.length ? departureOf(o, s.match, 'quit', o.side === 0 ? 1 : 0) : null;
}

/**
 * Settles the held game over with its court winner: at the verified checkpoint (`tick`), or earlier when a departure or a link
 * that stays lost means that checkpoint may never come. A finished match comes before every departure (#2707). False, and
 * nothing done, when no confirmed game over is held.
 */
function settleOver(app: AppState): boolean {
  const o = app.session.online, held = o.held;   // filled by the deciding confirmed tick, emptied by every end
  if (!held.length) return false;
  o.terminal.settle('over');
  endOnline(o, 'over'); o.settledAt = o.now();
  o.channel?.send({ t: 'settled', match: o.seed });
  handleSimEvents(held, o.tickDeps!.sinks);   // set by the tick that confirmed the game over
  return true;
}

/** Departure uses the local confirmed score, never a peer's reported score or a prediction. A finished match settles its result instead. */
function finishDeparture(app: AppState, reason: 'left' | 'disconnected' | 'peerGaveUp' | 'gaveUp', how: 'quit' | 'silent', winner = app.session.online.side): void {
  const { online: o, match } = app.session;
  confirmBuffered(o);   // may itself end the match, as a desync
  if (!isLive(o.phase) || settleOver(app)) return;
  const departure = departureOf(o, match, how, winner as Side);
  if (departure && o.terminal.settle('departure')) {
    o.departure = departure;
    o.departureEnd = { winner: departure.winner, sets: departure.evidence.sets, score: departure.evidence.score };
  }
  endOnline(o, reason);
}

/** The active player may end an opponent's exhausted pause; agreement precedes persistence. */
function endForPause(app: AppState): void {
  const o = app.session.online;
  if (isLive(o.phase) && o.reconnectSince === null) o.control?.requestEnd();
}

/**
 * Starts the lockstep match of a finished handshake. Rules, seed, colours, skins, names and ball style all come from
 * `result`, nothing from the local settings or `mathRng`, so both sides build the same sim and show each other's looks.
 */
function startOnline(app: AppState, { result, side, channel, build, now = () => 0, present = () => true, peerGone = () => false, verify, watch, weekendFactor = 1, startDelayMs, aligned, pauses }: OnlineStart): void {
  // Before any write: without the code the start fails whole, and the attempt ends through the caller's failure path.
  if (!kit) throw new Error('The game view has not loaded: an online match cannot start');
  const { createLockstep, createRunner, createPauseControl, switchChannel } = kit;
  const s = app.session, o = s.online;
  endVerify(app, false);
  if (verify) verifies.set(app, { port: verify, idle: false, done: false }); else verifies.delete(app);
  o.runner?.dispose(); o.stopControl?.();
  if (s.mode !== 'online') o.prevMode = s.mode;
  if (s.matchVariant?.kind === 'playtest' && s.matchVariant.trial) clearMatchVariant(s);   // a trial (#3065) ends here: the next bot match must not play its numbers
  if (s.matchVariant?.kind === 'run') clearMatchVariant(s);   // the match of a Bonus Run ends unplayed and stays due (#2976); left here, the online result would count for the run
  s.mode = 'online';
  s.resumedRules = null; s.resumedSeasons = null;   // the local match that went on after a reload is over (#2407)
  o.side = side;
  o.rules = { ...result.rules, mode: 'online', custom: { ...result.rules.custom } };
  o.playlist = result.playlist ? eventForWeek(result.playlist.weekId) : null;
  o.cosmetics = [structuredClone(result.cosmetics[0]), structuredClone(result.cosmetics[1])];
  const rng = seededRng(result.seed), line = switchChannel(channel);
  const lockstep = createLockstep({ side, delay: result.delay, checksumEvery: CHECKSUM_EVERY, moves: result.rules.moves !== undefined });
  // Every per-match field starts from its one definition; only the handshake's values differ from it.
  Object.assign(o, freshOnlineMatch(), {
    phase: 'playing', rng, now, present, peerGone, channel: line, lockstep,
    delay: result.delay, seed: result.seed, build, daytime: result.daytime, seasons: [...result.seasons],
  } satisfies Partial<OnlineMatchFields>);
  s.arena = matchArena(o.rules.custom, result.seed);
  s.setDaytimes = setDaytimes(o.rules, result.seed, () => result.daytime);
  s.daytime = s.setDaytimes[0]!;
  setLink(o, true);
  o.control = createPauseControl({
    side, match: result.seed, now,
    pauses,
    reconnected: () => {
      if (o.returning) o.away[1 - side]! += now() - o.goneSince;
      o.returning = false; o.returned = false;
      o.reconnectSince = null; refreshPhase(o);
      // The peer's control sync proves its new listener exists; repeat the frame-gap request now.
      sendSync(o);
    },
    hasPoint: () => s.match.score.some(n => n > 0) || s.match.sets.some(n => n > 0) || s.match.setScores.some(score => score.some(n => n > 0)),
    countsDown: () => s.match.phase !== 'countdown',
    send: msg => o.channel?.send(msg),
    changed: reasons => {
      o.pauseRemote = reasons[1 - side]!;
      if (o.pauseRemote || o.pauseLocal) o.pauseSince ??= now();
      refreshPhase(o);
    },
    ended: result => {
      if (!o.terminal.settle('pause')) return;   // an agreed AFK end is final
      afkDispatch(o, { t: 'abort' });
      o.forfeitWinner = o.team ? null : result.winner;
      endOnline(o, result.reason, result.winner === null ? t(`online.msg.${result.reason === 'scoreless' ? 'scoreless' : 'simultaneous'}`) : t('online.msg.forfeit', { name: o.cosmetics[result.winner].name }));
    },
  });
  o.stopControl = line.onMessage(msg => receive(app, msg));

  resetMatchHud(app);
  const colors = onlineColors(o.cosmetics);
  const team = o.rules.team ? onlineTeamMatch(o.rules.team, colors, o.cosmetics, t('menu.setup.bot')) : null, seats = o.rules.team?.online?.seats;
  o.team = team;
  if (team) for (const i of [0, 1] as const) colors[i] = team.looks![i].color;
  for (const i of [0, 1] as const) { s.resolvedColor[i] = colors[i]; [s.match.blobs[i].color, s.match.blobs[i].light] = COLORS[colors[i]]; }
  resetFaces(s.faces); resetFaces(s.mateFaces); resetCamera(s.camera);
  const cfg = matchConfig(app);
  resetMatchInPlace(s.match);
  restartMatch(s.match, cfg, rng);
  paintTeam(s);
  s.matchIdentity++;
  s.weekendFactor = weekendFactor;
  assignOnlineSkins(app);
  // Both sides come from the handshake snapshot in canonical [host, guest] order; the remote claim is never replaced by local data.
  s.playerLevels = [o.cosmetics[0].level, o.cosmetics[1].level];
  s.playerCountries = [o.cosmetics[0].country, o.cosmetics[1].country];
  s.lastAwards = [null, null]; s.giveUp = null;   // the online board must not read the give-up of a local match before it (#2410)
  // A side with two people serves with the ball of the host, one with only bots with that of the other side.
  const ballOf = (side: number) => o.cosmetics[seats ? Math.max(0, seats.findIndex(p => (p & 1) === side)) as 0 | 1 : side as Side].ball;
  s.ballBySide = [ballOf(0), ballOf(1)];
  showZoom(s.hud, '3', '#ffffff');

  o.runner = createRunner({
    match: s.match, cfg, rng, channel: line,
    lockstep, now, ...(seats ? { toPlaces: toSeats(seats) } : {}), matchId: result.seed, maxPredictionTicks: result.maxPredictionTicks,
    tickMs: 1000 / TICK_HZ / speedFactor(o.rules), startDelayMs, aligned,
    held: () => o.phase !== 'playing' || !o.control?.playing || afkHolds(o.afkProtocol, o.runner?.confirmedTicks ?? null),
    sampleLocal: () => { const f = o.tickDeps!.controls()[0]; return team && f.dragX !== null ? { ...f, dragX: Math.round(f.dragX * TEAM_W / W) } : f; },   // `tickDeps` set by `tick` before every runner tick; a pointer is on the usual court, the match on the wide one
    onInputs: (tick, inputs) => {
      afkDispatch(o, { t: 'inputs', tick, pair: inputs });
      // The ticket's chain takes the ticks that ran the sim: a frozen tick after the game over is no part of the log.
      const v = verifies.get(app);
      if (v && !v.done && o.runner && o.runner.stepped === tick + 1) v.port.confirmed(tick, inputs);
    },
    onEvents: (events, tick) => {
      if ((tick + 1) % CHECKSUM_EVERY === 0) {
        o.checkpoints.set(tick, checksumMatch(s.match));
        o.checkpoints.delete(tick - CHECKSUM_EVERY * CHECKPOINTS_KEPT);
      }
      // The result counts only once the checkpoint after the deciding tick agrees on both sides (`tickOnline`), so the
      // game-over event waits: it records the statistics.
      if (events.some(e => e.kind === 'gameOver')) {
        const t = tick;
        o.settleAt = Math.ceil((t + 1) / CHECKSUM_EVERY) * CHECKSUM_EVERY - 1;
      }
      o.held.push(...events.filter(e => e.kind === 'gameOver'));
      if (o.tickDeps) handleSimEvents(events.filter(e => e.kind !== 'gameOver'), o.tickDeps.sinks);   // none before the first tick: a page that takes the match up again has shown its past before
    },
    onDesync: tick => {
      endOnline(o, 'desync', t('online.msg.desync', { tick }));   // a late checksum after the result was settled is no news: not live
    },
  });
  if (watch) startWatch(app, watch);
}

/** Back to the local game: stops listening, restores the mode from before. The channel is the caller's to close. */
function leaveOnline(app: AppState): void {
  const s = app.session, o = s.online;
  confirmBuffered(o);
  const live = isLive(o.phase), finished = settleOver(app);
  endVerify(app, live && !finished);   // giving up mid-match: the seat uploads its log and then stays silent
  if (live) o.channel?.send({ t: 'leave', match: o.seed });   // giving up: the other side settles its own profile
  o.runner?.dispose(); o.stopControl?.();
  Object.assign(o, freshOnlineMatch());   // nothing of the match survives it: phase idle, no link, no result
  if (s.mode === 'online') { s.mode = o.prevMode; s.arena = undefined; s.daytime = 'noon'; s.setDaytimes = ['noon']; }   // the host's sky ends with the match: back to the menu look
}

/**
 * Gives up (#2412): this side loses and ends the match as the departure the other side's `leave` would make, but keeps the link
 * for the end screen and the rematch. The seat uploads its log and then stays silent on the ticket (rule R5 closes it as for a
 * quit); the message goes after that, and a lost one leaves the other side to its link-loss path. False, and nothing done, when no
 * match is live or the link is down (reconnecting): the message would be lost, so the caller leaves instead and the other side
 * hears the departure as for any leave.
 */
function giveUpOnline(app: AppState): boolean {
  const o = app.session.online;
  if (!isLive(o.phase) || !o.connectionAlive) return false;
  confirmBuffered(o);
  if (!isLive(o.phase)) return true;   // the buffered inputs ended it as a desync: the end screen shows that
  endVerify(app, !o.held.length);   // a finished match is no departure: its seat keeps asking for the result
  o.channel?.send({ t: 'giveUp', match: o.seed });
  finishDeparture(app, 'gaveUp', 'quit', (1 - o.side) as Side);
  return true;
}

/** The tick's end events (`OnlineEvent`). The caller must consume them: they are latched and never returned again. */
export type { OnlineEvent };

/**
 * Online tick: admit at most one presentation tick; confirmation can consume up to nine stored actual pairs.
 * `controls()` runs only for a newly admitted sample, never for confirmation or preview rebuilds. Only `[0]` is ours.
 */
function tick(app: AppState, deps: TickDeps): OnlineEvent[] {
  const { online: o } = app.session;
  const events: OnlineEvent[] = [];
  const consume = (): void => {
    if (o.departure) { const outcome = o.departure; o.departure = null; events.push({ kind: 'departure', outcome }); }
    if (o.phase === 'ended' && o.forfeitWinner !== null && !o.forfeitRecorded) {
      o.forfeitRecorded = true; events.push({ kind: 'forfeit', winner: o.forfeitWinner });
    }
    const afk = o.terminal.takeScored();   // once per match: the rewards seam for a scored AFK end
    if (afk) events.push({ kind: 'afk', outcome: afk });
  };
  if (o.phase === 'ended') {
    if (o.reconnectSince !== null) checkDeadlines(app);   // replay a committed terminal without restarting its runner
    endVerify(app, false);
    consume(); o.runner?.dispose(); return events;
  }   // a desync can arrive between two ticks; the channel belongs to the rematch handshake
  if (!isLive(o.phase) || !o.runner) return events;   // idle: nothing to run
  checkDeadlines(app);   // judged here, so a tab that was hidden (no rAF) finds its pause or reconnect deadline over at the next tick
  if (!isLive(o.phase)) { endVerify(app, false); consume(); o.runner.dispose(); return events; }   // a deadline just ended the match
  serveSync(app);
  o.tickDeps = deps;
  o.runner.tick();   // holds itself while paused or reconnecting
  const watch = watches.get(app);
  watch?.port.step(watch.log);
  // Over is not the end: until the checkpoint after the deciding tick agrees on both sides the runner keeps trading
  // frames and checksums (sim frozen), so a forged frame up to the last tick still ends in a desync, nothing recorded.
  // A desync reported by this very tick (a mismatching later checkpoint) has already ended the session: not 'over'.
  if (o.phase === 'playing' && o.settleAt !== null && o.runner.verifiedThrough >= o.settleAt) settleOver(app);
  // Ended (result settled or desync): both sides have each other's last frames and checksums, and the channel is the
  // rematch handshake's from now on, so the runner must not swallow its messages.
  if (!isLive(o.phase)) { endVerify(app, false); o.runner.dispose(); }
  else syncVerifyIdle(app);
  return events;
}

/**
 * The read path for code that holds the session but not the `OnlineMatch`: the same value as `view()`. Outside `game/`
 * and `app/online*`, a raw `S.online` read is an exception listed in `tests/unit/architecture/online-reads.test.ts`.
 */
export const onlineView = (s: Pick<Session, 'online'>): OnlineView => s.online;

/** Serializable integration evidence; the runner and mutable online state stay inside their game owner. */
export function onlineMatchEvidence(s: Pick<Session, 'online' | 'match'>) {
  const online = s.online;
  return { phase: online.phase, side: online.side, seed: online.seed, ticks: online.runner?.ticks ?? 0,
    matchPhase: s.match.phase, rated: online.conn.policy.rated, rules: structuredClone(online.rules) };
}

/** The one module that writes online match state. Everything else reads `view()` (or `onlineView`, `matchLiveness`) and calls these. */
export interface OnlineMatch {
  /** The live state as the deep-readonly view the screens read (live, not a copy); the pause figures are derived from the control on every read. */
  view(): OnlineView;
  /** The only writer of `S.online.reach`: whether the online server can be reached, as the client last saw it. */
  setReach(r: OnlineReach): void;
  /** The only writer of `S.online.conn`: the way to the other side, before and after a match. */
  readonly conn: OnlineConnOps;
  start(o: OnlineStart): void;
  /** The rating step a ranked ticket's seat learned (#1424); only the seat of the running or last match lands (returns true). */
  rate(seat: OnlineVerify, rating: NonNullable<OnlineView['rating']>): boolean;
  /** One game tick: judges the deadlines, runs the runner, settles the result. Returns what the rewards seam must record; the events are latched (once per match), so dropping them loses the reward. */
  tick(deps: TickDeps): OnlineEvent[];
  /** Speed of the tick clock while a match plays: 1, or a little less while this side leads the other (#2925). */
  pace(): number;
  /** A control message from the other side (pause, resume, leave, sync, AFK). The channel feeds it from `start` on. */
  receive(msg: NetMsg): void;
  /** Tells the opponent about a local reaction that passed the gate. */
  react(id: ReactionId): void;
  pause(reason: PauseReason): void;
  resume(): void;
  /** The active player ends an opponent's exhausted pause. */
  endPause(): void;
  /** Leaves: settles a finished match that still waits for its checkpoint, tells the other side (`leave`), goes idle, stops listening; the channel is the caller's to close. */
  leave(): void;
  /** Gives up (#2412): ends this match as a loss on both sides and keeps the link. False when no match is live. */
  giveUp(): boolean;
  /** The transport link opens or closes. A close during a match is `linkLost`. */
  setLink(alive: boolean): void;
  linkLost(): void;
  linkRestored(channel: Channel): void;
  /** Absolute local deadline of the reconnect window, null while there is a link. */
  reconnectDeadline(): number | null;
  /** Judges the pause and reconnect deadlines against the injected clock. */
  checkDeadlines(): void;
  /** An ended match whose result a peer may still lack keeps its transport. */
  holdsResult(): boolean;
  /** Stops the runner's line to the other side, whichever way the match ended: the channel is the rematch handshake's now. */
  disposeRunner(): void;
  /** Before the match starts: what the status screen shows of the found opponent. */
  /** The line-up of a room for two against two changed (#3000). */
  lineUp(team: TeamRules): void;
  preview(result: { rules: RuleInputs; cosmetics: readonly [Cosmetics, Cosmetics]; playlist?: WeeklyEventDescriptor | null; spectators?: Spectators }): void;
  /** The server named the room's playlist while connecting; a live match keeps the playlist it began with. */
  learnPlaylist(event: WeeklyEventDescriptor | null): void;
}

const matches = new WeakMap<AppState, OnlineMatch>();
export function onlineMatch(app: AppState): OnlineMatch {
  let m = matches.get(app);
  if (!m) {
    m = {
      view: () => onlineView(app.session),
      setReach: r => { app.session.online.reach = r; },
      conn: onlineConn(app),
      start: opts => startOnline(app, opts),
      rate: (seat, rating) => rateOnline(app, seat, rating),
      tick: deps => tick(app, deps),
      pace: () => { const o = app.session.online; return o.phase === 'playing' ? o.runner?.pace() ?? 1 : 1; },
      receive: msg => receive(app, msg),
      react: id => { const o = app.session.online; if (o.phase === 'playing') o.channel?.send({ t: 'react', match: o.seed, id }); },
      pause: reason => pauseOnline(app, reason),
      resume: () => resumeOnline(app),
      endPause: () => endForPause(app),
      leave: () => leaveOnline(app),
      giveUp: () => giveUpOnline(app),
      setLink: alive => setLink(app.session.online, alive),
      linkLost: () => linkLost(app),
      linkRestored: channel => linkRestored(app, channel),
      reconnectDeadline: () => reconnectDeadline(app),
      checkDeadlines: () => checkDeadlines(app),
      holdsResult: () => holdsResult(app.session.online),
      disposeRunner: () => app.session.online.runner?.dispose(),
      preview: result => {
        const o = app.session.online;
        o.rules = { ...result.rules, custom: { ...result.rules.custom } };
        o.playlist = result.playlist ?? null;
        o.spectators = result.spectators;
        o.cosmetics = [structuredClone(result.cosmetics[0]), structuredClone(result.cosmetics[1])];
      },
      lineUp: team => { const o = app.session.online; if (!isLive(o.phase)) o.rules = { ...o.rules, team }; },
      learnPlaylist: event => { const o = app.session.online; if (!isLive(o.phase)) o.playlist = event; },
    };
    matches.set(app, m);
  }
  return m;
}
