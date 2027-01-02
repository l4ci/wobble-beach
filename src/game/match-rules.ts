import { BOT_PERSONALITIES, CLASSIC_PAIR, type BotPersonalityId } from '../config/bot-personality';
import * as R from '../config/rules';
import { MOVES_STANDARD } from '../config/moves';
import { courtSide, peopleSide } from '../config/team';
import { TEAM_VERSION } from '../sim/tower-port';
import { teamMatch, teamName } from './team-match';
import { configFromRules, type ReplayRules } from '../sim/replay';
import { playtestLevel, playtestMoves } from './playtest';
import { runMatch } from './run-match';
import type { MatchConfig, Side } from '../sim/types';
import { eventRuleInputs } from '../config/weekly-event';
import { clearMessage } from './hud-state';
import type { ReplayDoc } from '../storage/replay-codec';
import { replayOwnSide } from '../storage/replay-own-side';
import type { AppState, OnlinePhase, Session } from './state';
import { botEvent, effectiveBotLevel } from './weekly-event';
import { careerMatch } from './career';
import { careerRuleInputs } from '../profile/career';

// Leaf of game/: the rule inputs and match config both session and online-match read. Imports neither of them.

// ---------- Rules: thin wrappers around config/rules.ts; inputs come from the session ----------
/** Online: the handshake rules, never the local settings (they survive the match untouched). */
export function ruleInputs(s: Session): R.RuleInputs {
  if (s.mode === 'online') return s.online.rules;
  // A continued match (#2407) plays the rules it started with, even when the settings, a career step or the event week moved on.
  if (s.resumedRules) { const { mode, custom, turbo, setsMode, run } = s.resumedRules; return { mode, custom: { ...custom }, turbo, setsMode, ...(run ? { run } : {}) }; }
  // A weekly-event match plays the event's rules, a career match its opponent's (#1725), never the local settings.
  const event = botEvent(s), career = careerMatch(s);
  if (event) return eventRuleInputs(event, 'bot');
  if (career) return careerRuleInputs(career);
  // A playtest match (#2982) plays the standard rules, one set: its votes must not depend on somebody's Custom rules.
  if (playtestLevel(s) !== null) return { mode: s.mode, custom: { ...R.CUSTOM_DEFAULT }, turbo: false, setsMode: 1, moves: playtestMoves(s) };
  // So does a match of two against two (#3000).
  const team = teamMatch(s);
  if (team) return { mode: s.mode, custom: { ...R.CUSTOM_DEFAULT }, turbo: false, setsMode: 1, moves: MOVES_STANDARD, team: { v: TEAM_VERSION, bots: team.bots, ...(team.own !== null && { own: team.own }) } };
  // A Bonus Run (#2976) has its own rules only; what the player set for other matches would undo its limits.
  const run = runMatch(s);
  if (run) return { mode: 'bot', custom: { ...R.CUSTOM_DEFAULT }, turbo: false, setsMode: 1, run: run.rules };
  // A tournament plays by the copy its run took at the start (#1667), never the live shared set.
  if (s.mode === 'tournament') return { mode: s.mode, custom: s.tour.rules, turbo: s.turbo, setsMode: s.setsMode };
  // The attract match behind onboarding is scenery: it never plays by the saved Custom rules.
  return { mode: s.mode, custom: s.attract ? { ...R.CUSTOM_DEFAULT } : s.custom, turbo: s.turbo, setsMode: s.setsMode };
}
export function customRulesOn(app: AppState): boolean { return R.customOn(ruleInputs(app.session)); }
/** Effective custom rules, null while the standard rules apply. */
export function effCustom(app: AppState): R.CustomRules | null { const r = ruleInputs(app.session); return R.customOn(r) ? r.custom : null; }
export function speedFactor(app: AppState): number { return R.speedFactor(ruleInputs(app.session)); }
export function effTarget(app: AppState): number { return R.effTarget(ruleInputs(app.session)); }
export function effSets(app: AppState): number { return R.effSets(ruleInputs(app.session)); }
/** Keeps the session's ball radius and touch limit for render and scene hit tests; the sim reads them from `matchConfig`. */
export function applyCustomRules(app: AppState): void { const s = app.session; s.ballR = R.effBallR(ruleInputs(s)); s.maxTouches = R.effMaxTouches(ruleInputs(s)); }

/** Two local players at one device. Online there is one: the other side is across the net (HUD names: `bothNamed`). */
export function twoHumans(app: AppState): boolean { const m = app.session.mode; return m === '2p' || m === 'tournament'; }
/** Both sides are people (HUD labels show two human names). */
export function bothNamed(app: AppState): boolean { return twoHumans(app) || app.session.mode === 'online'; }
/** A person on this device lost: the bot beat the player, or the online opponent won (#2162). Two people on one device and bot vs bot always cheer the winner. */
export function deviceLost(app: AppState, winner: number): boolean {
  const s = app.session, team = teamMatch(s);
  if (s.mode === 'online') return winner !== courtSide(s.online);
  if (team) { const own = peopleSide(team.bots); return own !== null && own !== winner; }
  return s.mode === 'bot' && winner === 1;
}
/** `deviceLost` for a replay: two people at one device always cheer the winner, also when a tournament replay knows the player's side. */
export function replayLost(doc: ReplayDoc, winner: Side): boolean {
  const { mode } = doc.rules, own = replayOwnSide(doc);
  return (mode === 'bot' || mode === 'online' || !!doc.rules.team) && own !== null && own !== winner;
}
export function isBot(app: AppState, idx: number): boolean { const m = app.session.mode; return m === 'bots' || (m === 'bot' && idx === 1); }
export function nameOf(app: AppState, i: number): string {
  const { mode, tour, playerNames, online } = app.session;
  const looks = teamMatch(app.session)?.looks;
  if (looks) return teamName(looks, i);
  if (mode === 'online') return online.cosmetics[i].name;
  if (isBot(app, i) && app.session.botIdentities[i]) return app.session.botIdentities[i]!.name;
  return mode === 'tournament' ? (tour.cur ? tour.cur[i ? 'b' : 'a'].name : ['P1', 'P2'][i]) : mode === '2p' ? playerNames[i] : mode === 'bots' ? ['BOT 1', 'BOT 2'][i] : (i === 0 ? playerNames[0] : 'BOT');
}

/**
 * The rules of the match now playing as a replay records them (local recorder, online log). The one source of its config:
 * live play builds it with `configFromRules` like a replay does, so a new custom rule is added in config/rules.ts and sim/replay.ts only.
 */
export function matchReplayRules(s: Session): ReplayRules {
  if (s.resumedRules && s.mode === 'bot') return structuredClone(s.resumedRules);
  const inputs = ruleInputs(s);
  // The pair fixed at the match start (`newGame`); online has no bot and always plays Classic.
  const personality = s.mode === 'bot' || s.mode === 'bots' ? s.personality : CLASSIC_PAIR;
  return { ...inputs, custom: { ...inputs.custom }, level: s.mode === 'online' ? inputs.team?.online?.level ?? R.ONLINE_LEVEL : effectiveBotLevel(s),
    ballR: R.effBallR(inputs), maxTouches: R.effMaxTouches(inputs), ...personalityField(personality) };
}
/** Simulation inputs for this tick: the config a replay of this match builds from its rules. */
export function matchConfig(app: AppState): MatchConfig {
  return configFromRules(matchReplayRules(app.session), [nameOf(app, 0), nameOf(app, 1)]);
}

// ---------- Bot personality (#1724) ----------
export type PersonalityPair = readonly [BotPersonalityId, BotPersonalityId];
/** Draws one personality from `pool`; injected from app/ (game/ draws no random number of its own). */
export type PersonalityPick = (pool: readonly BotPersonalityId[]) => BotPersonalityId;
/** What a bot draws from (#1815): every personality, Classic included. The player never picks or sees one. */
const DRAW_POOL = Object.keys(BOT_PERSONALITIES) as BotPersonalityId[];
/** One draw per side. */
export function drawPersonalities(pick: PersonalityPick): PersonalityPair {
  return [pick(DRAW_POOL), pick(DRAW_POOL)];
}
/**
 * The pair a match started now plays, from the session and one queued draw: versus a bot side 1 plays the draw (#1815: never
 * chosen), bot versus bot plays the draw on both sides, a career match its opponent's personality. A weekly event and a playtest (kept comparable), the onboarding background match and
 * every match without a bot play Classic.
 */
export function startPersonality(s: Session, draw: PersonalityPair): PersonalityPair {
  if (s.attract) return CLASSIC_PAIR;
  if (s.mode === 'bots') return [draw[0], draw[1]];
  if (s.mode !== 'bot' || botEvent(s) || playtestLevel(s) !== null) return CLASSIC_PAIR;
  return ['classic', careerMatch(s)?.personality ?? runMatch(s)?.rival.style ?? draw[1]];   // a career opponent (#1725) and a run rival (#2976) bring their own
}
export const isClassicPair = (p: PersonalityPair): boolean => p[0] === 'classic' && p[1] === 'classic';
export const samePersonality = (a: PersonalityPair | undefined, b: PersonalityPair | undefined): boolean => {
  const x = a ?? CLASSIC_PAIR, y = b ?? CLASSIC_PAIR;
  return x[0] === y[0] && x[1] === y[1];
};
/** The `personality` field of replay rules and ticket requests: absent for Classic on both sides, as before #1724. */
export function personalityField(p: PersonalityPair): { personality?: [BotPersonalityId, BotPersonalityId] } {
  return isClassicPair(p) ? {} : { personality: [p[0], p[1]] };
}
/** Shared match reset (newGame, onMatchRestarted): rules, message, confetti. */
export function resetMatchHud(app: AppState): void {
  const s = app.session;
  s.resume = null;
  applyCustomRules(app); clearMessage(s.hud); s.fxState.confetti.length = 0;
}

/** A match is on: playing, or held by a pause or a lost link. */
export const isLive = (p: OnlinePhase): boolean => p !== 'idle' && p !== 'ended';
/** An online pause holds the match, asked by this side or the other. A reconnect is no pause. */
export const isOnlinePaused = (p: OnlinePhase): boolean => p === 'paused-local' || p === 'paused-remote';
