import { BOT_FACTOR } from '../data/economy';
import type { GameMode } from '../config/rules';
import type { ProfileStats } from '../config/types';
import type { MatchStats } from '../sim/types';
import { achTiers, unlocksBetween, type AchievementUnlock } from './achievements';
import { applyAward, levelFor, levelRewards, type Award, type GameAwardView } from './economy';
import { nextRewardStreak, setRewardStreak, streakAward, streakEligible, type StreakAward } from './reward-streak';
import { addAfkReceipt, bumpSecret, recordAfkSide, recordForfeitSide, recordOnlineWin, recordProfileSide, type MatchResult } from './stats';

/**
 * One finished game for one profile, by how it ended. The kinds differ as follows (each difference is named in `settleGame`):
 * - game: played to the end; stats, reward and streak; toasts name the profile in 2p.
 * - afk: peer-agreed scored AFK end; partial stats, reward, streak and the outcome receipt; toasts never name the profile.
 * - forfeit: agreed forfeit; games/wins/losses and the reward streak (advanced for the winner, broken for the loser); no reward; toasts never name the profile.
 */
export type Outcome =
  | { kind: 'game'; name: string; side: 0 | 1; result: Omit<MatchResult, 'hour'>; base: Award }
  | { kind: 'afk'; name: string; side: 0 | 1; winner: 0 | 1; points: readonly [number, number]; stats: MatchStats; playSeconds: number; base: Award; receiptId: string }
  | { kind: 'forfeit'; name: string; side: 0 | 1; winner: 0 | 1 };

export interface Settlement {
  /** The reward after the streak boost; null when the outcome pays none. */
  award: Award | null;
  /** The game-over card of the reward; null when there is no reward. */
  view: GameAwardView | null;
  /** Achievement tiers the outcome crossed and that deserve a toast (a forfeit pays no reward but toasts the tiers its stats cross). */
  unlocks: AchievementUnlock[];
}

/** Whether a toast names the profile: only in a 2p game, where two profiles share the screen. AFK ends never do. */
const toastNamesProfile = (o: Outcome): boolean => o.kind === 'game' && o.result.mode === '2p';

/** The gold factor shown on the card: only a local bot game scales by difficulty; AFK ends are online-only, so 1. */
const goldFactorOf = (o: Outcome): number => o.kind === 'game' && o.result.mode === 'bot' ? (BOT_FACTOR[o.result.level] ?? 1) : 1;

/** Online AFK and forfeit ends are always online matches; a game carries its own mode. */
const modeOf = (o: Outcome): GameMode => o.kind === 'game' ? o.result.mode : 'online';

const streakFields = (b: StreakAward | null) => b
  ? { streakCount: b.count, streakTenths: b.tenths, ...(b.extraXp || b.extraGold ? { streakExtraXp: b.extraXp, streakExtraGold: b.extraGold } : {}) }
  : {};

/** Pays the gold and items of every level reached since `rewardLevel` and raises the counter; items go into `inventory` (mutated in place like `st`). Returns what was paid. */
function payLevelRewards(st: ProfileStats, inventory: string[]): { gold: number; items: string[] } {
  const level = levelFor(st.xp), paid = Math.max(1, st.rewardLevel ?? 1);
  if (level <= paid) return { gold: 0, items: [] };
  const { gold, items } = levelRewards(paid, level), fresh = items.filter(id => !inventory.includes(id));
  applyAward(st, { gold, xp: 0 });
  inventory.push(...fresh);
  st.rewardLevel = level;
  return { gold, items: fresh };
}

/**
 * Settles one finished game into `st` (mutated in place: the service holds the live document, and a pending AFK write keeps
 * the same object). No save, no toast, no clock: the caller persists, announces `unlocks` and passes the local `hour`.
 */
export function settleGame(st: ProfileStats, o: Outcome, ctx: { hour: number; inventory: string[] }): Settlement {
  const mode = modeOf(o), streaming = streakEligible(mode);
  const winner = o.kind === 'game' ? o.result.winner : o.winner, won = winner === o.side;

  if (o.kind === 'forfeit') {
    const tiers = achTiers(st);
    recordForfeitSide(st, o.side, winner);
    if (won) recordOnlineWin(st);
    // A forfeit pays no reward, but the winner's streak advances and the loser's breaks, as for a played online game.
    if (streaming) setRewardStreak(st, nextRewardStreak(st.rewardStreak ?? 0, won));
    return { award: null, view: null, unlocks: unlocksBetween(tiers, st, o.name, false) };
  }

  const before = achTiers(st), xpBefore = st.xp;
  if (o.kind === 'game') recordProfileSide(st, o.side, { ...o.result, hour: ctx.hour });
  else recordAfkSide(st, o.side, { winner, points: o.points, stats: o.stats, playSeconds: o.playSeconds });
  if (mode === 'online' && won) recordOnlineWin(st);
  if (o.kind === 'game' && o.result.houseRules && won) bumpSecret(st, 'houserules');

  const next = streaming ? nextRewardStreak(st.rewardStreak ?? 0, won) : 0;
  const boosted = streaming && won ? streakAward(o.base, next) : null, award = boosted?.award ?? o.base;
  applyAward(st, award);
  const levelPaid = payLevelRewards(st, ctx.inventory);
  if (streaming) setRewardStreak(st, next);
  if (o.kind === 'afk') addAfkReceipt(st, o.receiptId);
  const view: GameAwardView = {
    name: o.name, xp: award.xp, gold: award.gold, xpBefore, xpAfter: st.xp, goldPoints: award.goldPoints, goldSets: award.goldSets, goldGame: award.goldGame, goldFactor: goldFactorOf(o),
    ...(levelPaid.gold ? { levelGold: levelPaid.gold } : {}),
    ...(levelPaid.items.length ? { levelItems: levelPaid.items } : {}),
    ...streakFields(boosted),
  };
  return { award, view, unlocks: unlocksBetween(before, st, o.name, toastNamesProfile(o)) };
}
