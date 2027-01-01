import type { Profile } from '../../config/types';
import type { QuestState } from '../../config/quests';
import type { SessionQuery, SessionView, UiContext } from '../context';
import type { QuestUi } from '../contracts/quests';
import { ownedCounts } from '../../data/achievement-tiers';
import { openClaimCount } from '../../profile/achievements';
import { dailyBonus, questClaimable, questEnded } from '../../profile/quest-catalogue';
import { serverClaimCount } from '../../profile/server-achievements';

/** The tabs of Goals in their order (#3085). */
export const GOALS_TABS = ['daily', 'weekly', 'ach'] as const;
export type GoalsTab = typeof GOALS_TABS[number];
/** How many entries of each tab have gold to collect. */
export type GoalClaims = Readonly<Record<GoalsTab, number>>;

/** What the counts read; the home screen and Goals pass their own ports. */
export interface GoalClaimPorts {
  session: Pick<SessionView, 'stats'>;
  query: Pick<SessionQuery, 'features'>;
  quests?: Pick<QuestUi, 'view'>;
  achievementRewards?: Pick<NonNullable<UiContext['achievementRewards']>, 'tiers'>;
  now?: () => number;
}

/** Rewards of one period that wait for their claim: finished quests (#1408) and today's bonus (#3256); 0 while the board is not available. */
export const questClaimCount = (state: QuestState | null | undefined, period: 'daily' | 'weekly', at = Date.now()): number => {
  const list = state?.[period];
  return list ? list.quests.filter(quest => questClaimable(quest, at)).length + (dailyBonus(list)?.claimable ? 1 : 0) : 0;
};

/** Achievements with gold to collect (#1406, #1871): capped by the server's tiers, and 0 while those load. */
function achievementClaims(ctx: GoalClaimPorts, profile: Profile): number {
  const st = ctx.session.stats?.[profile.id];
  if (!st || !ctx.query.features.progression) return 0;
  const reply = ctx.achievementRewards?.tiers(profile.id);
  if (reply === null) return 0;
  const owned = ownedCounts(profile.inventory);
  return reply ? serverClaimCount(st, owned, reply) : openClaimCount(st, owned);
}

/** The gold each tab of Goals has to collect. Over the pause list achievements are a running preview without claims, so they count none. */
export function goalClaims(ctx: GoalClaimPorts, profile: Profile | null | undefined, pause = false): GoalClaims {
  if (!profile) return { daily: 0, weekly: 0, ach: 0 };
  const state = ctx.quests?.view(profile.id).state, at = ctx.now?.() ?? Date.now();
  return { daily: questClaimCount(state, 'daily', at), weekly: questClaimCount(state, 'weekly', at), ach: pause ? 0 : achievementClaims(ctx, profile) };
}

/** Every entry of Goals with gold to collect. */
export const goalClaimSum = (claims: GoalClaims): number => GOALS_TABS.reduce((sum, tab) => sum + claims[tab], 0);

/** The mark on the Goals entry of the bottom bar (#3176), first match wins: gold to collect, open quests, a reward that still saves, all done. */
export type GoalsMark = { kind: 'gold' | 'open'; n: number } | { kind: 'saving' | 'done' };
/** Null: nothing to say, as without a profile or while the board loads. An event quest past its event is neither open nor in the way of the check (#1586). */
export function goalsMark(ctx: GoalClaimPorts, profile: Profile | null | undefined): GoalsMark | null {
  const claims = goalClaimSum(goalClaims(ctx, profile));
  if (claims > 0) return { kind: 'gold', n: claims };
  const view = profile ? ctx.quests?.view(profile.id) : undefined;
  if (!view?.state) return null;
  const at = ctx.now?.() ?? Date.now(), quests = [...view.state.daily.quests, ...view.state.weekly.quests];
  const open = quests.filter(quest => quest.progress < quest.target && !questEnded(quest, at)).length;
  if (open > 0) return { kind: 'open', n: open };
  // Only a saved receipt counts as collected, so the check never comes before the save.
  const receipts = [...quests.map(quest => quest.receipt), view.state.daily.bonus];
  return { kind: receipts.some(receipt => receipt && view.pendingReceiptIds.includes(receipt)) ? 'saving' : 'done' };
}

/** The tab on which Goals opens: the first with gold to collect, else Today. */
export const openingTab = (claims: GoalClaims): GoalsTab => GOALS_TABS.find(tab => claims[tab] > 0) ?? 'daily';
