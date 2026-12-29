import { playtestLevel } from './playtest';
import { peopleSide } from '../config/team';
import { paintTeam, replayMates, teamMatch } from './team-match';
import { offRecord, runMatch, runOutcome, type RunOutcome } from './run-match';
import { matchArena } from '../config/arenas';
import { DEFAULT_BALL, equippedBall, legacyBallIndex } from '../data/balls';
import type { BotIdentity } from '../profile/bot-identity';
import { inputConflict, padFallback, type InputEnvironment, type PadFallbackFacts, type PadFallbackNotice } from '../profile/player-slots';
import * as R from '../config/rules';
import { COLORS, fallbackColor, type ColorName } from '../data/colors';
import { daytimeAtSet, pickDaytime, setDaytimes, type Daytime } from '../data/daytime';
import type { SeasonId } from '../data/seasons';
import { levelFor, shownEconomy } from '../profile/economy';
import { pointPlayed } from '../profile/settle';
import { resetPositions as simResetPositions, restartMatch, stepMatch } from '../sim/match';
import { seededRng, type Rng } from '../sim/rng';
import { overHoldTicks } from '../sim/rules';
import { checksumMatch } from '../sim/checksum';
import { resetMatchInPlace } from '../sim/snapshot';
import { ReplayRecorder } from './replay-recorder';
import { countryCode } from '../data/countries';
import { replayPublicIds, type ReplayDoc } from '../storage/replay-codec';
import type { Device, Profile, SkinRef } from '../config/types';
import type { PauseReason } from '../net/protocol';
import { hasIntent } from '../sim/input-intent';
import type { PlaceFrames } from '../sim/replay';
import type { InputFrame, MatchStats, Side } from '../sim/types';
import { ownedColors } from '../profile/colors';
import { matchParams } from '../tournament/run';
import type { SimEvent } from '../sim/events';
import { handleSimEvents, type EffectSinks } from './effects-bridge';
import { resetFaces, tickFaces } from './faces';
import { t } from '../i18n';
import { clearReason, clearZoom, showReason, showZoom, tickHud, syncPendingZoom, syncSetAnnouncement } from './hud-state';
import { resetCamera } from './camera';
import { beginResume, endResume, holdsLocal, holdsOnline } from './resume-countdown';
import { onlineMatch } from './online-match';
import { applyCustomRules, deviceLost, drawPersonalities, isBot, isLive, matchConfig, matchReplayRules, nameOf, resetMatchHud, ruleInputs, startPersonality, twoHumans, type PersonalityPick } from './match-rules';
export { bothNamed, customRulesOn, deviceLost, effCustom, effSets, effTarget, isBot, matchConfig, nameOf, ruleInputs, speedFactor, twoHumans } from './match-rules';
import { assignMenuSkins, assignSkins, localSkin, showsMenuFigure } from './skins';
import { restoreDeviceChoice, type AppState, type Session } from './state';
import { effectiveBotLevel } from './weekly-event';
import { careerMatch } from './career';
import { clearMatchVariant } from './match-variant';
import { careerRuleInputs } from '../profile/career';
import { isMatchPaused, isMatchRunning, isPausableOffline } from '../sim/phase-class';
import { keepOpenMatch, type OpenMatchSink } from './open-match';

/** What the session logic needs from the host (DOM, audio, fx, persistence). */
export interface SessionDeps {
  /** App-owned UTC clock decision, read only for a fresh match without a server ticket. */
  weekendFactor?(): number;
  inputEnvironment?(): InputEnvironment;
  showInputAssignments?(): void;
  /** #2572: saved pads not connected at a local start, see `PadAdapter.fallback`. */
  padFallback?(): PadFallbackFacts | null;
  /** #2572: tells the player which device a side uses now instead of its absent pad. */
  padFallbackNotice?(notices: readonly PadFallbackNotice[]): void;
  rng: Rng;
  replay?: { meta(): { id: string; createdAt: number; build: string }; save(doc: ReplayDoc): void };
  /** The seasons the scenery shows; a replay keeps those of its start (#2950). */
  seasons?(): readonly SeasonId[];
  /** Independent app-owned cosmetic entropy. Optional for headless hosts without cosmetic presentation. */
  generateBot?(): BotIdentity;
  /** App-owned draw of a bot personality (#1724); absent (headless hosts, tests), the queued draws are not renewed. */
  pickPersonality?: PersonalityPick;
  /** The words of each rule `r` changes, as the rule pills word them (#1823); absent (headless hosts), the match start names no career rule. */
  ruleWords?(r: R.RuleInputs): string[];
  burstConfetti(x: number, y: number, colors: string[], n: number): void;
  buzz(ms: number | number[]): void;
  /** `givenUp`: the match ended by the other player's give-up (#2410): the bracket advances, the match is no won match for the podium. */
  tourRecord(winIdx: number, ms: MatchStats, givenUp?: boolean): void;
  recordProfileGame(winIdx: number, ms: MatchStats): void;
  /** A local give-up (#2410) settles like a finished match: `giver` is the side that gave up, null when nobody wins (two players on one device). */
  recordGiveUp(giver: Side | null, ms: MatchStats): void;
  /** Persist partial spectator time before leaving; headless hosts may omit persistence. */
  recordBotWatchTime?(): void;
  saveStreak(level: number, st: { cur: number; best: number }): void;
  openMenu(kind: 'start' | 'pause'): void;
  closeMenu(): void;
  /** Host part of showTournament: close the menu, hide the menu button, release pointer lock, show the bracket. */
  showTournamentUi(): void;
  /** Briefly show the controls hint (only when people play). */
  flashControlHint(humans: boolean): void;
  /** Profile that plays on this side (null = none). */
  profileOf(side: Side): Profile | null;
  /** The server's booked gold and XP of a profile while its economy is live (#1983); null or absent: the profile's own stats. */
  serverEconomy?(profileId: string): { gold: number; xp: number } | null;
  /** The public profile id of a profile while it is the signed-in account's board profile (#2365); null or absent: none. A replay stores it. */
  publicIdOf?(profileId: string): string | null;
  /** The server ticket the next local bot match plays on (#1346); only a `bot` match takes it. Null or absent: the match seeds itself from `rng`. */
  ticket?: MatchTicketGrant | null;
  /** A ticketed match is over: its input log and the checksum of the state after its last tick. Never called for an abandoned match. */
  ticketEnded?(end: MatchTicketEnd): void;
  /** Keeps the open bot match of the profile (#2407): written at the start, at each point end, at each pause and on leaving. Absent: nothing is kept. */
  openMatch?: OpenMatchSink;
  /** A match of a Bonus Run ended or was given up (#2976): the run stores it before the open match goes. */
  runEnded?(outcome: RunOutcome): void;
}

/** The modes whose local matches play on a server ticket (#1346): against a bot, between two players, in a tournament. Never bot-vs-bot, the attract match or online. */
export type TicketMode = 'bot' | '2p' | 'tournament';
export const isTicketMode = (m: R.GameMode): m is TicketMode => m === 'bot' || m === '2p' || m === 'tournament';

/** What the server fixed for a match: the seed and the scene frame it starts on. */
export interface MatchTicketGrant { id: string; seed: number; initialFrame: number; weekendFactor?: number }
/** `giveUp` (#2410): the log stops at a give-up, not at a game over; `seat` is the side that gave up (null: two players on one device). */
export interface MatchTicketEnd { id: string; frames: ReadonlyArray<readonly [InputFrame, InputFrame]>; checksum: number; giveUp?: { seat: Side | null } }

// Dependency groups: each session function takes only its group, so callers and tests build only what they use.
/** Everything that starts or restarts a match: seeds, identities, input hints, replay capture. */
export type MatchStartDeps = Pick<SessionDeps, 'rng' | 'seasons' | 'profileOf' | 'serverEconomy' | 'publicIdOf' | 'generateBot' | 'pickPersonality' | 'inputEnvironment' | 'padFallback' | 'padFallbackNotice' | 'showInputAssignments' | 'replay' | 'ticket' | 'weekendFactor' | 'ruleWords' | 'openMatch'>;
export type StartOrRestartDeps = MatchStartDeps & Pick<SessionDeps, 'showTournamentUi'>;
export type StartMatchDeps = MatchStartDeps & Pick<SessionDeps, 'closeMenu' | 'flashControlHint'>;
/** What a finished match reports out: effects, profile and tournament records, streak, replay save. */
export type GameOverDeps = Pick<SessionDeps, 'burstConfetti' | 'buzz' | 'tourRecord' | 'recordProfileGame' | 'saveStreak' | 'replay' | 'ticketEnded' | 'openMatch' | 'runEnded'>;
/** A local give-up: the settlement of the end, streak, and the closing of the pause menu. */
export type GiveUpDeps = Pick<SessionDeps, 'tourRecord' | 'recordGiveUp' | 'saveStreak' | 'closeMenu' | 'ticketEnded' | 'openMatch' | 'runEnded'>;
/** Leaving a match for the main menu. */
export type MenuExitDeps = Pick<SessionDeps, 'rng' | 'openMenu' | 'recordBotWatchTime' | 'openMatch'>;

/** Deliberate setup entry only; rendering and Settings/Profile return paths never call this. A career match dresses the bot as its opponent (#1725). */
export function prepareBotIdentities(app: AppState, generate?: () => BotIdentity): void {
  app.session.botIdentities = newBotIdentities(app, generate);
  app.session.botsPrepared = true;
}
function newBotIdentities(app: AppState, generate?: () => BotIdentity): Session['botIdentities'] {
  const career = careerMatch(app.session) ?? runMatch(app.session)?.rival.person, bots: Session['botIdentities'] = [null, null];
  if (career) bots[1] = { name: t(career.nameKey), skin: { id: career.skin.id, parts: [...career.skin.parts] } };
  else for (const i of [0, 1] as const) if (isBot(app, i) && generate) {
    const b = generate();
    bots[i] = { name: b.name, skin: { id: b.skin.id, parts: [...b.skin.parts] } };
  }
  return bots;
}
/** The identities prepared for the next start fit its sides: the start takes them instead of drawing new ones. */
const botsReady = (app: AppState): boolean => app.session.botsPrepared && app.session.botIdentities.every((b, i) => !!b === isBot(app, i));

/**
 * The two skins the first frame of a local match started now would show, by the rules of `newGame`; changes nothing (#2648).
 * `peekBot` returns the identities the next `generateBot` calls will return, without taking them.
 */
export function startSkins(app: AppState, deps: Pick<MatchStartDeps, 'profileOf'>, peekBot?: () => BotIdentity): [SkinRef, SkinRef] {
  const bots = botsReady(app) ? app.session.botIdentities : newBotIdentities(app, peekBot);
  return [localSkin(app, 0, bots, deps.profileOf), localSkin(app, 1, bots, deps.profileOf)];
}

export function resetPositions(app: AppState, rng: Rng): void { simResetPositions(app.session.match, matchConfig(app), rng); }

/**
 * Colours of the two sides from the picks. Does nothing outside the menu phase: a match keeps the colours it started with (#2739).
 * The menu figure is the active profile itself, so it wears the profile's colour in every mode (#2965); `resolvedColor` keeps the side's own.
 */
export function applyColors(app: AppState, reroll: boolean, rng: Rng): void {
  if (!showsMenuFigure(app)) return;
  resolveColors(app, reroll, rng);
  const { profile, resolvedColor: [side0, side1], match: { blobs } } = app.session;
  if (!profile) return;
  paintBlob(blobs[0], profile.color);
  if (side1 === profile.color) paintBlob(blobs[1], side0 as ColorName);   // still never the same colour for both
}
const paintBlob = (b: { color: string; light: string }, c: ColorName): void => { [b.color, b.light] = COLORS[c]; };

/** The colour a side plays in: in the menu phase the resolved pick, which the menu figure need not wear (#2965). */
export function sideColor(app: AppState, side: Side): string {
  const s = app.session, c = showsMenuFigure(app) ? s.resolvedColor[side] : null;
  return c ? COLORS[c][0] : s.match.blobs[side].color;
}

// resolved colours ("random" rolls again only at game start, never the same colour for both)
function resolveColors(app: AppState, reroll: boolean, rng: Rng): void {
  const s = app.session, resolvedColor = s.resolvedColor, blobs = s.match.blobs;
  // Bot vs Bot: both bots roll at match start; the saved picks stay untouched (their pickers are hidden)
  const choice = s.mode === 'bots' ? ['random', 'random'] : [s.playerColor, runMatch(s)?.rival.color ?? s.botColorChoice];
  // Local bot and two-player matches draw from the host profile's owned colours; bots, online and tournaments keep the catalogue,
  // pattern skins included (#1273, maintainer decision 2026-11-21)
  const keys = s.mode === 'bot' || s.mode === '2p' ? ownedColors(s.profile) : Object.keys(COLORS) as ColorName[];
  for (let i = 0; i < 2; i++) {   // fixed picks first; one outside the pool becomes the first unused pool colour
    if (choice[i] === 'random') continue;
    let c = choice[i] as ColorName;
    if (!keys.includes(c)) {
      const taken = [choice[1 - i], i === 1 ? resolvedColor[0] : null];
      c = fallbackColor(taken, keys) ?? keys[0];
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
  if (resolvedColor[0] === resolvedColor[1]) {   // can only happen when both are random
    const pool = keys.filter(k => k !== resolvedColor[0]); resolvedColor[1] = pool[Math.floor(rng.next() * pool.length)];
  }
  for (let i = 0; i < 2; i++) paintBlob(blobs[i], resolvedColor[i] as ColorName);
}

/** Set start: new time of day (or the test pin); stays fixed until the set ends. */
export function pickSetDaytime(app: AppState): void {
  const s = app.session;
  s.daytime = s.daytimePin ?? daytimeAtSet(s.setDaytimes, s.match);
}

/** The host's sky while an online match runs; null in any other state, so every end of the match gives the local sky back. */
export function onlineSky(s: Session): { daytime: Daytime; seasons: readonly SeasonId[] } | null {
  return s.mode === 'online' && isLive(s.online.phase) ? { daytime: s.daytime, seasons: s.online.seasons } : null;
}

/** The seasons the running match brings along: the host's online, those of its start when it goes on after a reload (#2950). */
export const matchSeasons = (s: Session): readonly SeasonId[] | undefined => onlineSky(s)?.seasons ?? s.resumedSeasons ?? undefined;

export function newGame(app: AppState, deps: MatchStartDeps): boolean {
  const s = app.session, blobs = s.match.blobs, { tour, devs } = s, team = teamMatch(s);
  if (team) try { matchConfig(app); } catch { return false; }   // its code is not loaded (#3000): no match rather than one against one
  restoreDeviceChoice(s);   // #2715: a stand-in of the last start is no choice; this start runs the fallback again
  let padNotices: readonly PadFallbackNotice[] = [], padDevices: readonly [Device, Device] | null = null;
  if (twoHumans(app) && !team) {   // four places get their devices from their own set-up (#3000)
    const chosen = s.mode === 'tournament' && tour.cur ? [tour.cur.a.device, tour.cur.b.device] as const : [devs[0], devs[1]] as const;
    const env = { ...(deps.inputEnvironment?.() ?? { hasFine: true, hasCoarse: true, hasTilt: true, gamepads: 0 }), localCoop: true };
    // #2572: a side whose saved pad is absent plays this start on a free pad or its default device; the saved claim stays.
    const fallback = padFallback(chosen, deps.padFallback?.() ?? null, env);
    if (inputConflict(fallback.devices, env)) {
      deps.showInputAssignments?.();
      return false;
    }
    padNotices = fallback.notices;
    padDevices = fallback.devices;
  }
  s.resumedSeasons = null;
  s.resumedRules = null;   // a new match plays by the live settings, never by the rules of a continued one (#2407)
  // #1724: the pair this start plays comes from the first queued draw, the one its ticket was asked for (app/local-tickets);
  // a start with a bot consumes it and queues a new draw behind the one the spare ticket was asked for.
  s.personality = startPersonality(s, s.personalityDraws[0]);
  if ((s.mode === 'bot' || s.mode === 'bots') && !s.attract && deps.pickPersonality) s.personalityDraws = [s.personalityDraws[1], drawPersonalities(deps.pickPersonality)];
  if (!botsReady(app)) prepareBotIdentities(app, deps.generateBot);
  s.botsPrepared = false;
  resetMatchHud(app);
  if (s.mode === 'tournament') {
    const p = matchParams(tour, deps.rng, pl => ownedColors((pl.profileId ? s.profiles.find(q => q.id === pl.profileId) : null) ?? s.profile));
    for (let i = 0; i < 2; i++) { const c = COLORS[p.colors[i]]; blobs[i].color = c[0]; blobs[i].light = c[1]; }
    devs[0] = p.devices[0]; devs[1] = p.devices[1];
  } else {
    // Career and weekly event start without the setup, so the pick can still be side 0's of a local two-player match (#2776).
    if (s.mode === 'bot') s.playerColor = deps.profileOf(0)?.color ?? s.playerColor;
    resolveColors(app, true, deps.rng);   // a rematch starts outside the menu phase
    paintTeam(s);
  }
  // A profile renamed during the last match plays under its new name from here on (#2776); a guest keeps the typed name.
  if (s.mode === 'bot' || s.mode === '2p') for (const i of [0, 1] as const) s.playerNames[i] = deps.profileOf(i)?.name ?? s.playerNames[i];
  if (padDevices) for (const i of [0, 1] as const) if (padDevices[i] !== devs[i]) { s.padStandIn[i] = { chosen: devs[i], played: padDevices[i] }; devs[i] = padDevices[i]; }
  if (padNotices.length) deps.padFallbackNotice?.(padNotices);
  resetFaces(s.faces); resetFaces(s.mateFaces);
  resetCamera(s.camera);   // no wardrobe zoom (and no tween back) in a match
  // Reset sim leftovers in place; retain the scene clock and record its starting frame.
  const ticket = isTicketMode(s.mode) && !s.attract && !team ? deps.ticket ?? null : null;   // only a local bot, 2p or tournament match plays on a server ticket (#1346)
  if (s.mode === 'tournament' && tour.cur) { if (ticket) tour.cur.m.ticketId = ticket.id; else delete tour.cur.m.ticketId; }   // the podium registration lists it
  const initialFrame = ticket ? ticket.initialFrame : s.match.frame;
  resetMatchInPlace(s.match);
  s.match.frame = initialFrame;
  s.localRng = seededRng(ticket ? ticket.seed : Math.floor(deps.rng.next() * 0x100000000));
  const seed = s.localRng.state() >>> 0;
  s.ticketLog = ticket ? { id: ticket.id, frames: [] } : null;
  const recorder = deps.replay && !s.attract ? new ReplayRecorder() : null;   // the attract match records nothing
  // Metadata is completed below once skins and ball style have been assigned.
  const replayRules = matchReplayRules(s);
  const career = careerMatch(s) ?? runMatch(s)?.rival;
  s.arena = s.attract ? undefined : career?.arena ?? matchArena(replayRules.custom, seed);
  s.matchIdentity++;
  s.weekendFactor = ticket ? ticket.weekendFactor ?? 1 : deps.weekendFactor?.() ?? 1;
  s.botWatchRecordedSeconds = 0; s.inputSeen = [false, false];
  assignSkins(app, deps.profileOf);
  for (const i of [0, 1] as const) s.ballBySide[i] = isBot(app, i) ? DEFAULT_BALL : equippedBall(deps.profileOf(i));
  for (const i of [0, 1] as const) { const p = deps.profileOf(i); s.playerLevels[i] = p ? levelFor(shownEconomy(deps.serverEconomy?.(p.id), s.stats[p.id]).xp) : null; s.playerCountries[i] = p ? p.country : null; }
  s.lastAwards = [null, null]; s.giveUp = null;
  newGameFx(app, deps);
  const fixed = s.daytimePin ?? (s.attract ? 'noon' : career?.daytime);   // the attract match keeps the time of day of the menus
  s.setDaytimes = fixed ? [fixed] : setDaytimes(replayRules, seed, () => pickDaytime(deps.rng));
  pickSetDaytime(app);
  s.replayRecorder = null;
  if (recorder && deps.replay && playtestLevel(s) === null) try {   // no replay of a playtest (#2982): a later version may not know its moves
    recorder.start(seed, replayRules, { ...deps.replay.meta(), scenery: { arena: s.arena, daytime: s.daytime, later: s.setDaytimes.slice(1), seasons: [...(deps.seasons?.() ?? [])] }, initialFrame, names: [nameOf(app, 0), nameOf(app, 1)], countries: s.playerCountries.map(c => c === null ? null : countryCode(c, 'XX')) as [string | null, string | null], skins: s.skins, faces: s.faces,
      ...replayPublicIds(([0, 1] as const).map(i => { const p = isBot(app, i) ? null : deps.profileOf(i); return p ? deps.publicIdOf?.(p.id) ?? null : null; }) as [string | null, string | null]),
      ...(s.mode === 'tournament' && tour.cur ? { tournament: { round: tour.cur.m.label, matchIndex: tour.order.indexOf(tour.cur.m) } } : {}),
      ...tournamentOwnSide(s, deps.profileOf),
      ...replayMates(s),
      colors: blobs.slice(0, 2).map(b => [b.color, b.light]) as [[string, string], [string, string]],   // a rematch of four starts with all of them on the court
      ballStyle: legacyBallIndex(s.ballBySide[0]), ballBySide: [...s.ballBySide] }, s.localRng);
    s.replayRecorder = recorder;
  } catch (error) { replayFailed(s, error); }
  restartMatch(s.match, matchConfig(app), s.localRng);
  paintTeam(s);   // the teammates stand on the court from here on
  keepOpenMatch(app, deps.openMatch);   // a reload before the first point continues from here (#2407)
  return true;
}
/**
 * #2641: the side of the profile that is active on this device, only in a tournament match and only when exactly one seat is that profile.
 * A guest seat has no profile; the same profile on both seats, a second device profile against a guest, or no active profile gives nothing,
 * so the replay row stays neutral. The comparison is by profile id, never by name.
 */
function tournamentOwnSide(s: Session, profileOf: (side: Side) => Profile | null): { ownSide?: Side } {
  const active = s.profile?.id;
  if (s.mode !== 'tournament' || !s.tour.cur || !active) return {};
  const mine = ([0, 1] as const).filter(i => profileOf(i)?.id === active);
  return mine.length === 1 ? { ownSide: mine[0] } : {};
}
/** Countdown zoom text; equipment is snapshotted by the match start. A career boss names its rules under it (#1725) in the rule pills' words (#1823). */
function newGameFx(app: AppState, deps: Pick<MatchStartDeps, 'ruleWords'>): void {
  showZoom(app.session.hud, '3', '#ffffff');
  const career = careerMatch(app.session), words = career && deps.ruleWords ? deps.ruleWords(careerRuleInputs(career)) : [];
  if (career && words.length) showReason(app.session.hud, [t(career.nameKey), ...words].join(' · '));
}
/** Automatic bot rematch: start a fresh seeded match after the sim emits matchRestarted. */
export function onMatchRestarted(app: AppState, deps: Pick<MatchStartDeps, 'rng' | 'generateBot' | 'profileOf' | 'serverEconomy' | 'replay' | 'seasons' | 'weekendFactor' | 'ruleWords' | 'openMatch'>): void {
  prepareBotIdentities(app, deps.generateBot);
  newGame(app, deps);
}

// Game end: host part of gameOver (sim/rules.ts gameOverSim sets the state). `ms` = match stats (unchanged after the game-end tick, #14).
export function gameOver(app: AppState, idx: Side, ms: MatchStats, deps: GameOverDeps): void {
  const s = app.session;
  if (s.mode === 'online') s.replayRecorder = null;
  const ticket = s.ticketLog; s.ticketLog = null;
  if (runMatch(s)) deps.runEnded?.(runOutcome(s));   // first the run, then its match: a reload in between finds the match unfinished, never a win lost (#2976)
  if (s.mode === 'bot' && !s.attract && !teamMatch(s)) deps.openMatch?.clear();   // the match is finished: nothing is open any more (#2407)
  if (ticket && isTicketMode(s.mode)) deps.ticketEnded?.({ id: ticket.id, frames: ticket.frames, checksum: checksumMatch(s.match) >>> 0 });
  if (s.replayRecorder) {
    const recorder = s.replayRecorder; s.replayRecorder = null;
    try { const doc = recorder.finish(s.match); if (!runMatch(s)) deps.replay?.save(doc); }
    catch (error) { replayFailed(s, error); }
  }
  matchEndEffects(app, idx, deps);
  settleMatchEnd(app, idx, ms, deps);
}

/** What the court shows and does at the end of a played match: the winner's zoom text, confetti and a buzz. A give-up has none of them. */
function matchEndEffects(app: AppState, idx: Side, deps: Pick<GameOverDeps, 'burstConfetti' | 'buzz'>): void {
  const s = app.session, blobs = s.match.blobs, hud = s.hud;
  const who = nameOf(app, idx).toUpperCase();
  const txt = t('hud.gameWin', { name: who });
  showZoom(hud, txt, blobs[idx].color, true, who);
  clearReason(hud);
  // No confetti on a loss (#2162): the result after a defeat is no party.
  if (!deviceLost(app, idx)) deps.burstConfetti(blobs[idx].x, blobs[idx].y - 60, [blobs[idx].color, blobs[idx].light, '#ffffff'], 90);
  deps.buzz([60, 40, 60]);
}

/** The records of a played match end: the tournament bracket, the profile settlement and the bot streak. */
function settleMatchEnd(app: AppState, winner: Side, ms: MatchStats, deps: Pick<GameOverDeps, 'tourRecord' | 'recordProfileGame' | 'saveStreak'>): void {
  const s = app.session;
  if (s.mode === 'tournament') deps.tourRecord(winner, ms);
  if (!s.attract && !teamMatch(s)) deps.recordProfileGame(winner, ms);   // a team match (#3000) pays nothing
  if (s.mode === 'bot') saveBotStreak(app, winner, deps);
}
function saveBotStreak(app: AppState, winner: Side | null, deps: Pick<GameOverDeps, 'saveStreak'>): void {
  const s = app.session, level = effectiveBotLevel(s), st = s.streaks[level];
  if (offRecord(s)) return;
  if (winner === 0) { st.cur++; st.best = Math.max(st.best, st.cur); } else st.cur = 0;
  deps.saveStreak(level, st);
}

/**
 * The player gives up a paused local match (#2410): it ends as a real result with the score as it stands, settled once like a
 * played one. `giver` is the side that gives up: the human (seat 0) in a bot match, the side of the people in a
 * team match (nobody when there are people on both sides), the named player in a tournament (a seat is
 * required), nobody in a two-player match on one device (nobody wins). Spectator, online and attract matches have no give-up.
 * Plays no win effects and keeps no replay. A ticketed match uploads its log up to the pause with the give-up flag, the checksum
 * of the state before the pause (the pause itself is no tick). True when the match ended here; false for anything else, so a
 * second click settles nothing again.
 */
export function giveUp(app: AppState, deps: GiveUpDeps, giver: Side | null): boolean {
  const s = app.session, from = s.pausedFrom;
  if (!givesUpHere(app)) return false;
  if (!pointPlayed(s.match)) return false;   // before the first point nothing counts: the host leaves instead (`giveUpLeaves`)
  if (from === null) return false;
  const team = teamMatch(s);
  const by = team ? peopleSide(team.bots) : s.mode === 'bot' ? 0 : s.mode === 'tournament' ? giver : null;
  if (s.mode === 'tournament' && by === null) return false;
  if (runMatch(s)) deps.runEnded?.({ ...runOutcome(s), end: 'gaveUp' });
  if (s.mode === 'bot' && !team) deps.openMatch?.clear();   // a given-up match is no open match (#2407)
  s.replayRecorder = null; s.localRng = null;   // no replay of a match that was not played out
  const ticket = s.ticketLog; s.ticketLog = null;
  s.giveUp = { giver: by };
  s.match.phase = from; const checksum = checksumMatch(s.match) >>> 0; s.match.phase = 'over';
  s.match.autoRestart = overHoldTicks(s.mode);   // after the checksum, which covers it: the board stands as long as after a played end (#2782)
  if (ticket && isTicketMode(s.mode)) deps.ticketEnded?.({ id: ticket.id, frames: ticket.frames, checksum, giveUp: { seat: by } });
  clearZoom(s.hud); clearReason(s.hud);
  deps.closeMenu();
  const winner = by === null ? null : by === 0 ? 1 : 0;
  if (s.mode === 'tournament' && winner !== null) deps.tourRecord(winner, s.match.stats, true);
  if (!team) deps.recordGiveUp(by, s.match.stats);
  if (s.mode === 'bot') saveBotStreak(app, winner, deps);
  return true;
}

export { pointPlayed };
/** A paused, running local match of a mode that can give up (#2410): spectators, online, the attract match and a result have none. */
function givesUpHere(app: AppState): boolean {
  const s = app.session, from = s.pausedFrom;
  if (s.attract || s.match.phase !== 'paused' || from === null || !isMatchRunning(from)) return false;
  return s.mode === 'bot' || s.mode === '2p' || s.mode === 'tournament';
}
/**
 * A give-up in a match without a played point is no give-up (maintainer decision on #2410): no game, no loss, no reward, no log
 * uploaded. The host takes the leave path of today (`toMainMenu`) instead.
 */
export const giveUpLeaves = (app: AppState): boolean => givesUpHere(app) && !pointPlayed(app.session.match);

/** Recording is optional: a failed replay must never interrupt the match or its awards. */
function replayFailed(session: Session, error: unknown): void {
  session.replayRecorder = null;
  console.warn('Replay recording failed', error);
}

export interface TickDeps {
  rng: Rng;
  /** One input per side, or per place in a team match (#3000). */
  controls(): PlaceFrames;
  /** Decor updates (clouds, gimmicks, particles, confetti); they already get the new frame number. */
  updateDecor(tickFrame: number): void;
  /** Events of a local (non-online) tick, before the effects run; cosmetic observers only, they must not touch the sim. */
  onEvents?(events: readonly SimEvent[]): void;
  sinks: EffectSinks;
  /** Keeps the open bot match at each point end (#2407). */
  openMatch?: Pick<OpenMatchSink, 'write'>;
  /** The numbers after a pause appear without their zoom. */
  reducedMotion?(): boolean;
}
export function tickGame(app: AppState, deps: TickDeps): void {
  const { match, hud } = app.session;
  // Legacy order: frame++ and read inputs, then decor, then physics. stepMatch does frame++ itself;
  // decor runs before it and so already gets the new frame number.
  deps.updateDecor(match.frame + 1);
  const still = deps.reducedMotion?.() ?? false;
  // The countdown after a pause (#2966) holds the match. Its input goes nowhere: it is read each tick, so no jump waits for the start.
  if (app.session.mode !== 'online' && holdsLocal(app, deps.sinks, still)) { deps.controls(); return; }
  // HUD texts (zoom wobble, messages) and faces stand still during pause
  if (match.phase !== 'paused' && !app.session.resume) { if (tickHud(hud)) deps.sinks.matchPointSound?.(); tickFaces(app.session.faces); tickFaces(app.session.mateFaces); }
  if (app.session.mode === 'online') {
    deps.sinks.trackOnlineStreak?.();
    app.session.replayRecorder = null; app.session.localRng = null; app.session.ticketLog = null;
    for (const e of onlineMatch(app).tick(deps)) deps.sinks.onMatchEnd?.(e);
    deps.sinks.trackOnlineStreak?.();
    if (holdsOnline(app, deps.sinks, still)) { deps.controls(); return; }
  }
  else if (match.phase !== 'paused') {
    const inputs = deps.controls();
    if (isMatchPaused(match.phase)) return;   // a gamepad is read in there and paused the match (#3066): this tick is not stepped, so no log may get its frame
    for (const i of [0, 1] as const) if (!app.session.inputSeen[i] && hasIntent(inputs[i])) app.session.inputSeen[i] = true;
    const events = stepMatch(match, matchConfig(app), inputs, app.session.localRng ?? deps.rng);
    try { app.session.replayRecorder?.record(inputs, events, match); }
    catch (error) { replayFailed(app.session, error); }
    app.session.ticketLog?.frames.push([{ ...inputs[0] }, { ...inputs[1] }]);
    if (events.some(e => e.kind === 'point' && e.ends !== 'game')) keepOpenMatch(app, deps.openMatch);
    deps.onEvents?.(events);
    handleSimEvents(events, deps.sinks);
  }
  syncSetAnnouncement(hud, R.setBreakTicks(ruleInputs(app.session)), match.timer);
  syncPendingZoom(hud, match.phase, match.timer);
}

export function pauseGame(app: AppState, deps: Pick<SessionDeps, 'openMenu' | 'openMatch'>, reason: PauseReason = 'menu'): void {
  const s = app.session;
  if (s.attract) return;   // the attract match is scenery: nothing to pause
  if (s.mode === 'online') {   // a net event over the runner: `match.phase` stays, it is in the checksum
    if (!isMatchRunning(s.match.phase) || !isLive(s.online.phase)) return;
    onlineMatch(app).pause(reason); deps.openMenu('pause');
    return;
  }
  if (!isPausableOffline(s.match.phase)) return;
  endResume(app);
  s.pausedFrom = s.match.phase; s.match.phase = 'paused'; deps.openMenu('pause');
  keepOpenMatch(app, deps.openMatch);   // a hidden tab pauses: a reload or a closed tab then finds the exact tick (#2407)
}
export function resumeGame(app: AppState, deps: Pick<SessionDeps, 'closeMenu'>): void {
  const s = app.session;
  if (s.mode === 'online') { onlineMatch(app).resume(); deps.closeMenu(); return; }
  if (s.match.phase !== 'paused') return;
  s.match.phase = s.pausedFrom!; beginResume(app); deps.closeMenu();
}

export function startOrRestart(app: AppState, deps: StartOrRestartDeps): void {
  if (app.session.mode === 'online' || app.session.attract) return;   // a rematch is a new handshake; the attract match restarts itself
  if (app.session.match.phase === 'over') { if (app.session.mode === 'tournament') showTournament(app, deps); else newGame(app, deps); }
}
export function startMatch(app: AppState, deps: StartMatchDeps): void {
  const s = app.session;
  if (s.match.phase === 'paused') { resumeGame(app, deps); return; }
  if (!newGame(app, deps)) return;
  deps.closeMenu();
  deps.flashControlHint(s.mode !== 'bots');
}
/** Reset the menu figure: neutral face, active profile's skin on side 0, default on side 1, the picked colours. */
function enterMenu(app: AppState, rng: Rng): void {
  resetFaces(app.session.faces); resetFaces(app.session.mateFaces);
  assignMenuSkins(app, app.session.profile);
  applyColors(app, false, rng);
}
/** The one reset to idle: set the phase, reset positions/scores/effects. */
function resetToIdle(app: AppState, phase: 'menu' | 'tourney', rng: Rng): void {
  const s = app.session;
  s.replayRecorder = null; s.localRng = null; s.ticketLog = null;   // an abandoned ticket just expires: nothing is uploaded, nothing booked
  s.giveUp = null; s.resume = null;
  s.match.phase = phase; s.arena = undefined; s.daytime = 'noon'; s.setDaytimes = ['noon']; resetPositions(app, rng); s.match.score = [0, 0]; s.match.sets = [0, 0];
  clearZoom(s.hud); s.fxState.confetti.length = 0;
  // stepMatch returns early in menu/tourney: cosmetics never decay there, so zero them here.
  for (const b of s.match.blobs) { b.cos.shrinkT = 0; b.cos.wob = 0; b.cos.wobT = 0; b.cos.sway = 0; b.wobV = 0; b.swayV = 0; }
}
export function toMainMenu(app: AppState, deps: MenuExitDeps): void {
  const attract = endAttract(app.session);
  if (!attract && app.session.mode === 'bots') deps.recordBotWatchTime?.();
  // Leaving a bot match for the menu abandons it, as before; only a reload, a closed tab or a hidden tab keeps it open (#2407).
  // The mode alone does not say which match is left: after an online match it is `bot` again, but no local match (`localRng`) is on court (#2778).
  // A match of a Bonus Run stays open: abandoned, it would be due again from its first point (#2976).
  // A team match (#3000) is never kept, so it leaves the open match of another mode alone.
  if (!attract && app.session.mode === 'bot' && !teamMatch(app.session) && app.session.localRng) { if (runMatch(app.session)) keepOpenMatch(app, deps.openMatch); else deps.openMatch?.clear(); }
  app.session.resumedRules = null; app.session.resumedSeasons = null;
  clearMatchVariant(app.session);
  applyCustomRules(app);
  app.session.botIdentities = [null, null]; app.session.botsPrepared = false;
  restoreDeviceChoice(app.session);   // the setup shows the saved choice, not the stand-in of the left match (#2715)
  app.session.tour.stage = 'setup'; resetToIdle(app, 'menu', deps.rng);
  enterMenu(app, deps.rng);
  deps.openMenu('start');
}
/**
 * Attract match behind onboarding (#1240): a normal bots match with fresh random bots that writes nothing. The saved
 * mode stays in `attract.prevMode`, so settings never save 'bots'; liveness, pause and restart treat it as scenery.
 */
export function startAttract(app: AppState, deps: MatchStartDeps): void {
  const s = app.session;
  if (s.attract) return;
  s.attract = { prevMode: s.mode };
  s.mode = 'bots';
  prepareBotIdentities(app, deps.generateBot);
  newGame(app, deps);
}
/** Ends the attract match: the saved mode returns and the idle home scene shows, as after leaving a match. */
export function stopAttract(app: AppState, rng: Rng): void {
  if (!endAttract(app.session)) return;
  app.session.botIdentities = [null, null]; app.session.botsPrepared = false;
  resetToIdle(app, 'menu', rng);
  enterMenu(app, rng);
}
/** Gives the saved mode back; true when an attract match was running. */
function endAttract(s: Session): boolean {
  if (!s.attract) return false;
  s.mode = s.attract.prevMode; s.attract = null;
  return true;
}
/** Show the bracket (after a tournament match or game end in a tournament). */
export function showTournament(app: AppState, deps: Pick<SessionDeps, 'rng' | 'showTournamentUi'>): void {
  resetToIdle(app, 'tourney', deps.rng);
  deps.showTournamentUi();
}
