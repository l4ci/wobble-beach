import { COLOR_NAMES, COLORS, type ColorName } from '../data/colors';
import { PAUSE_BUDGET_MS, RECONNECT_MS, SCORELESS_ABANDON_MS } from '../config/net';
import type { Channel } from '../net/channel';
import type { HandshakeResult } from '../net/handshake';
import { createLockstep } from '../net/lockstep';
import { AFK_WIRE_VERSION, parseAfkWire, type Cosmetics, type NetMsg, type PauseReason, type PauseWire } from '../net/protocol';
import { createRunner } from '../net/runner';
import { switchChannel } from '../net/switch-channel';
import { checksumMatch } from '../sim/checksum';
import { newMatchState, restartMatch } from '../sim/match';
import { seededRng } from '../sim/rng';
import type { MatchState, Side } from '../sim/types';
import type { Profile } from '../config/types';
import { resetCamera } from './camera';
import { handleSimEvents } from './effects-bridge';
import { resetFaces } from './faces';
import { showZoom } from './hud-state';
import { applyCustomRules, matchConfig, resetMatchHud } from './session';
import { assignOnlineSkins } from './skins';
import { createPauseControl } from './online-control';
import { adoptAfk, advanceAfk, afkSide, createAfk, observeActivity, takeSnapshot } from './online-afk';
import { t } from '../i18n';
import type { AppState, OnlineEnd, OnlinePhase, Session } from './state';

/** Ticks between two checksum checkpoints; with the 2–4 tick delay a forged frame is flagged well inside 60 ticks. */
export const CHECKSUM_EVERY = 30;
const CHECKPOINTS_KEPT = 40;

const isColor = (c: string): c is ColorName => Object.prototype.hasOwnProperty.call(COLORS, c);
const firstFree = (taken: ColorName): ColorName => COLOR_NAMES.find(c => c !== taken) as ColorName;

/** `[host, guest]` colours: the host keeps its own; the guest too, unless it is equal or unknown, then the first free one in `COLORS` order. */
export function onlineColors(c: readonly [Pick<Cosmetics, 'color'>, Pick<Cosmetics, 'color'>]): [ColorName, ColorName] {
  const host = isColor(c[0].color) ? c[0].color : COLOR_NAMES[0];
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
export function resetSimState(m: MatchState): void {
  const [a, b] = m.blobs;
  assignInPlace(m, newMatchState([[a.color, a.light], [b.color, b.light]], [a.name, b.name]));
}

export interface OnlineStart { result: HandshakeResult; side: Side; channel: Channel; /** The build id both sides agreed on; it goes into the input log. */ build: string; /** Monotonic milliseconds; the pause and reconnect deadlines run on it. Default: a clock that stands still. */ now?: () => number }

/** A match is on: playing, or held by a pause or a lost link. */
export const isLive = (p: OnlinePhase): boolean => p !== 'idle' && p !== 'ended';

const END_MESSAGES: Partial<Record<OnlineEnd, () => string>> = {
  abandoned: () => t('online.msg.abandoned'),
  disconnected: () => t('online.msg.disconnected'),
  left: () => t('online.msg.left'),
};

/** Derives the phase from who is paused and whether the link is there. */
function refreshPhase(o: Session['online']): void {
  if (!isLive(o.phase)) return;
  if (!o.pauseLocal && !o.pauseRemote) o.pauseSince = null;
  o.phase = o.reconnectSince !== null ? 'reconnecting' : o.pauseLocal ? 'paused-local' : o.pauseRemote ? 'paused-remote' : 'playing';
}

/** Ends the match for a reason that is no result: the held game-over events are dropped, so nothing is recorded. */
function endOnline(o: Session['online'], reason: Exclude<OnlineEnd, 'over'>, message = END_MESSAGES[reason]?.() ?? ''): void {
  if (!isLive(o.phase)) return;
  o.phase = 'ended'; o.endReason = reason; o.message = message; o.held = [];
  o.pauseLocal = null; o.pauseRemote = null; o.pauseSince = null; o.reconnectSince = null;
}

/** This side pauses (menu or lost focus): it stops sampling, the other side waits in the lockstep and shows why. */
export function pauseOnline(app: AppState, reason: PauseReason): void {
  const o = app.session.online;
  if (!isLive(o.phase) || o.pauseLocal || o.control?.locked) return;
  o.pauseLocal = reason;
  o.pauseSince ??= o.now();
  o.control?.change(reason);
  refreshPhase(o);
}
export function resumeOnline(app: AppState): void {
  const o = app.session.online;
  if (!isLive(o.phase) || !o.pauseLocal || o.control?.locked) return;
  o.pauseLocal = null;
  o.control?.change(null);
  refreshPhase(o);
}

/** An ambiguous link loss freezes attributed pause time and opens the confirmed-scoreless or conservative window. */
export function linkLost(app: AppState): void {
  const o = app.session.online;
  if (!isLive(o.phase) && !(o.phase === 'ended' && o.control?.result)) return;
  if (o.reconnectSince !== null) { o.connectionAlive = false; o.control?.disconnect(); return; }
  o.reconnectWindow = o.control?.confirmedScoreless ? SCORELESS_ABANDON_MS : RECONNECT_MS;
  o.reconnectSince = o.now(); o.reconnectLeft = Math.ceil(o.reconnectWindow / 1000);
  o.connectionAlive = false; o.control?.disconnect();
  refreshPhase(o);
}
/** Absolute local deadline, shared by the game tick and transport retry loop. */
export function reconnectDeadline(app: AppState): number | null {
  const o = app.session.online;
  return o.reconnectSince === null ? null : o.reconnectSince + o.reconnectWindow;
}
/**
 * A new link stands: from now on the runner talks over it. Both sides say where they are (`sync`) and, on hearing it,
 * send what the other lacks; the old link may have lost frames and checkpoints, and the channel must not lose any.
 */
export function linkRestored(app: AppState, channel: Channel): void {
  const o = app.session.online;
  if (o.reconnectSince === null || !o.channel || !o.runner) return;
  if (o.phase !== 'reconnecting' && !(o.phase === 'ended' && o.control?.result)) return;
  checkDeadlines(app);
  if (o.reconnectSince === null) return;
  o.channel.swap(channel); o.connectionAlive = true;
  o.control?.reconnect();
  o.channel.send({ t: 'sync', match: o.seed, next: o.runner.ticks, remoteNext: o.lockstep!.remoteNext, verified: o.runner.verifiedThrough });
}

function onControl(app: AppState, msg: NetMsg): void {
  const o = app.session.online;
  const deadline = reconnectDeadline(app);
  if (deadline !== null && o.now() >= deadline) checkDeadlines(app);
  if (!isLive(o.phase) && !(o.phase === 'ended' && o.control?.result && msg.t === 'pause-sync')) return;
  if (msg.t === 'afk-state') {
    const wire = parseAfkWire(msg);
    // The host measures, the guest adopts; a message of another match is no news.
    if (wire && wire.match === o.seed && o.side === 1 && adoptAfk(o.afkState, wire, o.now())) syncAfkView(o);
    return;
  }
  if ('match' in msg && msg.t.startsWith('pause-')) { o.control?.receive(msg as PauseWire); return; }
  switch (msg.t) {
    case 'leave':
      if (msg.match !== o.seed) break;
      endOnline(o, msg.lapsed === true ? 'disconnected' : 'left');
      break;
    case 'sync':
      if (msg.match !== o.seed) break;
      if (Number.isInteger(msg.next) && o.lockstep) {
        const from = msg.remoteNext ?? Math.max(0, msg.next - o.delay);
        if (!Number.isInteger(from) || from < 0) break;
        o.lockstep.resendFrom(from, (msg.verified ?? -1) + 1);
        o.runner?.flush();
      }
      break;
    default: break;
  }
}

function syncAfkView(o: Session['online']): void {
  o.afk = [afkSide(o.afkState, 0), afkSide(o.afkState, 1)];
}

/** Moves the inactivity clock; only a running, unpaused, connected match counts. The host tells the guest what it measured. */
function tickAfk(app: AppState): void {
  const o = app.session.online, now = o.now();
  advanceAfk(o.afkState, now, o.phase === 'playing' && !!o.control?.playing && app.session.match.phase !== 'over');
  syncAfkView(o);
  if (o.side !== 0) return;
  const snap = takeSnapshot(o.afkState, now);
  if (snap) o.channel?.send({ t: 'afk-state', v: AFK_WIRE_VERSION, match: o.seed, serial: snap.serial, elapsed: snap.elapsed });
}

/** Judges the pause and reconnect deadlines against `now()`; called every tick, also while nothing else runs. */
export function checkDeadlines(app: AppState): void {
  const o = app.session.online, now = o.now();
  o.control?.tick();
  if (o.control) {
    o.canEndPause = o.control.canEnd;
    o.pauseLeft = o.control.left;
    o.pauseHeld = o.control.held;
    o.pauseBudgetLeft = o.control.accounts.map(a => Math.max(0, Math.ceil((PAUSE_BUDGET_MS - a.used - a.elapsed) / 1000))) as [number, number];
  }
  tickAfk(app);
  if (o.reconnectSince !== null) {
    const left = o.reconnectWindow - (now - o.reconnectSince);
    if (left <= 0) {
      if (o.phase === 'ended') { o.reconnectSince = null; o.control?.disconnect(); }
      else endOnline(o, 'disconnected');
    } else o.reconnectLeft = Math.ceil(left / 1000);
    return;
  }
}

/** The active player may end an opponent's exhausted pause; agreement precedes persistence. */
export function endForPause(app: AppState): void {
  const o = app.session.online;
  if (isLive(o.phase) && o.reconnectSince === null) o.control?.requestEnd();
}

/**
 * Starts the lockstep match of a finished handshake. Rules, seed, colours, skins, names and ball style all come from
 * `result`, nothing from the local settings or `mathRng`, so both sides build the same sim and show each other's looks.
 */
export function startOnline(app: AppState, { result, side, channel, build, now = () => 0 }: OnlineStart): void {
  const s = app.session, o = s.online;
  o.runner?.dispose(); o.stopControl?.();
  if (s.mode !== 'online') o.prevMode = s.mode;
  s.mode = 'online';
  o.side = side;
  o.rules = { ...result.rules, mode: 'online', custom: { ...result.rules.custom } };
  o.cosmetics = [structuredClone(result.cosmetics[0]), structuredClone(result.cosmetics[1])];
  o.phase = 'playing'; o.endReason = null; o.message = ''; o.settleAt = null; o.held = [];
  o.rng = seededRng(result.seed);
  o.checkpoints.clear();
  o.now = now;
  o.afkState = createAfk(); syncAfkView(o);
  o.delay = result.delay; o.seed = result.seed; o.build = build;
  o.pauseLocal = null; o.pauseRemote = null; o.pauseSince = null; o.reconnectSince = null; o.reconnectLeft = 0;
  o.channel = switchChannel(channel);
  o.lockstep = createLockstep({ side, delay: result.delay, checksumEvery: CHECKSUM_EVERY });
  o.connectionAlive = true;
  o.forfeitWinner = null; o.forfeitRecorded = false; o.canEndPause = false; o.pauseBudgetLeft = [30, 30];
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
      o.forfeitWinner = result.winner;
      endOnline(o, result.reason, result.winner === null ? t(`online.msg.${result.reason === 'scoreless' ? 'scoreless' : 'simultaneous'}`) : t('online.msg.forfeit', { name: o.cosmetics[result.winner].name }));
    },
  });
  o.stopControl = o.channel.onMessage(msg => onControl(app, msg));

  resetMatchHud(app); applyCustomRules(app);
  const colors = onlineColors(o.cosmetics);
  for (const i of [0, 1] as const) { s.resolvedColor[i] = colors[i]; [s.match.blobs[i].color, s.match.blobs[i].light] = COLORS[colors[i]]; }
  resetFaces(s.faces); resetCamera(s.camera);
  const cfg = matchConfig(app);
  resetSimState(s.match);
  restartMatch(s.match, cfg, o.rng);
  s.matchIdentity++;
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
    held: () => o.phase !== 'playing' || !o.control?.playing,
    sampleLocal: () => o.tickDeps!.controls()[0],   // set by tickOnline before every runner tick
    frozen: () => s.match.phase === 'over',
    // Only the host measures; both sides' confirmed frames are identical, so the guest's would add nothing.
    onInputs: side === 0 ? (tick, inputs) => { observeActivity(o.afkState, 0, tick, inputs[0]); observeActivity(o.afkState, 1, tick, inputs[1]); } : undefined,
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
      if (!isLive(o.phase)) return;   // a late checksum after the result was settled is no news
      o.phase = 'ended'; o.endReason = 'desync'; o.held = [];
      o.message = t('online.msg.desync', { tick });
    },
  });
}

/** Back to the local game: stops listening, restores the mode from before. The channel is the caller's to close. */
export function leaveOnline(app: AppState): void {
  const s = app.session, o = s.online;
  if (isLive(o.phase)) o.channel?.send({ t: 'leave', match: o.seed });   // giving up: the other side ends, without statistics
  o.runner?.dispose(); o.stopControl?.();
  o.runner = null; o.rng = null; o.tickDeps = null; o.settleAt = null; o.held = [];
  o.channel = null; o.lockstep = null; o.stopControl = null;
  o.pauseLocal = null; o.pauseRemote = null; o.pauseSince = null; o.reconnectSince = null;
  o.phase = 'idle'; o.control = null; o.connectionAlive = false;
  if (s.mode === 'online') s.mode = o.prevMode;
}
