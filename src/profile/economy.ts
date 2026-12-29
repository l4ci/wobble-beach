import { customOn, effSets, effTarget, endsSetsEarly, goldenOn, targetScore, timeLimitTicks, type GameMode, type RuleInputs } from '../config/rules';
import type { SeasonId } from '../config/sky';
import { runValue, type RunRules } from '../config/run-bonuses';
import { AFK_WINNER_MIN_GOLD, FULL_MATCH_POINTS, BOT_FACTOR, GAME_EXTRA, GOLD_PER_POINT, GOLD_TOURNAMENT_WIN, RUN_CARD_PAY, RUN_XP_PER_POINT, RUN_XP_PER_SMASH, SET_EXTRA, SET_EXTRA_BY_TARGET, XP_PER_GAME, XP_PER_POINT, XP_PER_SMASH, XP_WIN_BONUS } from '../data/economy';
import { cosmeticById, itemInSeason } from '../data/items';
import { LEVEL_GOLD, MILESTONE_GOLD_START, MILESTONE_ITEMS, MILESTONE_STEP } from '../data/level-rewards';
import { levelFor, thresholdFor } from './level';
import type { ProfileStats } from '../config/types';

/** Gold extra per won set for the effective points target of the played rules. */
export { levelFor, thresholdFor };

export function setExtraFor(target: number): number { return SET_EXTRA_BY_TARGET[target] ?? SET_EXTRA; }

/** A full match plays to the standard target of its speed (15, Turbo 10) or more; only a shorter custom target is short. */
export function isFullMatch(pointsToWin: number, target: number): boolean { return pointsToWin >= target; }

/** Whether the played rules are a full match; the one definition for game, AFK and forfeit settlement. */
export function fullMatchOf(r: RuleInputs): boolean {
  return !(customOn(r) && endsSetsEarly(r.custom)) && isFullMatch(effTarget(r), targetScore(!customOn(r) && r.turbo));
}

/**
 * The points a match is paid for per set and the gold extra per won set. Golden point (#1694) pays no set extra. A time limit
 * (#1695) pays for the points a set really reached, never more than the target, and the set extra pro rata of them.
 */
export function payTerms(r: RuleInputs, setScores: readonly (readonly [number, number])[]): { pointsToWin: number; setExtra: number } {
  const target = effTarget(r);
  if (goldenOn(r)) return { pointsToWin: target, setExtra: 0 };
  if (!timeLimitTicks(r)) return { pointsToWin: target, setExtra: setExtraFor(target) };
  const reached = Math.min(target, Math.max(0, ...setScores.flat()));
  return { pointsToWin: reached, setExtra: Math.round(setExtraFor(target) * reached / target) };
}

/** Share of the flat match XP (played and won) a match pays: pointsToWin / 15 for a short custom match, else 1. */
export function matchScale(pointsToWin: number, target: number): number {
  return isFullMatch(pointsToWin, target) ? 1 : Math.max(0, pointsToWin) / FULL_MATCH_POINTS;
}

export interface Award {
  gold: number; xp: number;
  /** Gold parts of a finished match, before bot factor and win streak. */
  goldPoints?: number; goldSets?: number; goldGame?: number;
  /** The part of `gold` and `xp` that a card of a Bonus Run paid (#3093). */
  card?: { readonly gold: number; readonly xp: number };
}

export interface GameResult {
  winner: 0 | 1;
  /** Side whose credit is computed. */
  side: 0 | 1;
  /** Final set count (`MatchState.sets`), including the last set. */
  sets: [number, number];
  /** Points per finished set (`MatchState.setScores`), including the last one. */
  setScores: readonly (readonly [number, number])[];
  /** Smashes of the whole match. */
  smashes: [number, number];
  /** Standard points target as gold cap per side and set (15, turbo 10). */
  target: number;
  /** Points per set that are paid for (`payTerms`); below 15 (turbo 10) the match XP is pro rata. */
  pointsToWin: number;
  /** Gold extra per won set (`payTerms`); absent: by `pointsToWin`. */
  setExtra?: number;
  mode: GameMode;
  /** Index in `DIFF`; counts only in bot mode. */
  botLevel: number;
  /** The match belongs to a Bonus Run: it pays by `runAward`. */
  run?: RunRules;
}

const NONE: Award = { gold: 0, xp: 0 };

/** Whether any point was played in the match: the score, a won set or a finished set. Before it a give-up or a departure counts nothing (#2410, #2411), on the client and on the server. */
export const pointPlayed = (m: { score: readonly number[]; sets: readonly number[]; setScores: readonly unknown[] }): boolean => m.score.some(n => n > 0) || m.sets.some(n => n > 0) || m.setScores.length > 0;

/**
 * A match of a Bonus Run (#2976), finished or given up, won or lost: own points and smashes times the bot factor. Nothing for a set,
 * a win or taking part, so short matches pay no more than long ones. Points a bonus gave at the start were not played. A card (#3093)
 * adds its fixed amount, without the bot factor.
 */
function runAward(run: RunRules, points: number, smashes: number, botLevel: number): Award {
  const f = BOT_FACTOR[botLevel] ?? 1, own = Math.max(0, points - runValue(run, 'start', 0)), goldPoints = own * GOLD_PER_POINT, card = run.card && RUN_CARD_PAY[run.card];
  return { gold: Math.round(goldPoints * f) + (card?.gold ?? 0), xp: Math.round((own * RUN_XP_PER_POINT + smashes * RUN_XP_PER_SMASH) * f) + (card?.xp ?? 0), goldPoints, goldSets: 0, goldGame: 0, ...(card && { card }) };
}

/** Gold and XP of one side for a finished game. Bot vs. bot pays nothing. */
export function awardFor(r: GameResult): Award {
  if (r.mode === 'bots') return { ...NONE };
  const f = r.mode === 'bot' ? (BOT_FACTOR[r.botLevel] ?? 1) : 1, won = r.winner === r.side;
  const points = r.setScores.reduce((n, s) => n + s[r.side], 0);
  if (r.run) return runAward(r.run, points, r.smashes[r.side], r.botLevel);
  const xp = points * XP_PER_POINT + r.smashes[r.side] * XP_PER_SMASH + (XP_PER_GAME + (won ? XP_WIN_BONUS : 0)) * matchScale(r.pointsToWin, r.target);
  const goldPoints = r.setScores.reduce((n, s) => n + Math.min(s[r.side], r.target), 0) * GOLD_PER_POINT;
  const goldSets = r.sets[r.side] * (r.setExtra ?? setExtraFor(r.pointsToWin)), goldGame = won ? GAME_EXTRA : 0;
  const gold = Math.round((goldPoints + goldSets + goldGame) * f);
  return { gold, xp: Math.round(xp * f), goldPoints, goldSets, goldGame };
}

/** A declared AFK end: only what was really played. `setScores` = finished sets, `score` = the open set at the cutoff. */
export interface AfkResult {
  winner: 0 | 1; side: 0 | 1;
  sets: readonly [number, number]; setScores: readonly (readonly [number, number])[]; score: readonly [number, number];
  smashes: readonly [number, number]; target: number; pointsToWin: number; setExtra?: number;
  /** Sets that make a series win; the match bonus is paid only when the winner really has them. */
  setsToWin: number;
}

/**
 * Credit for a scored AFK end. XP counts the points of finished sets plus the open set once, with the ordinary rates.
 * Gold is the ordinary gold of the finished sets; the declared winner gets at least `AFK_WINNER_MIN_GOLD` (no synthetic
 * set, so the floor replaces the breakdown). Online only, so no bot factor.
 */
export function afkAward(r: AfkResult): Award {
  const won = r.winner === r.side, points = r.setScores.reduce((n, s) => n + s[r.side], 0) + r.score[r.side];
  const xp = Math.round(points * XP_PER_POINT + r.smashes[r.side] * XP_PER_SMASH + (XP_PER_GAME + (won ? XP_WIN_BONUS : 0)) * matchScale(r.pointsToWin, r.target));
  const goldPoints = r.setScores.reduce((n, s) => n + Math.min(s[r.side], r.target), 0) * GOLD_PER_POINT;
  const goldSets = r.sets[r.side] * (r.setExtra ?? setExtraFor(r.pointsToWin)), goldGame = won && r.sets[r.side] >= r.setsToWin ? GAME_EXTRA : 0;
  const gold = goldPoints + goldSets + goldGame;
  if (won && gold < AFK_WINNER_MIN_GOLD) return { gold: AFK_WINNER_MIN_GOLD, xp };
  return { gold, xp, goldPoints, goldSets, goldGame };
}

/** The agreed score of an online match that ended early (AFK or departure): won sets, finished sets and the running set. */
export interface EarlyEnd { sets: readonly [number, number]; setScores: readonly (readonly [number, number])[]; score: readonly [number, number]; smashes: readonly [number, number] }

/**
 * Base award of a scored AFK end for `side` (the client's `match-settlement` and the server ledger), with `openScore` as the
 * running set (0-0 during a set break, as in `departureBase`, #2869). Online, so no bot factor.
 */
export function afkBase(e: EarlyEnd, winner: 0 | 1, side: 0 | 1, rules: RuleInputs, openScore: readonly [number, number]): Award {
  return afkAward({
    winner, side, sets: e.sets, setScores: e.setScores, score: openScore, smashes: e.smashes,
    target: targetScore(!customOn(rules) && rules.turbo), ...payTerms(rules, [...e.setScores, openScore]), setsToWin: Math.floor(effSets(rules) / 2) + 1,
  });
}

/**
 * Base award of a departure end for `side`: the staying winner is paid the match so far as a played game, with `openScore`
 * as the running set (0-0 during a set break, where `score` is already the last entry of `setScores`); the leaving seat is paid
 * what it played by the give-up rule (`giveUpBase`, #2411), nothing before the first point.
 */
export function departureBase(e: EarlyEnd, winner: 0 | 1, side: 0 | 1, rules: RuleInputs, openScore: readonly [number, number]): Award {
  if (winner !== side) return pointPlayed(e) ? giveUpBase(e, side, rules, 'online', 0, openScore) : { ...NONE };
  return awardFor({
    winner, side, sets: [e.sets[0], e.sets[1]], setScores: [...e.setScores, openScore], smashes: [e.smashes[0], e.smashes[1]],
    target: targetScore(!customOn(rules) && rules.turbo), ...payTerms(rules, [...e.setScores, openScore]), mode: 'online', botLevel: 0,
  });
}

/**
 * Base award of a local give-up for either side, the one that gives up and the one that stays (#2410): what was played, and
 * nothing for playing it as a game. The points (the open set at `openScore` included, `atSetBreak` reads 0-0 during a set break), the
 * won sets and the smashes pay at the ordinary rates and the bot factor; the flat game XP, the win bonus and the game gold do not.
 * A give-up before the first played point never reaches here: it is no game (`pointPlayed`). In a tournament the staying side is paid
 * the same way, not as a win at the end (decision of 2026-12-18).
 */
export function giveUpBase(e: EarlyEnd, side: 0 | 1, rules: RuleInputs, mode: GameMode, botLevel: number, openScore: readonly [number, number]): Award {
  const f = mode === 'bot' ? (BOT_FACTOR[botLevel] ?? 1) : 1, scores = [...e.setScores, openScore], target = targetScore(!customOn(rules) && rules.turbo);
  const { setExtra } = payTerms(rules, scores);
  const points = scores.reduce((n, s) => n + s[side], 0);
  if (rules.run) return runAward(rules.run, points, e.smashes[side], botLevel);
  const goldPoints = scores.reduce((n, s) => n + Math.min(s[side], target), 0) * GOLD_PER_POINT, goldSets = e.sets[side] * setExtra;
  return { gold: Math.round((goldPoints + goldSets) * f), xp: Math.round((points * XP_PER_POINT + e.smashes[side] * XP_PER_SMASH) * f), goldPoints, goldSets, goldGame: 0 };
}

/** Credits of both sides; `null` for a side without a profile. An `idle` side (local two-player, never any input) gets nothing. */
export function gameAwards(r: Omit<GameResult, 'side'>, hasProfile: readonly [boolean, boolean], idle: readonly [boolean, boolean] = [false, false]): [Award | null, Award | null] {
  return [0, 1].map(i => hasProfile[i] ? (idle[i] ? { ...NONE } : awardFor({ ...r, side: i as 0 | 1 })) : null) as [Award | null, Award | null];
}

export function tournamentAward(place: number): Award { return place === 1 ? { gold: GOLD_TOURNAMENT_WIN, xp: 0 } : { ...NONE }; }

export function applyAward(st: ProfileStats, a: Award): void {
  st.gold += a.gold; st.xp += a.xp;
  if (a.gold > 0) st.goldEarned = (st.goldEarned ?? 0) + a.gold;   // lifetime total: spending lowers `gold`, never this
}

/** The gold and XP a profile shows, and the gold of its results the server has not booked yet. */
export interface ShownEconomy { gold: number; xp: number; pending: number }
/**
 * The one read of the gold and XP shown for a profile (#1983): the server's booked numbers while its economy is live (`server`
 * non-null, also offline from the cache), else the profile's own stats, 0 without them. Every screen and level reader goes
 * through here: while the economy is live, the award guard freezes the local `gold` and `xp`.
 */
export function shownEconomy(server: { gold: number; xp: number; pending?: number } | null | undefined, own: Pick<ProfileStats, 'gold' | 'xp'> | null | undefined): ShownEconomy {
  return server ? { gold: server.gold, xp: server.xp, pending: server.pending ?? 0 } : { gold: own?.gold ?? 0, xp: own?.xp ?? 0, pending: 0 };
}

/** Display values of a game for the game-over overlay (profile side with award). */
export interface GameAwardView {
  name: string; xp: number; gold: number; goldPoints?: number; goldSets?: number; goldGame?: number; goldFactor?: number; xpBefore: number; xpAfter: number;
  /** Set only for a won streak-eligible match: win count, multiplier in tenths (10 = 1.0x) and the extras already inside `xp`/`gold`. */
  streakCount?: number; streakTenths?: number; streakExtraXp?: number; streakExtraGold?: number;
  /** Match-start weekend boost, applied after the streak and already included in the totals. */
  weekendExtraXp?: number; weekendExtraGold?: number;
  /** What a card of a Bonus Run paid (#3093), with the weekend boost, already inside `xp`/`gold`. */
  card?: { readonly gold: number; readonly xp: number };
  /** Gold of the level-ups this settlement paid (already inside the profile, not inside `gold`); absent without one. */
  levelGold?: number;
  /** Cosmetic ids granted by the milestone levels of this settlement; absent without one. */
  levelItems?: string[];
  /** Profile-wide first-win bonus, already paid into the profile, separate from match gold. */
  firstWinGold?: number;
  /** First-win gold of a career opponent (#1725), already inside the profile, not inside `gold`; absent without one. */
  careerGold?: number;
  /** Name of that career opponent, for the summary line; set together with `careerGold`. */
  careerName?: string;
}

const isGoldMilestone = (level: number): boolean => level >= MILESTONE_GOLD_START && (level - MILESTONE_GOLD_START) % MILESTONE_STEP === 0;

/** Gold and in-season cosmetic ids for the levels after `fromLevel` up to and including `toLevel`; nothing when `toLevel <= fromLevel`. */
export function levelRewards(fromLevel: number, toLevel: number, seasons: readonly SeasonId[] = []): { gold: number; items: string[] } {
  let gold = 0; const items: string[] = [];
  for (let l = fromLevel + 1; l <= toLevel; l++) {
    const item = MILESTONE_ITEMS[l];
    gold += LEVEL_GOLD * l * (isGoldMilestone(l) && !item ? 2 : 1);
    if (item && itemInSeason(cosmeticById(item), seasons)) items.push(item);
  }
  return { gold, items };
}

/** Ids of the in-season milestone cosmetics of every milestone level up to and including `level`. */
export function milestoneItemsUpTo(level: number, seasons: readonly SeasonId[] = []): string[] {
  return Object.entries(MILESTONE_ITEMS).filter(([l, id]) => Number(l) <= level && itemInSeason(cosmeticById(id), seasons)).map(([, id]) => id);
}

export interface LevelProgress { level: number; into: number; span: number; left: number }
export interface LevelSegment { level: number; from: number; to: number }

/** Progress to the next level: `into` XP since the level began, `span` length of the level, `left` remainder. */
export function levelProgress(xp: number): LevelProgress {
  const level = levelFor(xp), start = thresholdFor(level), span = thresholdFor(level + 1) - start, into = Math.max(0, xp) - start;
  return { level, into, span, left: span - into };
}

/** Bar segments of an XP gain (fractions 0..1): one entry per level passed, also when jumping over several. */
export function levelSegments(xpBefore: number, xpAfter: number): LevelSegment[] {
  const a = levelProgress(xpBefore), b = levelFor(xpAfter), out: LevelSegment[] = [];
  for (let l = a.level; l <= b; l++) {
    const start = thresholdFor(l), span = thresholdFor(l + 1) - start;
    out.push({ level: l, from: l === a.level ? a.into / span : 0, to: l === b ? (xpAfter - start) / span : 1 });
  }
  return out;
}
