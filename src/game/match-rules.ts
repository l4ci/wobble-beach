import { CLASSIC_PAIR, type BotPersonalityId } from '../config/bot-personality';
import type { BotPersonalityChoice } from '../config/types';
import { DIFF } from '../config/difficulty';
import * as R from '../config/rules';
import type { MatchConfig } from '../sim/types';
import { eventRuleInputs } from '../config/weekly-event';
import { clearMessage } from './hud-state';
import type { AppState, OnlinePhase, Session } from './state';
import { effectiveBotLevel } from './weekly-event';
import { careerMatch } from './career';
import { careerRuleInputs } from '../profile/career';

// Leaf of game/: the rule inputs and match config both session and online-match read. Imports neither of them.

// ---------- Regeln: dünne Wrapper um config/rules.ts; Eingaben kommen aus der Session ----------
/** Online: the handshake rules, never the local settings (they survive the match untouched). */
export function ruleInputs(s: Session): R.RuleInputs {
  if (s.mode === 'online') return s.online.rules;
  if (s.mode === 'bot' && s.weeklyEvent) return eventRuleInputs(s.weeklyEvent, 'bot');
  // A career match plays its opponent's rules (#1725), never the local settings.
  const career = careerMatch(s);
  if (career) return careerRuleInputs(career);
  // A tournament plays by the copy its run took at the start (#1667), never the live shared set.
  if (s.mode === 'tournament') return { mode: s.mode, custom: s.tour.rules, turbo: s.turbo, setsMode: s.setsMode };
  return { mode: s.mode, custom: s.custom, turbo: s.turbo, setsMode: s.setsMode };
}
export function customRulesOn(app: AppState): boolean { return R.customOn(ruleInputs(app.session)); }
/** Effective custom rules, null while the standard rules apply. */
export function effCustom(app: AppState): R.CustomRules | null { const r = ruleInputs(app.session); return R.customOn(r) ? r.custom : null; }
export function speedFactor(app: AppState): number { return R.speedFactor(ruleInputs(app.session)); }
export function effTarget(app: AppState): number { return R.effTarget(ruleInputs(app.session)); }
export function effSets(app: AppState): number { return R.effSets(ruleInputs(app.session)); }
function effDeuce(app: AppState): boolean { return R.effDeuce(ruleInputs(app.session)); }
function gravK(app: AppState): number { return R.gravK(ruleInputs(app.session)); }
export function applyCustomRules(app: AppState): void { const s = app.session; s.ballR = R.effBallR(ruleInputs(s)); s.maxTouches = R.effMaxTouches(ruleInputs(s)); }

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

// Eingaben der Simulation für diesen Tick (effektive Regeln live, BALL_R/MAX_TOUCHES aus applyCustomRules)
export function matchConfig(app: AppState): MatchConfig {
  const s = app.session;
  return { mode: s.mode, level: s.mode === 'online' ? R.ONLINE_LEVEL : effectiveBotLevel(s), setBreakTicks: R.setBreakTicks(ruleInputs(s)), targetScore: effTarget(app), sets: effSets(app), deuce: effDeuce(app), gravityK: gravK(app),
    ballR: s.ballR, maxTouches: s.maxTouches,
    netTop: R.netTop(ruleInputs(s)), bounceK: R.bounceK(ruleInputs(s)), blobK: R.blobK(ruleInputs(s)), timeLimit: R.timeLimitTicks(ruleInputs(s)), catchUp: R.catchUpOn(ruleInputs(s)), speedUp: R.speedUpOn(ruleInputs(s)), jumpK: R.jumpK(ruleInputs(s)), isBot: [isBot(app, 0), isBot(app, 1)], difficulty: DIFF, names: [nameOf(app, 0), nameOf(app, 1)],
    // The pair fixed at the match start (`newGame`); online has no bot and always plays Classic.
    personality: s.mode === 'bot' || s.mode === 'bots' ? s.personality : CLASSIC_PAIR };
}

// ---------- Bot personality (#1724) ----------
export type PersonalityPair = readonly [BotPersonalityId, BotPersonalityId];
/** Draws one personality from `pool`; injected from app/ (game/ draws no random number of its own). */
export type PersonalityPick = (pool: readonly BotPersonalityId[]) => BotPersonalityId;
/** What Random draws from: the five named personalities. Classic is the bot of before and is only played when chosen. */
export const RANDOM_PERSONALITIES: readonly BotPersonalityId[] = ['wall', 'smasher', 'lobber', 'trickster', 'sprinter'];

/** The concrete personality of a choice: itself, or for Random one drawn by `pick`. Never `random`. */
export function resolvePersonality(choice: BotPersonalityChoice, pick: PersonalityPick): BotPersonalityId {
  return choice === 'random' ? pick(RANDOM_PERSONALITIES) : choice;
}
/** One Random draw per side. */
export function drawPersonalities(pick: PersonalityPick): PersonalityPair {
  return [resolvePersonality('random', pick), resolvePersonality('random', pick)];
}
/**
 * The pair a match started now plays, from the session and one queued draw: versus a bot side 1 plays the choice (Random: the
 * draw), bot versus bot plays the draw on both sides, a career match its opponent's personality. A weekly event (kept comparable), the onboarding background match and
 * every match without a bot play Classic.
 */
export function startPersonality(s: Session, draw: PersonalityPair): PersonalityPair {
  if (s.attract) return CLASSIC_PAIR;
  if (s.mode === 'bots') return [draw[0], draw[1]];
  const career = careerMatch(s);
  if (career) return ['classic', career.personality];   // the opponent's own personality (#1725), never a draw
  if (s.mode === 'bot' && !s.weeklyEvent) return ['classic', s.botPersonality === 'random' ? draw[1] : s.botPersonality];
  return CLASSIC_PAIR;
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
/** Gemeinsamer Match-Reset (newGame, onMatchRestarted): Regeln, Nachricht, Konfetti. */
export function resetMatchHud(app: AppState): void {
  const s = app.session;
  applyCustomRules(app); clearMessage(s.hud); s.fxState.confetti.length = 0;
}

/** A match is on: playing, or held by a pause or a lost link. */
export const isLive = (p: OnlinePhase): boolean => p !== 'idle' && p !== 'ended';
