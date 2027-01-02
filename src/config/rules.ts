import { BALL_G0, BALL_R0, BLOB_G0, BLOB_G_HOLD0, DEFAULT_MAX_TOUCHES, GROUND, NET_TOP, TICK_HZ } from './constants';
import { CUSTOM_DEFAULT, type CustomRules, type TournamentFormat } from '@wobble/shared/protocol';
import { sameMoves, type MovesRules } from './moves';
import { RUN_POINTS, runValue, sameRun, type RunRules } from './run-bonuses';
import type { TeamOnline, TeamPlace } from './team';

// Custom mode (local coop, bot, tournament and online): rules are free to choose. Fields, choosable values (the UI only adds labels)
// and defaults live once in `@wobble/shared` (#1948).
export { CUSTOM_CHOICES, CUSTOM_DEFAULT, type CustomRules } from '@wobble/shared/protocol';
export type GameMode = 'bot' | '2p' | 'bots' | 'tournament' | 'online';
/** `moves`: the playtest moves (#2982) with the numbers of this match (#3063); absent in every match that is no playtest. `run`: step and bonuses of a Bonus Run match (#2976); absent in every other match. `team`: a match of two against two (#3000). */
export interface RuleInputs { mode: GameMode; custom: CustomRules; turbo: boolean; setsMode: 1 | 3 | 5; moves?: MovesRules; run?: RunRules; team?: TeamRules }
/** Line-up of a team match (#3000): `v` = version of the towers and team bots, `bots` = which of the four places a bot plays. Place `p` plays for side `p & 1`. `online`: only in a match between two devices. `own`: the place of this device's player in a match that counts (#3327); never with `online`. */
export interface TeamRules { readonly v: number; readonly bots: readonly [boolean, boolean, boolean, boolean]; readonly online?: TeamOnline; readonly own?: TeamPlace }

/** True when custom rules can end a set before the points target: golden point (#1694) or a time limit (#1695). Such a match is short. */
export function endsSetsEarly(custom: Partial<Pick<CustomRules, 'on' | 'golden' | 'time'>>): boolean { return !!custom.on && (!!custom.golden || !!custom.time); }
/** A Custom tournament pays first-place gold and counts for tournament achievements from this points target on (#1667 D1); never with golden point or a time limit. */
export const PRIZE_MIN_POINTS = 15;
/**
 * True when the podium of a tournament played by `custom` pays first-place gold and counts as a tournament win (#1667 D1): false
 * only for Custom on below `PRIZE_MIN_POINTS` or with rules that end sets early. The one rule of the client award, the client registration, the setup's hint (D2)
 * and the server registration (`@wobble/shared/match`), so they cannot differ.
 */
export function podiumCounts(custom: Pick<CustomRules, 'on' | 'points'> & Partial<Pick<CustomRules, 'golden' | 'time'>>): boolean {
  return !custom.on || (custom.points >= PRIZE_MIN_POINTS && !endsSetsEarly(custom));
}
/**
 * The matches a tournament champion must have won for the podium award (#1497, #2655): a bye is no match, and a match won by the other
 * player's give-up lets the champion advance but does not count here (#2410). Device and server hold every champion to it.
 */
export const PODIUM_MIN_WINS = 2;
/**
 * True when a champion that won `wins` matches, `givenUpWins` of them by the other player's give-up, gets the podium award: it needs
 * `PODIUM_MIN_WINS` matches won at the end. The one rule of the client award, the client registration and the server registration.
 */
export function podiumWinsEnough(wins: number, givenUpWins: number): boolean { return wins - givenUpWins >= PODIUM_MIN_WINS; }
/**
 * The fewest matches the champion of a bracket of `players` entrants in `format` can have won at the end, with no give-up. With
 * `rounds = ceil(log2(players))`: every bye sits in the first winners round, so one seat plays one match less when the field is no
 * power of two. Single elimination: the champion wins every round it plays. Double elimination: the shortest path wins every
 * winners round and the grand final; a path with a loss wins more. Pinned against real brackets in
 * `tests/unit/tournament/champion-wins.test.ts`.
 */
export function fewestChampionWins(players: number, format: TournamentFormat): number {
  if (players < 2) return 0;
  let rounds = 0, size = 1;
  while (size < players) { size *= 2; rounds++; }
  return rounds - (size > players ? 1 : 0) + (format === 'double' ? 1 : 0);
}
/**
 * True when a bracket of `players` entrants in `format` can end with a champion that gets no podium award although nobody gave up
 * (#2670): its shortest champion path is below `podiumWinsEnough`. The setup's hint reads this, so the text follows the award rule.
 */
export function podiumCanMiss(players: number, format: TournamentFormat): boolean { return !podiumWinsEnough(fewestChampionWins(players, format), 0); }
/** True when `r` differs from the default rules in any field other than `on` (the play-time choice that counts for house rules). */
export function customDiffers(r: CustomRules): boolean {
  return (Object.keys(CUSTOM_DEFAULT) as (keyof CustomRules)[]).some(k => k !== 'on' && r[k] !== CUSTOM_DEFAULT[k]);
}
/**
 * True when a Bonus Run match (#2976) has the only rules it may have: against a bot, one set, normal speed, default rules and no
 * playtest moves. Anything else would lose the points at the start in set 2 or undo the limits of the bonus pairs. `bots` is for measuring.
 */
export function runRulesFit(r: RuleInputs): boolean {
  return (r.mode === 'bot' || r.mode === 'bots') && r.setsMode === 1 && !r.turbo && r.moves === undefined && r.team === undefined && !r.custom.on && !customDiffers(r.custom);
}
/** The rule fields a match plays by, as rule inputs and the server's ticket rules both carry them. */
export type PlayRules = Pick<RuleInputs, 'custom' | 'turbo' | 'setsMode' | 'moves' | 'run' | 'team'>;
/**
 * True when `a` and `b` play by the same rules: turbo, sets mode and every custom field (`Object.is`, so -0 and NaN count as
 * values; a field a stored ticket lacks counts as its default). The one rule comparison of tickets and the handshake (#1599): a new rule field is compared here or nowhere.
 */
export function samePlayRules(a: PlayRules, b: PlayRules): boolean {
  return a.turbo === b.turbo && a.setsMode === b.setsMode && sameMoves(a.moves, b.moves) && sameRun(a.run, b.run)
    && a.team?.v === b.team?.v && `${a.team?.bots}` === `${b.team?.bots}` && a.team?.own === b.team?.own && `${a.team?.online?.seats}` === `${b.team?.online?.seats}` && a.team?.online?.level === b.team?.online?.level
    && (Object.keys(CUSTOM_DEFAULT) as (keyof CustomRules)[]).every(k => Object.is(a.custom[k] ?? CUSTOM_DEFAULT[k], b.custom[k] ?? CUSTOM_DEFAULT[k]));
}
/** Quick match: normal speed, one set, no custom mode. */
export const QUICK_RULES: RuleInputs = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } };
/** What a search plays when no event sets the rules: Quick match and Ranked Classic the same, Ranked Turbo (#2926) with the Turbo rule. */
export const searchRules = (mode: 'classic' | 'turbo' | null): RuleInputs => mode === 'turbo' ? { ...QUICK_RULES, turbo: true } : QUICK_RULES;

/** Bot level of an online match: only bots read it, so any fixed value keeps both sides' `MatchConfig` equal. */
export const ONLINE_LEVEL = 1;

export function customOn(r: RuleInputs): boolean { return (r.mode === '2p' || r.mode === 'online' || r.mode === 'bot' || r.mode === 'bots' || r.mode === 'tournament') && r.custom.on; }
export function speedFactor(r: RuleInputs): number { return customOn(r) ? r.custom.speed : (r.turbo ? 1.25 : 1); }
/** Points to win a set; derived from `turbo`, never stored. */
export function targetScore(turbo: boolean): number { return turbo ? 10 : 15; }
export function goldenOn(r: RuleInputs): boolean { return customOn(r) && !!r.custom.golden; }
export function effTarget(r: RuleInputs): number { return r.run ? RUN_POINTS : goldenOn(r) ? 1 : customOn(r) ? r.custom.points : targetScore(r.turbo); }
export function effSets(r: RuleInputs): number { return customOn(r) ? r.custom.sets : r.setsMode; }
export function effDeuce(r: RuleInputs): boolean { return r.run || goldenOn(r) ? false : customOn(r) ? r.custom.deuce : true; }
/** Ticks of play per set (#1695); 0 = no limit. */
export function timeLimitTicks(r: RuleInputs): number { return customOn(r) ? (r.custom.time ?? 0) * TICK_HZ : 0; }
export function catchUpOn(r: RuleInputs): boolean { return customOn(r) && !!r.custom.catchup; }
export function speedUpOn(r: RuleInputs): boolean { return customOn(r) && !!r.custom.speedup; }
/** The rule flags the HUD shows on its rule line under the score: time limit, catch-up, speed-up. */
export function ruleFlags(r: RuleInputs): { timeLimit: number; catchUp: boolean; speedUp: boolean } {
  return { timeLimit: timeLimitTicks(r), catchUp: catchUpOn(r), speedUp: speedUpOn(r) };
}
export function jumpK(r: RuleInputs): number { return customOn(r) ? r.custom.jump ?? 1 : 1; }
export function gravK(r: RuleInputs): number { return customOn(r) ? r.custom.gravity : 1; }
export function ballG(r: RuleInputs): number { return BALL_G0 * gravK(r); }
export function blobG(r: RuleInputs, hold: boolean): number { return (hold ? BLOB_G_HOLD0 : BLOB_G0) * gravK(r); }
export function effBallR(r: RuleInputs): number { return BALL_R0 * (customOn(r) ? r.custom.ball : 1) * runValue(r.run, 'ball'); }
// `??` and `!!`: rules recorded before #1691 to #1698 (replays, tickets, fixtures) lack these fields and play as the default.
export function netTop(r: RuleInputs): number { return GROUND - Math.round((GROUND - NET_TOP) * (customOn(r) ? r.custom.net ?? 1 : 1) * runValue(r.run, 'net')); }
export function bounceK(r: RuleInputs): number { return (customOn(r) ? r.custom.bounce ?? 1 : 1) * runValue(r.run, 'slow'); }
export function blobK(r: RuleInputs): number { return customOn(r) ? r.custom.blob ?? 1 : 1; }
/** Size of the player's own body, on the left: `blobK` with the Big Body of a Bonus Run (#2976). */
export function ownBodyK(r: RuleInputs): number { return blobK(r) * runValue(r.run, 'body'); }
export function effMaxTouches(r: RuleInputs): number { return customOn(r) ? r.custom.touches : DEFAULT_MAX_TOUCHES; }

/** Existing zoom entrance, followed by four seconds of stable text at the played speed. */
export const SET_BREAK_ENTRANCE_TICKS = 30;
export const SET_BREAK_READ_SECONDS = 4;
export function setBreakTicks(r: RuleInputs): number {
  return SET_BREAK_ENTRANCE_TICKS + Math.ceil(SET_BREAK_READ_SECONDS * TICK_HZ * speedFactor(r));
}
