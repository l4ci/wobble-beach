import { BOT_FACTOR, FIRST_WIN_GOLD } from '../data/economy';
import { RARITY_LEVEL, type Rarity } from '../data/rarity';
import { ownedCounts } from '../data/achievements';
import type { GameMode, RuleInputs } from '../config/rules';
import type { RunRules } from '../config/run-bonuses';
import type { SeasonId } from '../config/sky';
import type { ProfileStats } from '../config/types';
import type { QuestMatchResult } from '../config/quests';
import type { MatchStats, Side } from '../sim/types';
import { mutateWithUnlocks, type AchievementUnlock } from './achievements';
import { afkBase, applyAward, departureBase, fullMatchOf, levelFor, pointPlayed, levelRewards, milestoneItemsUpTo, type Award, type EarlyEnd, type GameAwardView } from './economy';
import { nextRewardStreak, setRewardStreak, streakAward, streakEligible, type StreakAward } from './reward-streak';
import { careerAdvance } from './career';
import { addAfkReceipt, bumpSecret, recordAfkSide, recordForfeitSide, recordGiveUpSide, recordOnlineWin, recordProfileSide, recordRunSide, type MatchResult } from './stats';

/**
 * One finished game for one profile, by how it ended. The kinds differ as follows (each difference is named in `settleGame`):
 * `full: false` marks a short custom match (#1048): it pays its scaled reward but leaves the reward streak untouched.
 * - game: played to the end; stats, reward and streak; toasts name the profile in 2p.
 * - afk: peer-agreed scored AFK end; partial stats, reward, streak and the outcome receipt; toasts never name the profile.
 * - departure: current-score online win, or an unrewarded local loss; observed stats, streak and receipt.
 * - giveup: a local give-up (#2410): `giver` is the side that gave up (null: two players on one device, no winner); `counted` false
 *   (two players, tournament) changes no statistics; pays `base` (the partial reward of `giveUpBase`, for the staying side too), never a first win or career step.
 * - forfeit: agreed forfeit; games/wins/losses and the reward streak (advanced for the winner, broken for the loser); no reward; toasts never name the profile.
 */
export type Outcome =
  | { kind: 'game'; name: string; side: 0 | 1; result: Omit<MatchResult, 'hour'>; base: Award; full: boolean }
  | { kind: 'afk' | 'departure'; name: string; side: 0 | 1; winner: 0 | 1; points: readonly [number, number]; stats: MatchStats; playSeconds: number; base: Award; receiptId: string; full: boolean }
  | { kind: 'forfeit'; name: string; side: 0 | 1; winner: 0 | 1; full: boolean }
  | { kind: 'giveup'; name: string; side: 0 | 1; giver: 0 | 1 | null; result: Omit<MatchResult, 'hour'>; base: Award; full: boolean; counted: boolean };

export interface Settlement {
  /** The match reward after streak and weekend boosts; null when the outcome pays none. */
  award: Award | null;
  /** The game-over card of the reward; null when there is no reward. */
  view: GameAwardView | null;
  /** Achievement tiers the outcome crossed and that deserve a toast (a forfeit pays no reward but toasts the tiers its stats cross). */
  unlocks: AchievementUnlock[];
  /** Permanent purchase rarities whose level gates this reward crossed. */
  raritiesOpened: Rarity[];
}

/** Permanent rarity gates crossed by a level gain, in gate order. */
export function raritiesOpened(fromLevel: number, toLevel: number): Rarity[] {
  return (Object.keys(RARITY_LEVEL) as Rarity[]).filter(rarity => fromLevel < RARITY_LEVEL[rarity] && toLevel >= RARITY_LEVEL[rarity]);
}

/** Whether a toast names the profile: a 2p game, where two profiles share the screen, and a local give-up (#2410) in 2p or a tournament. AFK ends never do. */
const toastNamesProfile = (o: Outcome): boolean => (o.kind === 'game' && o.result.mode === '2p') || (o.kind === 'giveup' && (o.result.mode === '2p' || o.result.mode === 'tournament'));

/** The gold factor shown on the card: only a local game against bots scales by difficulty (`payModeOf`); AFK ends are online-only, so 1. */
const goldFactorOf = (o: Outcome): number => (o.kind === 'game' || o.kind === 'giveup') && (o.result.mode === 'bot' || o.result.rivals === 'bots') ? (BOT_FACTOR[o.result.level] ?? 1) : 1;

/** Online AFK and forfeit ends are always online matches; a game carries its own mode. */
const modeOf = (o: Outcome): GameMode => o.kind === 'game' || o.kind === 'giveup' ? o.result.mode : 'online';

/** The side that wins a match; null for a give-up without a giver (two players on one device: nobody wins). */
const winnerOf = (o: Outcome): 0 | 1 | null => o.kind === 'game' ? o.result.winner : o.kind === 'giveup' ? (o.giver === null ? null : o.giver === 0 ? 1 : 0) : o.winner;

const streakFields = (b: StreakAward | null) => b
  ? { streakCount: b.count, streakTenths: b.tenths, ...(b.extraXp || b.extraGold ? { streakExtraXp: b.extraXp, streakExtraGold: b.extraGold } : {}) }
  : {};

/** Pays the gold of every level reached since `rewardLevel` and raises the counter. Returns the gold paid. */
function payLevelGold(st: ProfileStats): number {
  const level = levelFor(st.xp), paid = Math.max(1, st.rewardLevel ?? 1);
  if (level <= paid) return 0;
  const { gold } = levelRewards(paid, level);
  applyAward(st, { gold, xp: 0 });
  st.rewardLevel = level;
  return gold;
}

/**
 * Adds every in-season milestone item up to the current level that the inventory lacks. It does not depend on `rewardLevel`: the counter lives in the stats
 * document and the inventory in the profile, two sync keys, so a lost profile write must be repaired by the next settlement. Returns the items added.
 */
function grantMilestoneItems(st: ProfileStats, inventory: string[], seasons: readonly SeasonId[]): string[] {
  const fresh = milestoneItemsUpTo(levelFor(st.xp), seasons).filter(id => !inventory.includes(id));
  inventory.push(...fresh);
  return fresh;
}

/**
 * Raises the career step for a won bot game against the career opponent `opponentId` (#1725) and pays its first-win gold once,
 * outside the streak and the Weekend Bonus. A loss, a beaten or a locked opponent change nothing. Returns the gold paid.
 * `pay` false (a signed-in account, whose first-win gold only the server books): the step rises, no gold is paid here.
 */
function settleCareer(st: ProfileStats, opponentId: string, won: boolean, pay: boolean): number {
  const r = careerAdvance(st.careerStep ?? 0, opponentId, won);
  if (!r.ok || r.step === (st.careerStep ?? 0)) return 0;
  st.careerStep = r.step;
  if (!pay) return 0;
  applyAward(st, { gold: r.gold, xp: 0 });
  return r.gold;
}

/**
 * Settles one finished game into `st` (mutated in place: the service holds the live document, and a pending AFK write keeps
 * the same object). No save, no toast, no clock: the caller persists, announces `unlocks` and passes the local `hour`.
 * `ctx.career`: the id of the career opponent of a local bot game (#1725), with `ctx.careerName` its display name for the card;
 * `ctx.firstWinGold` false suppresses the profile-wide bonus when its server receipt is already paid.
 * `ctx.unpaid` true (an unverified bot match of a signed-in player, #2443): count nothing. No stats, so no achievement progress,
 * and no rewards, reward streak or career progression, the same as the server, which credits only verified matches.
 * `ctx.offRecord` true (a playtest, #2982, or a match of a Bonus Run, #2976): gold and XP as usual, no stats, streak, first-win bonus or career step.
 * The gold raises the lifetime gold, so `goldearned` moves. With `ctx.run`, the rules of the run match, it also moves the records of `recordRunSide` (#3099).
 * `ctx.careerProgress` false: hold the step until a verified win is confirmed.
 * `ctx.careerGold` false: the server books the first-win gold (a signed-in account), so neither the stats nor the card hold it.
 */
export function settleGame(st: ProfileStats, o: Outcome, ctx: { hour: number; inventory: string[]; seasons?: readonly SeasonId[]; weekendFactor?: number; career?: string; careerName?: string; careerGold?: boolean; careerProgress?: boolean; firstWinGold?: boolean; unpaid?: boolean; offRecord?: boolean; run?: RunRules }): Settlement {
  const mode = modeOf(o), counts = !ctx.offRecord, streaming = counts && streakEligible(mode, o.full);
  const winner = winnerOf(o), won = winner === o.side;

  const { result, unlocks } = mutateWithUnlocks(
    { stats: () => st, owned: () => ownedCounts(ctx.inventory), name: o.name, withName: toastNamesProfile(o) },
    () => {
      if (o.kind === 'forfeit') {
        if (counts) recordForfeitSide(st, o.side, o.winner);
        if (counts && won) recordOnlineWin(st);
        // A forfeit pays no reward, but the winner's streak advances and the loser's breaks, as for a played online game.
        if (streaming) setRewardStreak(st, nextRewardStreak(st.rewardStreak ?? 0, won));
        return { award: null, view: null };
      }

      if (ctx.unpaid) return { award: null, view: null };
      const xpBefore = st.xp;
      if (ctx.run && (o.kind === 'game' || o.kind === 'giveup')) recordRunSide(st, { ...o.result, hour: ctx.hour }, ctx.run, o.kind === 'giveup');
      else if (!counts) { /* a playtest leaves the records alone */ }
      else if (o.kind === 'game') recordProfileSide(st, o.side, { ...o.result, hour: ctx.hour });
      else if (o.kind === 'giveup') { if (o.counted) recordGiveUpSide(st, o.side, o.result); }
      else recordAfkSide(st, o.side, { winner: o.winner, points: o.points, stats: o.stats, playSeconds: o.playSeconds });
      if (counts && mode === 'online' && won) recordOnlineWin(st);
      if (counts && o.kind === 'game' && o.result.houseRules && won) bumpSecret(st, 'houserules');

      const next = streaming ? nextRewardStreak(st.rewardStreak ?? 0, won) : 0;
      const boosted = streaming && won ? streakAward(o.base, next) : null, beforeWeekend = boosted?.award ?? o.base;
      const factor = ctx.weekendFactor ?? 1;
      const award = factor === 1 ? beforeWeekend : { ...beforeWeekend, xp: Math.round(beforeWeekend.xp * factor), gold: Math.round(beforeWeekend.gold * factor),
        ...(beforeWeekend.card && { card: { gold: Math.round(beforeWeekend.card.gold * factor), xp: Math.round(beforeWeekend.card.xp * factor) } }) };
      const weekendExtraXp = award.xp - beforeWeekend.xp, weekendExtraGold = award.gold - beforeWeekend.gold;
      applyAward(st, award);
      const firstWinGold = counts && ctx.firstWinGold !== false && st.firstWinGold !== true && o.kind === 'game' && won
        && (mode === 'online' || (mode === 'bot' && (o.side === 0 || o.result.rivals !== undefined))) ? FIRST_WIN_GOLD : 0;
      if (firstWinGold) { applyAward(st, { gold: firstWinGold, xp: 0 }); st.firstWinGold = true; }
      const careerGold = counts && o.kind === 'game' && mode === 'bot' && ctx.career && ctx.careerProgress !== false ? settleCareer(st, ctx.career, won, ctx.careerGold !== false) : 0;
      const levelGold = payLevelGold(st), levelItems = grantMilestoneItems(st, ctx.inventory, ctx.seasons ?? []);
      if (streaming) setRewardStreak(st, next);
      if (o.kind === 'afk' || o.kind === 'departure') addAfkReceipt(st, o.receiptId);
      const view: GameAwardView = {
        name: o.name, xp: award.xp, gold: award.gold, xpBefore, xpAfter: st.xp, goldPoints: award.goldPoints, goldSets: award.goldSets, goldGame: award.goldGame, goldFactor: goldFactorOf(o),
        ...(award.card ? { card: award.card } : {}),
        ...(levelGold ? { levelGold } : {}),
        ...(levelItems.length ? { levelItems } : {}),
        ...streakFields(boosted),
        ...(weekendExtraXp || weekendExtraGold ? { weekendExtraXp, weekendExtraGold } : {}),
        ...(firstWinGold ? { firstWinGold } : {}),
        ...(careerGold ? { careerGold, careerName: ctx.careerName ?? '' } : {}),
      };
      return { award, view };
    },
  );
  return { ...result, unlocks, raritiesOpened: result.view ? raritiesOpened(levelFor(result.view.xpBefore), levelFor(result.view.xpAfter)) : [] };
}

export { pointPlayed };

/**
 * Whether an early end was read during a set break: the running score is already the last finished set's. Read from the score,
 * so the client and the server, which keeps no phase, decide alike. A time-limit set level with the set before it (set 1 ends
 * 3-2 on time, set 2 stands at 3-2) carries the same evidence and counts as a break too (maintainer decision on #1993).
 */
export function atSetBreak(e: Pick<EarlyEnd, 'score' | 'setScores'>): boolean {
  const last = e.setScores[e.setScores.length - 1];
  return !!last && (e.score[0] !== 0 || e.score[1] !== 0) && last[0] === e.score[0] && last[1] === e.score[1];
}

/**
 * The points of a match per side, all sets together (#2789): the one rule of the statistics for every end and the preview.
 * `counted`: the running score is already the last entry of `setScores`, as in a set break and once the match is over.
 */
export function matchPoints(m: Pick<EarlyEnd, 'score' | 'setScores'>, counted = atSetBreak(m)): [number, number] {
  const of = (i: 0 | 1): number => m.setScores.reduce((n, s) => n + s[i], counted ? 0 : m.score[i]);
  return [of(0), of(1)];
}

/**
 * The quest result of an online early end (give-up, leave or lost connection, #2694), as the client and the server read it: the
 * finished sets, the running set (0-0 during a set break), the smashes, and no touches (a departure result carries none).
 * Both seats settle it; no match played or won.
 */
export function questDepartureResult(o: { winner: Side; evidence: Pick<EarlyEnd, 'score' | 'setScores'> }, stats: Pick<MatchStats, 'smashes'>): QuestMatchResult {
  const { score, setScores } = o.evidence, open: [number, number] = atSetBreak({ score, setScores }) ? [0, 0] : [score[0], score[1]];
  return { endKind: 'giveup', winner: o.winner, setScores: setScores.map(p => [p[0], p[1]]), open, touches: [0, 0], smashes: [stats.smashes[0], stats.smashes[1]] };
}

/** One side's peer-agreed AFK or departure end, as the client's `match-settlement` and the server's `settleVerified` know it. */
export interface EarlyEndOutcome {
  kind: 'afk' | 'departure'; name: string; side: 0 | 1; winner: 0 | 1;
  end: EarlyEnd; rules: RuleInputs; stats: MatchStats; playSeconds: number; receiptId: string;
}

/**
 * Settles an AFK or departure end into `st` (mutated): the one rule of the client's end card and the server ledger (#1993).
 * Both pay the running set as 0-0 during a set break, where the score is already in `setScores` (#2869).
 */
export function settleEarlyEnd(st: ProfileStats, o: EarlyEndOutcome, ctx: Parameters<typeof settleGame>[2]): Settlement {
  const { end, side, winner, rules } = o;
  const openScore: readonly [number, number] = atSetBreak(end) ? [0, 0] : end.score;
  const base = (o.kind === 'departure' ? departureBase : afkBase)(end, winner, side, rules, openScore);
  return settleGame(st, { kind: o.kind, name: o.name, side, winner, points: matchPoints(end), stats: o.stats, playSeconds: o.playSeconds, base, receiptId: o.receiptId, full: fullMatchOf(rules) }, ctx);
}
