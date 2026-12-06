import { COLORS, DEFAULT_COLOR, fallbackColor, type ColorName } from '../data/colors';
import { DEPARTURE_VERIFIED, OVER_GRACE_MS, PEER_CLOCK_SLACK_MS, RECONNECT_MS, SCORELESS_ABANDON_MS } from '../config/net';
import type { Channel } from '../net/channel';
import type { HandshakeResult } from '../net/handshake';
import { createLockstep } from '../net/lockstep';
import { AFK_WIRE_VERSION, isAfkSettle, isPauseWire, type AfkEvidence, type AfkSettleWire, type Cosmetics, type NetMsg, type PauseReason } from '../net/protocol';
import { createRunner } from '../net/runner';
import { switchChannel } from '../net/switch-channel';
import { checksumMatch } from '../sim/checksum';
import { newMatchState, restartMatch } from '../sim/match';
import { seededRng } from '../sim/rng';
import type { InputFrame, MatchState, Side } from '../sim/types';
import type { InputLog } from '../sim/replay';
import type { ReactionId } from '../config/reactions';
import type { Profile } from '../config/types';
import type { RuleInputs } from '../config/rules';
import { MATCH_CHECKPOINT_STRIDE, eventForWeek, type WeeklyEventDescriptor } from '@wobble/shared/protocol';
import { resetCamera } from './camera';
import { handleSimEvents } from './effects-bridge';
import { resetFaces } from './faces';
import { showZoom } from './hud-state';
import { applyCustomRules, isLive, matchConfig, resetMatchHud } from './match-rules';
export { isLive } from './match-rules';
import { assignOnlineSkins } from './skins';
import { visibleFeatures } from '../profile/features';
import { createPauseControl } from './online-control';
import { onlineConn, type OnlineConnOps } from './online-conn';
import { AFK_CUTOFF_MARGIN, AFK_EXPIRE_MS, AFK_MAX_STEP_MS, AFK_SETTLE_MS, adoptAfk, advanceAfk, afkCutoffLimit, afkResendDue, afkSide, createAfk, lapseIfPlayedOn, noteCross, noteProgress, observeActivity, playedOn, takeSnapshot } from './online-afk';
import { afkEndView, createOnlineTerminal, decideAfk, evidenceOf, type AfkOutcome } from './online-terminal';
import { t } from '../i18n';
import type { OnlineReach, OnlineView } from '../config/online-view';
import type { ScoredAfk, ScoredDeparture } from './online-terminal';
import type { AppState, OnlineEnd, Session } from './state';
import type { TickDeps } from './session';

/**
 * Ticks between two checksum checkpoints, the ticket's checkpoint stride; with the 2–4 tick delay a forged frame is flagged well
 * inside 60 ticks.
 */
const CHECKSUM_EVERY = MATCH_CHECKPOINT_STRIDE;
const CHECKPOINTS_KEPT = 40;
/** A peer's `sync` makes this side resend at most once per this many milliseconds; a later one waits, it is not lost. */
export const SYNC_RESEND_MS = 250;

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

/** Overwrites `target` with `src`, keeping every object and array identity (consumers hold `blobs`, `ball`, `trail`, ...). */
function assignInPlace(target: unknown, src: unknown): void {
  const t = target as Record<string, unknown>, f = src as Record<string, unknown>;
  if (Array.isArray(f)) (t as unknown as unknown[]).length = f.length;
  for (const k of Object.keys(f)) {
    const a = t[k], b = f[k];
    if (typeof a === 'object' && a !== null && typeof b === 'object' && b !== null) assignInPlace(a, b);
    else t[k] = b;
  }
}

/**
 * Puts every simulation field into the state of a fresh `newMatchState`, so what the menu, an earlier match or a bot
 * left behind (frame, autoRestart, ball.ang, bot targets, ...) cannot make two peers start from different states.
 * Colours and names stay: they are no part of the checksum and are set right after.
 */
function resetSimState(m: MatchState): void {
  const [a, b] = m.blobs;
  assignInPlace(m, newMatchState([[a.color, a.light], [b.color, b.light]], [a.name, b.name]));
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

/** Hands the seat its log once: the frames of the ticks that ran the sim, the checksum of the confirmed state after them. */
function endVerify(app: AppState, leaving: boolean): void {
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

/** Nobody is paused and the link is not lost: the one reset of the pause and reconnect fields. */
function clearPause(o: Session['online']): void {
  o.pauseLocal = null; o.pauseRemote = null; o.pauseSince = null; o.reconnectSince = null;
}

/** The one writer of `connectionAlive`: the transport link is open. */
function setLink(o: Session['online'], alive: boolean): void { o.connectionAlive = alive; }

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
  o.phase = 'ended'; o.endReason = reason; o.message = message; o.held = [];
  if (reason !== 'afk') { o.terminal.cancelAfk(); o.afkRun = null; }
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
  o.reconnectWindow = o.endReason === 'over' ? OVER_GRACE_MS : o.control?.confirmedScoreless && !o.conn.policy.scorelessDepartureCounts ? SCORELESS_ABANDON_MS : RECONNECT_MS;
  o.reconnectSince = o.now(); o.reconnectLeft = Math.ceil(o.reconnectWindow / 1000);
  setLink(o, false); o.control?.disconnect();
  refreshPhase(o);
}
/** Absolute local deadline, shared by the game tick and transport retry loop. */
function reconnectDeadline(app: AppState): number | null {
  const o = app.session.online;
  return o.reconnectSince === null ? null : o.reconnectSince + o.reconnectWindow;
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
  o.channel.swap(channel); setLink(o, true);
  o.control?.reconnect();
  if (o.endReason === 'over') o.channel.send({ t: 'settled', match: o.seed });
  o.channel.send({ t: 'sync', match: o.seed, next: o.runner.ticks, remoteNext: o.lockstep!.remoteNext, verified: o.runner.verifiedThrough });
}

function receive(app: AppState, msg: NetMsg): void {
  const o = app.session.online;
  const deadline = reconnectDeadline(app);
  if (deadline !== null && o.now() >= deadline) checkDeadlines(app);
  if (msg.t === 'settled') {   // also after this side settled, and before: it only says the peer needs nothing more from us
    if (msg.match === o.seed && (isLive(o.phase) || o.phase === 'ended')) o.peerSettled = true;
    return;
  }
  if (!isLive(o.phase) && !(o.phase === 'ended' && ((o.control?.result && msg.t === 'pause-sync') || (o.terminal.outcome && msg.t.startsWith('afk-')) || (msg.t === 'sync' && holdsResult(o))))) return;
  if (msg.t === 'afk-state') {
    // The host measures, the guest adopts; a message of another match is no news.
    if (msg.match === o.seed && o.side === 1 && adoptAfk(o.afkState, msg, o.now())) syncAfkView(o);
    return;
  }
  if (isAfkSettle(msg)) { onAfkSettle(app, msg); return; }
  if (isPauseWire(msg)) { o.control?.receive(msg); return; }
  switch (msg.t) {
    case 'react':
      // Cosmetic and out of band: a stale match is dropped; the receiver runs its own gate, so a flooding peer shows at most what the gate allows.
      if (msg.match === o.seed && visibleFeatures(app.session).reactions) app.session.reactions.send((1 - o.side) as Side, msg.id, o.now());
      break;
    case 'leave':
      if (msg.match !== o.seed) break;
      finishDeparture(app, msg.lapsed === true ? 'disconnected' : 'left', 'quit');
      break;
    case 'sync': {
      if (msg.match !== o.seed || !o.lockstep) break;
      // Frames the peer verified it has run, it does not need again, whatever its `remoteNext` says.
      const checkpointsFrom = (msg.verified ?? -1) + 1;
      o.syncPending = { from: Math.max(msg.remoteNext ?? msg.next - o.delay, checkpointsFrom - o.delay, 0), checkpointsFrom };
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

function syncAfkView(o: Session['online']): void {
  o.afk = [afkSide(o.afkState, 0), afkSide(o.afkState, 1)];
}

/** The runner stands at the agreed cutoff: the score is read there, no tick runs past it. */
const afkHold = (o: Session['online']): boolean => !!o.afkRun && !!o.runner && o.runner.confirmedTicks >= o.afkRun.cutoff;

/** Moves the inactivity clock; only a running, unpaused, connected match counts. The host tells the guest what it measured. */
function tickAfk(app: AppState): void {
  const o = app.session.online, now = o.now(), st = o.afkState;
  // A gap this long is a hidden tab or a stalled frame loop: no input could have been seen, so it is not inactivity.
  const gap = st.lastNow === null ? 0 : now - st.lastNow;
  // The clock runs only while the match really plays: an agreed pause by either side, a menu or focus loss, and a lost
  // link all hold it. A visible warning survives that and resumes from the elapsed time it had.
  const live = o.phase === 'playing' && !!o.control?.playing;
  const flowing = o.phase === 'playing' && !!o.control?.playing && !afkHold(o);
  // Input that stops arriving on an open link proves nothing about the player either: only actual confirmation counts.
  const stalled = !!o.runner && noteProgress(st, o.runner.confirmedTicks, now, flowing && app.session.match.phase !== 'over');
  const counts = live && app.session.match.phase !== 'over' && !afkHold(o) && gap <= AFK_MAX_STEP_MS && !stalled;
  advanceAfk(st, now, counts);
  if (o.side === 1) {
    advanceAfk(o.afkOwn, now, counts);
    // Latch the crossing tick like the host does, so activity before it cancels the expiry and a later one cannot revive it.
    if (o.runner) for (const i of [0, 1] as const) if (o.afkOwn.elapsed[i] >= AFK_EXPIRE_MS) noteCross(o.afkOwn, i, o.runner.ticks);
    // A side that played on after that crossing no longer supports a claim, and its next idle span counts from zero.
    for (const i of [0, 1] as const) lapseIfPlayedOn(o.afkOwn, i);
  }
  syncAfkView(o);
  if (o.side === 0) {
    const snap = takeSnapshot(st, now);
    if (snap) o.channel?.send({ t: 'afk-state', v: AFK_WIRE_VERSION, match: o.seed, serial: snap.serial, elapsed: snap.elapsed });
    if (st.elapsed[0] >= AFK_EXPIRE_MS && st.cross[0] === null && o.runner) noteCross(st, 0, o.runner.ticks);
  } else if (st.elapsed[1] < AFK_EXPIRE_MS) o.afkCross = null;
  else if (o.runner && !o.afkRun && !o.terminal.closed) {
    // Only the idle side numbers its own inputs, so it says at which tick its clock ran out; resent until the host proposes.
    o.afkCross ??= { tick: o.runner.ticks, at: -Infinity };
    if (now - o.afkCross.at >= 500) { o.afkCross.at = now; o.channel?.send({ t: 'afk-cross', match: o.seed, tick: o.afkCross.tick }); }
  }
  settleAfk(app);
}

function dropAfk(o: Session['online'], tell: boolean): void {
  if (!o.afkRun) return;
  if (tell && o.side === 0) o.channel?.send({ t: 'afk-cancel', match: o.seed, epoch: o.afkRun.epoch });
  o.terminal.cancelAfk(); o.afkRun = null;
}

const sameEvidence = (a: AfkEvidence, b: AfkEvidence): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Both peers agreed on the outcome: the match ends here, and a scored one reaches the rewards seam once (`tickOnline`). */
function finishAfk(o: Session['online'], outcome: AfkOutcome): void {
  o.afkEnd = afkEndView(outcome);
  endOnline(o, 'afk', outcome.kind === 'scored' ? t('online.msg.afkWin', { name: o.cosmetics[outcome.winner].name }) : t(outcome.reason === 'untouched' ? 'online.msg.afkNone' : 'online.msg.afkTie'));
}

/**
 * Host: once every expired side's crossing is known and all earlier input is confirmed, propose a cutoff beyond both
 * frontiers. Both hold the runner there, read the real score, and the host commits when the readings are equal.
 */
function settleAfk(app: AppState): void {
  const o = app.session.online, r = o.runner, now = o.now(), st = o.afkState, run = o.afkRun;
  if (!r || !isLive(o.phase)) return;
  if (o.reconnectSince !== null) { if (run) { run.at = now; run.sentAt = now; } return; }   // offline time is not the proposal's
  if (run) {
    if (o.settleAt !== null || o.terminal.pending !== run.epoch) { dropAfk(o, true); return; }   // a natural result reached by the cutoff comes first
    if (o.side === 0 && now - run.at > AFK_SETTLE_MS) {
      // The guest refuses a side that played on after its crossing: that crossing lapses here too, else it is proposed forever.
      dropAfk(o, true);
      for (const i of [0, 1] as const) if (run.deadlines[i] !== null) lapseIfPlayedOn(st, i);
      return;
    }
    if (r.confirmedTicks < run.cutoff) { if (o.side === 0 && afkResendDue(run, now)) { run.sentAt = now; o.channel?.send({ t: 'afk-prepare', match: o.seed, epoch: run.epoch, cutoff: run.cutoff, deadlines: run.deadlines }); } return; }
    run.mine ??= evidenceOf(app.session.match);
    if (o.side === 0) {
      if (run.theirs && !sameEvidence(run.theirs, run.mine)) { dropAfk(o, true); endOnline(o, 'desync', t('online.msg.desync', { tick: run.cutoff })); return; }
      if (run.theirs) commitAfk(o, run.epoch);
      else if (afkResendDue(run, now)) { run.sentAt = now; o.channel?.send({ t: 'afk-prepare', match: o.seed, epoch: run.epoch, cutoff: run.cutoff, deadlines: run.deadlines }); }
    } else if (afkResendDue(run, now)) { run.sentAt = now; o.channel?.send({ t: 'afk-evidence', match: o.seed, epoch: run.epoch, evidence: run.mine }); }
    return;
  }
  if (o.side !== 0 || o.terminal.closed || o.settleAt !== null || o.phase !== 'playing') return;
  const out = ([0, 1] as const).filter(i => st.elapsed[i] >= AFK_EXPIRE_MS);
  if (!out.length || !out.every(i => st.cross[i] !== null)) return;
  if (r.confirmedTicks < Math.max(...out.map(i => st.cross[i]!))) return;   // earlier input still on its way: it may yet cancel
  const epoch = ++o.afkEpoch;
  if (!o.terminal.beginAfk(epoch)) return;
  const deadlines: [number | null, number | null] = [out.includes(0) ? st.deadline[0] : null, out.includes(1) ? st.deadline[1] : null];
  o.afkRun = { epoch, cutoff: r.ticks + o.delay + AFK_CUTOFF_MARGIN, deadlines, at: now, sentAt: now, mine: null, theirs: null };
  o.channel?.send({ t: 'afk-prepare', match: o.seed, epoch, cutoff: o.afkRun.cutoff, deadlines });
}

function commitAfk(o: Session['online'], epoch: number): void {
  const run = o.afkRun;
  if (!run || run.epoch !== epoch || !run.mine) return;
  const outcome = decideAfk(`${o.seed}:${epoch}`, run.mine, run.deadlines);
  if (!o.terminal.commitAfk(epoch, outcome)) return;
  o.channel?.send({ t: 'afk-commit', match: o.seed, epoch, evidence: run.mine });
  finishAfk(o, outcome);
}

/**
 * Every side a settlement names as expired must have run out on the guest's own clock too, and it must name one. A latched
 * expiry counts only while that side showed no intentional confirmed activity since its own crossing: later play revokes it.
 * Before the guest's own crossing, an idle span within the peers' clock slack of the limit is enough.
 */
function ownIdleSupports(o: Session['online'], deadlines: readonly [number | null, number | null]): boolean {
  if (deadlines[0] === null && deadlines[1] === null) return false;
  const own = o.afkOwn;
  return ([0, 1] as const).every(i => {
    if (deadlines[i] === null) return true;
    if (own.cross[i] !== null) return !playedOn(own, i);
    return own.elapsed[i] + PEER_CLOCK_SLACK_MS >= AFK_EXPIRE_MS && own.late[i] === null;
  });
}

function onAfkSettle(app: AppState, wire: AfkSettleWire): void {
  const o = app.session.online, r = o.runner;
  if (wire.match !== o.seed) return;   // another match's message is no news
  const run = o.afkRun;
  switch (wire.t) {
    case 'afk-cross':
      if (o.side === 0) noteCross(o.afkState, 1, wire.tick);
      break;
    case 'afk-prepare':
      if (o.side !== 1 || !r || !isLive(o.phase) || run?.epoch === wire.epoch || r.confirmedTicks > wire.cutoff || wire.cutoff > afkCutoffLimit(r.ticks, o.delay, r.netStats().maxPredictionTicks) || !ownIdleSupports(o, wire.deadlines) || !o.terminal.beginAfk(wire.epoch)) break;
      o.afkRun = { epoch: wire.epoch, cutoff: wire.cutoff, deadlines: wire.deadlines, at: o.now(), sentAt: -Infinity, mine: null, theirs: null };
      break;
    case 'afk-evidence':
      if (o.side !== 0 || run?.epoch !== wire.epoch) break;
      if (o.terminal.outcome) o.channel?.send({ t: 'afk-commit', match: o.seed, epoch: wire.epoch, evidence: run.mine! });   // the commit was lost: replay it
      else run.theirs = wire.evidence;
      break;
    case 'afk-commit': {
      if (o.side !== 1 || run?.epoch !== wire.epoch || !run.mine || o.terminal.closed) break;
      if (!sameEvidence(wire.evidence, run.mine)) { dropAfk(o, false); endOnline(o, 'desync', t('online.msg.desync', { tick: run.cutoff })); break; }
      const outcome = decideAfk(`${o.seed}:${wire.epoch}`, run.mine, run.deadlines);
      if (o.terminal.commitAfk(wire.epoch, outcome)) finishAfk(o, outcome);
      break;
    }
    case 'afk-cancel':
      if (o.side === 1 && run?.epoch === wire.epoch && !o.terminal.closed) dropAfk(o, false);
      break;
  }
}

/** Judges the pause and reconnect deadlines against `now()`; called every tick, also while nothing else runs. */
function checkDeadlines(app: AppState): void {
  const o = app.session.online, now = o.now();
  o.control?.tick();
  tickAfk(app);
  if (o.reconnectSince !== null) {
    const left = o.reconnectWindow - (now - o.reconnectSince);
    if (left <= 0) {
      if (o.phase === 'ended') { o.reconnectSince = null; o.control?.disconnect(); }
      else if (!o.present()) finishDeparture(app, 'disconnected', 'silent', (1 - o.side) as Side);
      else if (o.peerGone()) finishDeparture(app, 'disconnected', 'silent');
      else endOnline(o, 'disconnected');   // P2P-only failure with both seats present identifies no leaver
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
  const e = evidenceOf(match);
  if (e.score.some(n => n > 0) || e.sets.some(n => n > 0) || e.setScores.some(p => p.some(n => n > 0))) return true;
  return o.conn.policy.scorelessDepartureCounts && (o.runner?.verifiedThrough ?? -1) >= DEPARTURE_VERIFIED[how];
}

/** Departure uses the local confirmed score, never a peer's reported score or a prediction. */
function finishDeparture(app: AppState, reason: 'left' | 'disconnected', how: 'quit' | 'silent', winner = app.session.online.side): void {
  const { online: o, match } = app.session;
  if (!isLive(o.phase)) return;
  const evidence = evidenceOf(match);
  if (departureCounts(o, match, how) && o.terminal.settle('departure')) {
    o.departure = { kind: 'departure', id: `${o.seed}:departure`, winner, evidence };
    o.departureEnd = { winner, sets: evidence.sets, score: evidence.score };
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
function startOnline(app: AppState, { result, side, channel, build, now = () => 0, present = () => true, peerGone = () => false, verify, weekendFactor = 1 }: OnlineStart): void {
  const s = app.session, o = s.online;
  endVerify(app, false);
  if (verify) verifies.set(app, { port: verify, idle: false, done: false }); else verifies.delete(app);
  o.runner?.dispose(); o.stopControl?.();
  if (s.mode !== 'online') o.prevMode = s.mode;
  s.mode = 'online';
  o.side = side;
  o.rules = { ...result.rules, mode: 'online', custom: { ...result.rules.custom } };
  o.playlist = result.playlist ? eventForWeek(result.playlist.weekId) : null;
  o.cosmetics = [structuredClone(result.cosmetics[0]), structuredClone(result.cosmetics[1])];
  o.phase = 'playing'; o.endReason = null; o.message = ''; o.settleAt = null; o.settledAt = null; o.peerSettled = false; o.held = [];
  o.rng = seededRng(result.seed);
  o.checkpoints.clear();
  o.now = now; o.present = present; o.peerGone = peerGone;
  o.afkState = createAfk(); o.afkOwn = createAfk(); syncAfkView(o);
  o.terminal = createOnlineTerminal(); o.afkRun = null; o.afkEnd = null; o.afkEpoch = 0; o.afkCross = null;
  o.delay = result.delay; o.seed = result.seed; o.build = build;
  o.daytime = result.daytime; o.seasons = [...result.seasons];
  s.daytime = result.daytime;   // the host's sky for the whole match (`onlineSky`)
  clearPause(o); o.reconnectLeft = 0;
  o.syncAt = -Infinity; o.syncPending = null;
  o.channel = switchChannel(channel);
  o.lockstep = createLockstep({ side, delay: result.delay, checksumEvery: CHECKSUM_EVERY });
  setLink(o, true);
  o.forfeitWinner = null; o.forfeitRecorded = false; o.departure = null; o.departureEnd = null; o.rating = null;
  o.control = createPauseControl({
    side, match: result.seed, now,
    reconnected: () => {
      o.reconnectSince = null; refreshPhase(o);
      // The peer's control sync proves its new listener exists; repeat the frame-gap request now.
      if (o.runner) o.channel?.send({ t: 'sync', match: o.seed, next: o.runner.ticks, remoteNext: o.lockstep!.remoteNext, verified: o.runner.verifiedThrough });
    },
    hasPoint: () => s.match.score.some(n => n > 0) || s.match.sets.some(n => n > 0) || s.match.setScores.some(score => score.some(n => n > 0)),
    send: msg => o.channel?.send(msg),
    changed: reasons => {
      o.pauseRemote = reasons[1 - side]!;
      if (o.pauseRemote || o.pauseLocal) o.pauseSince ??= now();
      refreshPhase(o);
    },
    ended: result => {
      if (!o.terminal.settle('pause')) return;   // an agreed AFK end is final
      o.afkRun = null;
      o.forfeitWinner = result.winner;
      endOnline(o, result.reason, result.winner === null ? t(`online.msg.${result.reason === 'scoreless' ? 'scoreless' : 'simultaneous'}`) : t('online.msg.forfeit', { name: o.cosmetics[result.winner].name }));
    },
  });
  o.stopControl = o.channel.onMessage(msg => receive(app, msg));

  resetMatchHud(app); applyCustomRules(app);
  const colors = onlineColors(o.cosmetics);
  for (const i of [0, 1] as const) { s.resolvedColor[i] = colors[i]; [s.match.blobs[i].color, s.match.blobs[i].light] = COLORS[colors[i]]; }
  resetFaces(s.faces); resetCamera(s.camera);
  const cfg = matchConfig(app);
  resetSimState(s.match);
  restartMatch(s.match, cfg, o.rng);
  s.matchIdentity++;
  s.weekendFactor = weekendFactor;
  assignOnlineSkins(app);
  // Both sides come from the handshake snapshot in canonical [host, guest] order; the remote claim is never replaced by local data.
  s.playerLevels = [o.cosmetics[0].level, o.cosmetics[1].level];
  s.playerCountries = [o.cosmetics[0].country, o.cosmetics[1].country];
  s.lastAwards = [null, null];
  s.ballBySide = [o.cosmetics[0].ball, o.cosmetics[1].ball];
  showZoom(s.hud, '3', '#ffffff');

  o.runner = createRunner({
    match: s.match, cfg, rng: o.rng, channel: o.channel,
    lockstep: o.lockstep, now, matchId: result.seed, maxPredictionTicks: result.maxPredictionTicks,
    held: () => o.phase !== 'playing' || !o.control?.playing || afkHold(o),
    sampleLocal: () => o.tickDeps!.controls()[0],   // set by tickOnline before every runner tick
    frozen: () => s.match.phase === 'over',
    onInputs: (tick, inputs) => {
      // Only the host measures; both sides' confirmed frames are identical, so the guest's would add nothing. The guest keeps its own clock, never the host's word.
      const afk = side === 0 ? o.afkState : o.afkOwn;
      observeActivity(afk, 0, tick, inputs[0]); observeActivity(afk, 1, tick, inputs[1]);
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
      handleSimEvents(events.filter(e => e.kind !== 'gameOver'), o.tickDeps!.sinks);
    },
    onDesync: tick => {
      endOnline(o, 'desync', t('online.msg.desync', { tick }));   // a late checksum after the result was settled is no news: not live
    },
  });
}

/** Back to the local game: stops listening, restores the mode from before. The channel is the caller's to close. */
function leaveOnline(app: AppState): void {
  const s = app.session, o = s.online;
  endVerify(app, isLive(o.phase));   // giving up mid-match: the seat uploads its log and then stays silent
  if (isLive(o.phase)) o.channel?.send({ t: 'leave', match: o.seed });   // giving up: the other side settles its own profile
  o.runner?.dispose(); o.stopControl?.();
  o.runner = null; o.rng = null; o.tickDeps = null; o.settleAt = null; o.settledAt = null; o.peerSettled = false; o.held = [];
  o.channel = null; o.lockstep = null; o.stopControl = null;
  clearPause(o);
  o.phase = 'idle'; o.control = null; setLink(o, false);
  if (s.mode === 'online') { s.mode = o.prevMode; s.daytime = 'noon'; }   // the host's sky ends with the match: back to the menu look
}

/** What the tick hands to the rewards seam, once per match. The caller must consume the returned events: they are latched and never returned again. */
export type OnlineEvent =
  | { kind: 'forfeit'; winner: Side }
  | { kind: 'afk'; outcome: ScoredAfk }
  | { kind: 'departure'; outcome: ScoredDeparture };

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
  // Over is not the end: until the checkpoint after the deciding tick agrees on both sides the runner keeps trading
  // frames and checksums (sim frozen), so a forged frame up to the last tick still ends in a desync, nothing recorded.
  // A desync reported by this very tick (a mismatching later checkpoint) has already ended the session: not 'over'.
  if (o.phase === 'playing' && o.settleAt !== null && o.runner.verifiedThrough >= o.settleAt) {
    o.terminal.settle('over');
    const held = o.held;
    endOnline(o, 'over'); o.settledAt = o.now();
    o.channel?.send({ t: 'settled', match: o.seed });
    handleSimEvents(held, deps.sinks);
  }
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
  /** A control message from the other side (pause, resume, leave, sync, AFK). The channel feeds it from `start` on. */
  receive(msg: NetMsg): void;
  /** Tells the opponent about a local reaction that passed the gate. */
  react(id: ReactionId): void;
  pause(reason: PauseReason): void;
  resume(): void;
  /** The active player ends an opponent's exhausted pause. */
  endPause(): void;
  /** Gives up: the other side ends. Stops listening; the channel is the caller's to close. */
  leave(): void;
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
  preview(result: { rules: RuleInputs; cosmetics: readonly [Cosmetics, Cosmetics]; playlist?: WeeklyEventDescriptor | null }): void;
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
      receive: msg => receive(app, msg),
      react: id => { const o = app.session.online; if (o.phase === 'playing') o.channel?.send({ t: 'react', match: o.seed, id }); },
      pause: reason => pauseOnline(app, reason),
      resume: () => resumeOnline(app),
      endPause: () => endForPause(app),
      leave: () => leaveOnline(app),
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
        o.cosmetics = [structuredClone(result.cosmetics[0]), structuredClone(result.cosmetics[1])];
      },
    };
    matches.set(app, m);
  }
  return m;
}
