import { DEFAULT_BALL, equippedBall, ballStyleIndex } from '../data/balls';
import type { BotIdentity } from '../profile/bot-identity';
import { inputConflict, type InputEnvironment } from '../profile/player-slots';
import { DIFF } from '../config/difficulty';
import * as R from '../config/rules';
import { COLORS, type ColorName } from '../data/colors';
import { pickDaytime } from '../data/daytime';
import { levelFor } from '../profile/economy';
import { newMatchState, resetPositions as simResetPositions, restartMatch, stepMatch } from '../sim/match';
import { seededRng, type Rng } from '../sim/rng';
import { restoreMatch, snapshotMatch } from '../sim/snapshot';
import { ReplayRecorder } from './replay-recorder';
import type { ReplayDoc } from '../storage/replay-codec';
import type { Profile } from '../config/types';
import type { PauseReason } from '../net/protocol';
import type { InputFrame, MatchConfig, MatchStats, Side } from '../sim/types';
import { ownedColors } from '../profile/colors';
import { matchParams } from '../tournament/run';
import { handleSimEvents, type EffectSinks } from './effects-bridge';
import { resetFaces, tickFaces } from './faces';
import { t } from '../i18n';
import { clearMessage, clearReason, clearZoom, showZoom, tickHud, syncSetAnnouncement } from './hud-state';
import { resetCamera } from './camera';
import { checkDeadlines, isLive, pauseOnline, resumeOnline } from './online';
import { assignMenuSkins, assignSkins } from './skins';
import type { AppState, Session } from './state';

/** What the session logic needs from the host (DOM, audio, fx, persistence). */
export interface SessionDeps {
  inputEnvironment?(): InputEnvironment;
  showInputAssignments?(): void;
  rng: Rng;
  replay?: { meta(): { id: string; createdAt: number; build: string }; save(doc: ReplayDoc): void };
  /** Independent app-owned cosmetic entropy. Optional for headless hosts without cosmetic presentation. */
  generateBot?(): BotIdentity;
  /** Number of selectable ball styles (render/ball-styles). */
  ballStyleCount: number;
  burstConfetti(x: number, y: number, colors: string[], n: number): void;
  buzz(ms: number | number[]): void;
  tourRecord(winIdx: number, ms: MatchStats): void;
  recordProfileGame(winIdx: number, ms: MatchStats): void;
  /** Persist partial spectator time before leaving; headless hosts may omit persistence. */
  recordBotWatchTime?(): void;
  saveStreak(level: number, st: { cur: number; best: number }): void;
  openMenu(kind: 'start' | 'pause'): void;
  closeMenu(): void;
  /** Host-Teil von showTournament: Menü schließen, Menü-Button verstecken, Pointer-Lock lösen, Spielplan zeigen. */
  showTournamentUi(): void;
  /** Steuerungs-Einblendung kurz zeigen (nur wenn Menschen spielen). */
  flashControlHint(humans: boolean): void;
  /** Profil, das auf dieser Seite spielt (null = keins). */
  profileOf(side: Side): Profile | null;
}

// ---------- Regeln: dünne Wrapper um config/rules.ts; Eingaben kommen aus der Session ----------
/** Online: the handshake rules, never the local settings (they survive the match untouched). */
function rules(s: Session): R.RuleInputs { return s.mode === 'online' ? s.online.rules : { mode: s.mode, custom: s.custom, turbo: s.turbo, setsMode: s.setsMode }; }
export function customOn(app: AppState): boolean { return R.customOn(rules(app.session)); }
/** Effective custom rules, null while the standard rules apply. */
export function effCustom(app: AppState): R.CustomRules | null { const r = rules(app.session); return R.customOn(r) ? r.custom : null; }
export function speedFactor(app: AppState): number { return R.speedFactor(rules(app.session)); }
export function effTarget(app: AppState): number { return R.effTarget(rules(app.session)); }
export function effSets(app: AppState): number { return R.effSets(rules(app.session)); }
export function effDeuce(app: AppState): boolean { return R.effDeuce(rules(app.session)); }
export function gravK(app: AppState): number { return R.gravK(rules(app.session)); }
export function applyCustomRules(app: AppState): void { const s = app.session; s.ballR = R.effBallR(rules(s)); s.maxTouches = R.effMaxTouches(rules(s)); }

/** Two local players at one device. Online there is one: the other side is across the net (HUD names: `bothNamed`). */
export function twoHumans(app: AppState): boolean { const m = app.session.mode; return m === '2p' || m === 'tournament'; }
/** Both sides are people (HUD labels show two human names). */
export function bothNamed(app: AppState): boolean { return twoHumans(app) || app.session.mode === 'online'; }
export function isBot(app: AppState, idx: number): boolean { const m = app.session.mode; return m === 'bots' || (m === 'bot' && idx === 1); }
export function nameOf(app: AppState, i: number): string {
  const { mode, tour, playerNames, online } = app.session;
  if (mode === 'online') return online.cosmetics[i].name;
  if (isBot(app, i) && app.session.botIdentities[i]) return app.session.botIdentities[i]!.name;
  return mode === 'tournament' ? (tour.cur ? tour.cur[i ? 'b' : 'a'].name : ['P1', 'P2'][i]) : mode === '2p' ? playerNames[i] : mode === 'bots' ? ['BOT 1', 'BOT 2'][i] : (i === 0 ? playerNames[0] : 'BOT');
}

/** Deliberate setup entry only; rendering and Settings/Profile return paths never call this. */
export function prepareBotIdentities(app: AppState, generate?: () => BotIdentity): void {
  const s = app.session;
  s.botIdentities = [null, null];
  for (const i of [0, 1] as const) if (isBot(app, i) && generate) {
    const b = generate();
    s.botIdentities[i] = { name: b.name, skin: { id: b.skin.id, parts: [...b.skin.parts] } };
  }
  s.botsPrepared = true;
}

// Eingaben der Simulation für diesen Tick (effektive Regeln live, BALL_R/MAX_TOUCHES aus applyCustomRules)
export function matchConfig(app: AppState): MatchConfig {
  const s = app.session;
  return { mode: s.mode, level: s.mode === 'online' ? R.ONLINE_LEVEL : s.level, setBreakTicks: R.setBreakTicks(rules(s)), targetScore: effTarget(app), sets: effSets(app), deuce: effDeuce(app), gravityK: gravK(app),
    ballR: s.ballR, maxTouches: s.maxTouches, isBot: [isBot(app, 0), isBot(app, 1)], difficulty: DIFF, names: [nameOf(app, 0), nameOf(app, 1)] };
}
export function resetPositions(app: AppState, rng: Rng): void { simResetPositions(app.session.match, matchConfig(app), rng); }

// Aufgelöste Farben (bei "Zufall" wird nur bei Spielstart neu gewürfelt, nie dieselbe Farbe für beide)
export function applyColors(app: AppState, reroll: boolean, rng: Rng): void {
  const s = app.session, resolvedColor = s.resolvedColor, blobs = s.match.blobs;
  // Bot vs Bot: both bots roll at match start; the saved picks stay untouched (their pickers are hidden)
  const choice = s.mode === 'bots' ? ['random', 'random'] : [s.playerColor, s.botColorChoice];
  // Local bot and two-player matches draw from the host profile's owned colours; bots, online and tournaments keep the catalogue
  const keys = s.mode === 'bot' || s.mode === '2p' ? ownedColors(s.profile) : Object.keys(COLORS) as ColorName[];
  for (let i = 0; i < 2; i++) {   // fixed picks first; one outside the pool becomes the first unused pool colour
    if (choice[i] === 'random') continue;
    let c = choice[i] as ColorName;
    if (!keys.includes(c)) {
      const taken = [choice[1 - i], i === 1 ? resolvedColor[0] : null];
      c = keys.find(k => !taken.includes(k)) ?? keys[0];
    }
    resolvedColor[i] = c;
  }
  for (let i = 0; i < 2; i++) {
    if (choice[i] !== 'random') continue;
    const other = resolvedColor[1 - i];
    if (reroll || !resolvedColor[i] || resolvedColor[i] === other || !keys.includes(resolvedColor[i] as ColorName)) {
      const pool = keys.filter(k => k !== other);
      resolvedColor[i] = pool[Math.floor(rng.next() * pool.length)];
    }
  }
  if (resolvedColor[0] === resolvedColor[1]) {   // kann nur passieren, wenn beide Zufall sind
    const pool = keys.filter(k => k !== resolvedColor[0]); resolvedColor[1] = pool[Math.floor(rng.next() * pool.length)];
  }
  for (let i = 0; i < 2; i++) { const c = COLORS[resolvedColor[i] as ColorName]; blobs[i].color = c[0]; blobs[i].light = c[1]; }
}

/** Gemeinsamer Match-Reset (newGame, onMatchRestarted): Regeln, Nachricht, Konfetti. */
export function resetMatchHud(app: AppState): void {
  const s = app.session;
  applyCustomRules(app); clearMessage(s.hud); s.fxState.confetti.length = 0;
}

/** Satzstart: neue Tageszeit (oder der Test-Pin); bleibt bis zum Satzende fest. */
export function pickSetDaytime(app: AppState, rng: Rng): void {
  const s = app.session; s.daytime = s.daytimePin ?? pickDaytime(rng);
}

export function newGame(app: AppState, deps: Pick<SessionDeps, 'rng' | 'ballStyleCount' | 'profileOf' | 'generateBot' | 'inputEnvironment' | 'showInputAssignments' | 'replay'>): boolean {
  const s = app.session, blobs = s.match.blobs, { tour, devs } = s;
  if (twoHumans(app)) {
    const devices = s.mode === 'tournament' && tour.cur ? [tour.cur.a.device, tour.cur.b.device] : devs;
    const env = deps.inputEnvironment?.() ?? { hasFine: true, hasCoarse: true, hasTilt: true, gamepads: 0 };
    if (inputConflict(devices, { ...env, localCoop: s.mode === '2p' })) {
      deps.showInputAssignments?.();
      return false;
    }
  }
  if (!s.botsPrepared || s.botIdentities.some((b, i) => !!b !== isBot(app, i))) prepareBotIdentities(app, deps.generateBot);
  s.botsPrepared = false;
  resetMatchHud(app);
  if (s.mode === 'tournament') {
    const p = matchParams(tour, deps.rng, pl => ownedColors((pl.profileId ? s.profiles.find(q => q.id === pl.profileId) : null) ?? s.profile));
    for (let i = 0; i < 2; i++) { const c = COLORS[p.colors[i]]; blobs[i].color = c[0]; blobs[i].light = c[1]; }
    devs[0] = p.devices[0]; devs[1] = p.devices[1];
  } else applyColors(app, true, deps.rng);
  resetFaces(s.faces);
  resetCamera(s.camera);   // kein Umkleide-Zoom (auch kein Rück-Tween) im Match
  // Reset sim leftovers in place; retain the scene clock and record its starting frame.
  const initialFrame = s.match.frame;
  restoreMatch(s.match, snapshotMatch(newMatchState(blobs.map(b => [b.color, b.light]) as [[string, string], [string, string]], [blobs[0].name, blobs[1].name])));
  s.match.frame = initialFrame;
  s.localRng = seededRng(Math.floor(deps.rng.next() * 0x100000000));
  const seed = s.localRng.state() >>> 0;
  const recorder = deps.replay ? new ReplayRecorder() : null;
  // Metadata is completed below once skins and ball style have been assigned.
  const replayRules = { ...rules(s), custom: { ...s.custom }, level: s.level, ballR: s.ballR, maxTouches: s.maxTouches };
  s.matchIdentity++;
  s.botWatchRecordedSeconds = 0;
  assignSkins(app, deps.profileOf);
  for (const i of [0, 1] as const) s.ballBySide[i] = isBot(app, i) ? DEFAULT_BALL : equippedBall(deps.profileOf(i));
  for (const i of [0, 1] as const) { const p = deps.profileOf(i); s.playerLevels[i] = p ? levelFor(s.stats[p.id]?.xp ?? 0) : null; s.playerCountries[i] = p ? p.country : null; }
  s.lastAwards = [null, null];
  newGameFx(app, deps);
  pickSetDaytime(app, deps.rng);
  s.replayRecorder = null;
  if (recorder && deps.replay) try {
    recorder.start(seed, replayRules, { ...deps.replay.meta(), initialFrame, names: [nameOf(app, 0), nameOf(app, 1)], skins: s.skins, faces: s.faces,
      ...(s.mode === 'tournament' && tour.cur ? { tournament: { round: tour.cur.m.label, matchIndex: tour.order.indexOf(tour.cur.m) } } : {}),
      colors: blobs.map(b => [b.color, b.light]) as [[string, string], [string, string]], ballStyle: ballStyleIndex(s.ballBySide[0]), ballBySide: [...s.ballBySide] }, s.localRng);
    s.replayRecorder = recorder;
  } catch (error) { replayFailed(s, error); }
  restartMatch(s.match, matchConfig(app), s.localRng);
  return true;
}
/** Countdown zoom text; equipment is snapshotted by the match start. */
export function newGameFx(app: AppState, deps: Pick<SessionDeps, 'rng' | 'ballStyleCount'>): void {
  showZoom(app.session.hud, '3', '#ffffff');
}
/** Automatic bot rematch: start a fresh seeded match after the sim emits matchRestarted. */
export function onMatchRestarted(app: AppState, deps: Pick<SessionDeps, 'rng' | 'ballStyleCount' | 'generateBot' | 'profileOf' | 'replay'>): void {
  prepareBotIdentities(app, deps.generateBot);
  newGame(app, deps);
}

// Spielende: Host-Teil von gameOver (Zustand setzt sim/rules.ts gameOverSim). `ms` = Match-Statistik (nach dem Spielende-Tick unverändert, #14).
export function gameOver(app: AppState, idx: Side, ms: MatchStats, deps: Pick<SessionDeps, 'burstConfetti' | 'buzz' | 'tourRecord' | 'recordProfileGame' | 'saveStreak' | 'replay'>): void {
  const s = app.session, blobs = s.match.blobs, hud = s.hud;
  if (s.mode === 'online') s.replayRecorder = null;
  if (s.replayRecorder) {
    const recorder = s.replayRecorder; s.replayRecorder = null;
    try { deps.replay?.save(recorder.finish(s.match)); }
    catch (error) { replayFailed(s, error); }
  }
  const who = nameOf(app, idx).toUpperCase();
  const txt = t('hud.gameWin', { name: who });
  showZoom(hud, txt, blobs[idx].color, true, who);
  clearReason(hud);
  deps.burstConfetti(blobs[idx].x, blobs[idx].y - 60, [blobs[idx].color, blobs[idx].light, '#ffffff'], 90);
  deps.buzz([60, 40, 60]);
  if (s.mode === 'tournament') deps.tourRecord(idx, ms);
  deps.recordProfileGame(idx, ms);
  if (s.mode === 'bot') {
    const st = s.streaks[s.level];
    if (idx === 0) { st.cur++; st.best = Math.max(st.best, st.cur); } else st.cur = 0;
    deps.saveStreak(s.level, st);
  }
}

/** Recording is optional: a failed replay must never interrupt the match or its awards. */
function replayFailed(session: Session, error: unknown): void {
  session.replayRecorder = null;
  console.warn('Replay recording failed', error);
}

export interface TickDeps {
  rng: Rng;
  controls(): readonly [InputFrame, InputFrame];
  /** Deko-Updates (Wolken, Gimmicks, Partikel, Konfetti); bekommen schon die neue Framenummer. */
  updateDecor(tickFrame: number): void;
  sinks: EffectSinks;
}
export function tickGame(app: AppState, deps: TickDeps): void {
  const { match, hud } = app.session;
  // Legacy-Reihenfolge: frame++ und Eingaben lesen, dann Deko, dann Physik. stepMatch macht frame++ selbst,
  // die Deko läuft vorher und bekommt deshalb schon die neue Framenummer.
  deps.updateDecor(match.frame + 1);
  tickHud(hud);
  if (match.phase !== 'paused') tickFaces(app.session.faces);   // Gesichter stehen in der Pause still
  if (app.session.mode === 'online') { app.session.replayRecorder = null; app.session.localRng = null; tickOnline(app, deps); }
  else if (match.phase !== 'paused') {
    const inputs = deps.controls();
    const events = stepMatch(match, matchConfig(app), inputs, app.session.localRng ?? deps.rng);
    try { app.session.replayRecorder?.record(inputs, events, match); }
    catch (error) { replayFailed(app.session, error); }
    handleSimEvents(events, deps.sinks);
  }
  syncSetAnnouncement(hud, R.setBreakTicks(rules(app.session)), match.timer);
}

/**
 * Online tick: admit at most one presentation tick; confirmation can consume up to nine stored actual pairs.
 * `controls()` runs only for a newly admitted sample, never for confirmation or preview rebuilds. Only `[0]` is ours.
 */
function tickOnline(app: AppState, deps: TickDeps): void {
  const { online: o, match } = app.session;
  const consumeForfeit = (): void => {
    if (o.phase === 'ended' && o.forfeitWinner !== null && !o.forfeitRecorded) {
      o.forfeitRecorded = true; deps.sinks.onOnlineForfeit?.(o.forfeitWinner);
    }
    const afk = o.terminal.takeScored();   // once per match: the rewards seam for a scored AFK end
    if (afk) deps.sinks.onOnlineAfk?.(afk);
  };
  if (o.phase === 'ended') {
    if (o.reconnectSince !== null) checkDeadlines(app);   // replay a committed terminal without restarting its runner
    consumeForfeit(); o.runner?.dispose(); return;
  }   // a desync can arrive between two ticks; the channel belongs to the rematch handshake
  if (!isLive(o.phase) || !o.runner) return;   // idle: nothing to run
  checkDeadlines(app);   // judged here, so a tab that was hidden (no rAF) finds its pause or reconnect deadline over at the next tick
  if (!isLive(o.phase)) { consumeForfeit(); o.runner.dispose(); return; }   // a deadline just ended the match
  o.tickDeps = deps;
  o.runner.tick();   // holds itself while paused or reconnecting
  // Over is not the end: until the checkpoint after the deciding tick agrees on both sides the runner keeps trading
  // frames and checksums (sim frozen), so a forged frame up to the last tick still ends in a desync, nothing recorded.
  // A desync reported by this very tick (a mismatching later checkpoint) has already ended the session: not 'over'.
  if (o.phase === 'playing' && o.settleAt !== null && o.runner.verifiedThrough >= o.settleAt) {
    o.terminal.settle('over'); o.afkRun = null;
    o.phase = 'ended'; o.endReason = 'over';
    const held = o.held; o.held = [];
    handleSimEvents(held, deps.sinks);
  }
  // Ended (result settled or desync): both sides have each other's last frames and checksums, and the channel is the
  // rematch handshake's from now on, so the runner must not swallow its messages.
  if (o.phase === 'ended') o.runner.dispose();
}

export function pauseGame(app: AppState, deps: Pick<SessionDeps, 'openMenu'>, reason: PauseReason = 'menu'): void {
  const s = app.session;
  if (s.mode === 'online') {   // a net event over the runner: `match.phase` stays, it is in the checksum
    if (!['countdown', 'serve', 'play', 'point', 'setend'].includes(s.match.phase) || !isLive(s.online.phase)) return;
    pauseOnline(app, reason); deps.openMenu('pause');
    return;
  }
  if (!['countdown', 'serve', 'play', 'point', 'setend', 'over'].includes(s.match.phase)) return;
  s.pausedFrom = s.match.phase; s.match.phase = 'paused'; deps.openMenu('pause');
}
export function resumeGame(app: AppState, deps: Pick<SessionDeps, 'closeMenu'>): void {
  const s = app.session;
  if (s.mode === 'online') { resumeOnline(app); deps.closeMenu(); return; }
  if (s.match.phase !== 'paused') return;
  s.match.phase = s.pausedFrom!; deps.closeMenu();
}

export function startOrRestart(app: AppState, deps: Pick<SessionDeps, 'rng' | 'ballStyleCount' | 'profileOf' | 'generateBot' | 'showTournamentUi' | 'inputEnvironment' | 'showInputAssignments' | 'replay'>): void {
  if (app.session.mode === 'online') return;   // a rematch is a new handshake
  if (app.session.match.phase === 'over') { if (app.session.mode === 'tournament') showTournament(app, deps); else newGame(app, deps); }
}
export function startMatch(app: AppState, deps: Pick<SessionDeps, 'rng' | 'ballStyleCount' | 'profileOf' | 'generateBot' | 'closeMenu' | 'flashControlHint' | 'inputEnvironment' | 'showInputAssignments' | 'replay'>): void {
  const s = app.session;
  if (s.match.phase === 'paused') { resumeGame(app, deps); return; }
  if (!newGame(app, deps)) return;
  deps.closeMenu();
  deps.flashControlHint(s.mode !== 'bots');
}
/** Menü-Figur zurücksetzen: neutrales Gesicht, Skin des aktiven Profils auf Seite 0, Standard auf Seite 1. */
function enterMenu(app: AppState): void {
  resetFaces(app.session.faces);
  assignMenuSkins(app, app.session.profile);
}
/** Der eine Reset nach idle: Phase setzen, Positionen/Stände/Effekte zurück. */
function resetToIdle(app: AppState, phase: 'menu' | 'tourney', rng: Rng): void {
  const s = app.session;
  s.replayRecorder = null; s.localRng = null;
  s.match.phase = phase; s.daytime = 'noon'; resetPositions(app, rng); s.match.score = [0, 0]; s.match.sets = [0, 0];
  clearZoom(s.hud); s.fxState.confetti.length = 0;
  // stepMatch kehrt in menu/tourney früh zurück: Kosmetik klingt dort nie ab, also hier auf Null.
  for (const b of s.match.blobs) { b.cos.shrinkT = 0; b.cos.wob = 0; b.cos.wobT = 0; b.cos.sway = 0; b.wobV = 0; b.swayV = 0; }
}
export function toMainMenu(app: AppState, deps: Pick<SessionDeps, 'rng' | 'openMenu' | 'recordBotWatchTime'>): void {
  if (app.session.mode === 'bots') deps.recordBotWatchTime?.();
  app.session.botIdentities = [null, null]; app.session.botsPrepared = false;
  app.session.tour.stage = 'setup'; resetToIdle(app, 'menu', deps.rng);
  enterMenu(app);
  deps.openMenu('start');
}
export function leaveTournament(app: AppState, deps: Pick<SessionDeps, 'rng' | 'openMenu'>): void { toMainMenu(app, deps); }
/** Spielplan zeigen (nach Turnier-Match oder Spielende im Turnier). */
export function showTournament(app: AppState, deps: Pick<SessionDeps, 'rng' | 'showTournamentUi'>): void {
  resetToIdle(app, 'tourney', deps.rng);
  deps.showTournamentUi();
}
