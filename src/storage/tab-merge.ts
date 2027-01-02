import { FIRST_WIN_GOLD } from '../data/economy';
import { CAREER_OPPONENTS } from '../data/career';
import { runWinsCounted } from '../data/run-wins';
import { claimGoldBetween } from '../profile/achievements';
import { levelRewards } from '../profile/economy';
import { AFK_RECEIPT_CAP, mergeLinkJoins } from '../profile/stats';
import { parseQuestState } from './quest-codec';
import { dailyBonus } from '../profile/quest-catalogue';
import type { QuestInstance, QuestPeriod, QuestState } from '../config/quests';
import type { Outfit, Profile, ProfileStats, Streak } from '../config/types';

/**
 * Three-way merges for two tabs that play the same guest save. `base` is what this tab last read or wrote, `mine` its
 * memory now, `stored` what another tab saved since. The stored save is the ground; only what this tab changed after `base`
 * goes on top. All functions are pure and return new values.
 */

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

type Field<K extends keyof ProfileStats> = (base: ProfileStats[K], mine: ProfileStats[K], stored: ProfileStats[K], all: { base: ProfileStats; mine: ProfileStats; stored: ProfileStats }) => ProfileStats[K];

/** A total: the stored one plus what this tab added (or spent). An optional total stays absent while nobody used it. */
function sum(base: number | undefined, mine: number | undefined, stored: number | undefined): number | undefined {
  return mine === undefined && stored === undefined ? undefined : Math.max(0, (stored ?? 0) + (mine ?? 0) - (base ?? 0));
}
const total = (base: number, mine: number, stored: number): number => Math.max(0, stored + mine - base);
const highest = (_base: number | undefined, mine: number | undefined, stored: number | undefined): number | undefined =>
  mine === undefined ? stored : Math.max(mine, stored ?? 0);
const record = (_base: number, mine: number, stored: number): number => Math.max(mine, stored);
/**
 * A run of wins: wins of this tab continue the stored run, a loss in this tab ends it. At 0 a loss leaves the number as it is, so
 * `lost` tells it from "not played"; above 0 an equal number is a match that moves no streak (Bonus Run).
 */
function run(base: number, mine: number, stored: number, lost: boolean): number {
  if (lost && base === 0) return mine;
  return mine === base ? stored : mine > base ? stored + mine - base : mine;
}

const lostSince = (all: { base: ProfileStats; mine: ProfileStats }): boolean => all.mine.losses > all.base.losses;

/** 0/1 marks among the secret counters; every other secret is a total. */
const isMark = (key: string): boolean => key === 'owl' || key === 'ran' || key.startsWith('arena_');

/** Exhaustive: a new stats field must say how two tabs meet in it. */
const FIELDS: { [K in keyof ProfileStats]-?: Field<K> } = {
  games: total, wins: total, losses: total, points: total, pointsAgainst: total, touches: total, smashes: total, faults: total,
  tournaments: total, tournamentWins: total, seconds: total, botWatchSeconds: total, shutouts: total, comebacks: total,
  turboWins: total, bo3Wins: total, cleanWins: total, gold: total, xp: total,
  onlineWins: sum, goldEarned: sum, achOwnGold: sum,
  longestRally: record, maxSmashGame: record,
  rewardLevel: highest, careerStep: highest, runBest: highest,
  streak: (base, mine, stored, all) => run(base, mine, stored, lostSince(all)),
  bestStreak: (_base, mine, stored, all) => Math.max(mine, stored, run(all.base.streak, all.mine.streak, all.stored.streak, lostSince(all))),
  rewardStreak: (base, mine, stored, all) => mine === undefined && stored === undefined ? undefined : run(base ?? 0, mine ?? 0, stored ?? 0, lostSince(all)),
  botWins: (base, mine, stored) => [total(base[0], mine[0], stored[0]), total(base[1], mine[1], stored[1]), total(base[2], mine[2], stored[2])],
  secret: (base, mine, stored, all) => {
    const out = { ...stored };
    for (const [key, n] of Object.entries(mine)) out[key] = isMark(key) ? Math.max(n, stored[key] ?? 0) : total(base[key] ?? 0, n, stored[key] ?? 0);
    // The first counted run win starts from the best run (`runWinsCounted`), so that start must not be added twice.
    if (mine.runwins !== undefined || stored.runwins !== undefined) out.runwins = total(runWinsCounted(all.base), runWinsCounted(all.mine), runWinsCounted(all.stored));
    return out;
  },
  inviteToken: (_base, mine, stored) => stored ?? mine,
  linkJoins: (_base, mine, stored) => mine || stored ? mergeLinkJoins(stored, mine) : undefined,
  afkReceipts: (_base, mine, stored) => mine || stored ? [...new Set([...(stored ?? []), ...(mine ?? [])])].slice(-AFK_RECEIPT_CAP) : undefined,
  firstWinGold: (_base, mine, stored) => stored ?? mine,
  achClaims: (_base, mine, stored) => {
    if (!mine || !stored) return stored ?? mine;
    const out = { ...stored };
    for (const [id, tier] of Object.entries(mine)) out[id] = Math.max(tier, stored[id] ?? 0);
    return out;
  },
  // Follows the claims: the tab that claimed an achievement further also knows what it was paid.
  achLowFrom: (_base, mine, stored, all) => {
    const out = { ...stored };
    for (const [id, tier] of Object.entries(all.mine.achClaims ?? {})) {
      if (tier <= (all.stored.achClaims?.[id] ?? 0)) continue;
      if (mine?.[id] === undefined) delete out[id]; else out[id] = mine[id];
    }
    return Object.keys(out).length ? out : undefined;
  },
  quests: (base, mine, stored) => mergeQuests(base, mine, stored),
};

/** The stats of a tab with `mine` in memory once it has taken in `stored`; nothing is lost and no one-time payment counts twice. */
export function mergeTabStats(base: ProfileStats, mine: ProfileStats, stored: ProfileStats): ProfileStats {
  const all = { base, mine, stored }, out = combine(all), twice = paidTwice(all);
  out.gold = Math.max(0, out.gold - twice.gold);
  if (twice.gold > 0 && out.goldEarned !== undefined) out.goldEarned = Math.max(0, out.goldEarned - twice.gold);
  if (twice.own > 0 && out.achOwnGold !== undefined) out.achOwnGold = Math.max(0, out.achOwnGold - twice.own);
  return out;
}
function combine(all: { base: ProfileStats; mine: ProfileStats; stored: ProfileStats }): ProfileStats {
  const { base, mine, stored } = all, out = { ...stored };
  function field<K extends keyof ProfileStats>(key: K): void {
    const merge = FIELDS[key] as unknown as Field<K>;   // TS loses which rule belongs to which field when it indexes the table
    const value = merge(base[key], mine[key], stored[key], all);
    if (value === undefined) delete out[key]; else out[key] = value;
  }
  for (const key of Object.keys(FIELDS) as (keyof ProfileStats)[]) field(key);
  return out;
}

/** Totals no purchase lowers. */
const GROWING = ['games', 'wins', 'losses', 'points', 'pointsAgainst', 'touches', 'seconds', 'xp', 'goldEarned'] as const;
/** Whether `stored` comes from a writer that had not read `base`: a tab of a version before this merge, open since then. */
export function wroteOver(base: ProfileStats, stored: ProfileStats): boolean {
  return GROWING.some(key => (stored[key] ?? 0) < (base[key] ?? 0));
}
/**
 * `mine` and a save that was written without reading ours: what the two share is unknown, so nothing is added up. Each total
 * keeps its higher value, the runs stay as in `mine`, and the gold is that of the side that earned more.
 */
export function keepHigher(mine: ProfileStats, stored: ProfileStats): ProfileStats {
  const min = (a: number | undefined, b: number | undefined): number => Math.min(a ?? 0, b ?? 0);
  // Measured from the lower of both, `stored + mine - base` is the higher one.
  const base: ProfileStats = { ...stored, secret: {} };
  for (const key of Object.keys(FIELDS) as (keyof ProfileStats)[]) {
    if (typeof mine[key] === 'number' || typeof stored[key] === 'number') Object.assign(base, { [key]: min(mine[key] as number | undefined, stored[key] as number | undefined) });
  }
  base.botWins = [min(mine.botWins[0], stored.botWins[0]), min(mine.botWins[1], stored.botWins[1]), min(mine.botWins[2], stored.botWins[2])];
  for (const key of Object.keys({ ...mine.secret, ...stored.secret })) base.secret[key] = min(mine.secret[key], stored.secret[key]);
  base.secret.runwins = min(runWinsCounted(mine), runWinsCounted(stored));
  const out = combine({ base, mine, stored });
  out.gold = (stored.goldEarned ?? 0) > (mine.goldEarned ?? 0) ? stored.gold : mine.gold;
  out.streak = mine.streak; out.bestStreak = Math.max(mine.bestStreak, stored.bestStreak);
  if (mine.rewardStreak === undefined) delete out.rewardStreak; else out.rewardStreak = mine.rewardStreak;
  const quests = mergeQuests(undefined, mine.quests, stored.quests, record);
  if (quests === undefined) delete out.quests; else out.quests = quests;
  return out;
}

/** Gold of the one-time payments both tabs made after `base`; `own`: the part of the lifetime gold achievement. */
function paidTwice({ base, mine, stored }: { base: ProfileStats; mine: ProfileStats; stored: ProfileStats }): { gold: number; own: number } {
  let gold = levelRewards(Math.max(1, base.rewardLevel ?? 1), Math.min(mine.rewardLevel ?? 1, stored.rewardLevel ?? 1)).gold, own = 0;
  if (!base.firstWinGold && mine.firstWinGold && stored.firstWinGold) gold += FIRST_WIN_GOLD;
  for (const o of CAREER_OPPONENTS.slice(base.careerStep ?? 0, Math.min(mine.careerStep ?? 0, stored.careerStep ?? 0))) gold += o.firstWinGold;
  for (const [id, tier] of Object.entries(mine.achClaims ?? {})) {
    const both = claimGoldBetween(id, base.achClaims?.[id] ?? 0, Math.min(tier, stored.achClaims?.[id] ?? 0), mine.achLowFrom?.[id] ?? tier);
    gold += both;
    if (id === 'goldearned') own += both;
  }
  const [b, m, s] = [base, mine, stored].map(st => receipts(parseQuestState(st.quests)));
  for (const [id, paid] of m!) if (s!.has(id) && !b!.has(id)) gold += paid;
  return { gold, own };
}
/** Gold of every paid quest and daily bonus on the current boards, by instance id. */
const receipts = (state: QuestState | null): Map<string, number> => {
  const paid = new Map((state ? [...state.daily.quests, ...state.weekly.quests] : []).filter(q => q.receipt).map(q => [q.id, q.gold]));
  const bonus = state ? dailyBonus(state.daily) : null;
  if (bonus?.receipt) paid.set(bonus.id, bonus.gold);
  return paid;
};

/**
 * Quest boards: per period the newer one stays; on the same board each quest adds up. The settlement sequence and the archive
 * belong to the matches that run in this tab, so they stay as this tab has them. A payload this build cannot read is kept.
 */
function mergeQuests(rawBase: unknown, rawMine: unknown, rawStored: unknown, add = total): unknown {
  if (rawStored === undefined) return rawMine;
  const base = parseQuestState(rawBase), mine = parseQuestState(rawMine), stored = parseQuestState(rawStored);
  if (!mine || !stored) return rawStored;
  return {
    ...stored, settlementSequence: mine.settlementSequence, archived: mine.archived,
    daily: mergeBoard(base?.daily, mine.daily, stored.daily, add), weekly: mergeBoard(base?.weekly, mine.weekly, stored.weekly, add),
  } satisfies QuestState;
}
function mergeBoard(base: QuestPeriod | undefined, mine: QuestPeriod, stored: QuestPeriod, add: typeof total): QuestPeriod {
  if (mine.key !== stored.key) return mine.key > stored.key ? mine : stored;
  if (!stored.quests.length) return mine;
  const before = base?.key === stored.key ? base.quests : [];
  const bonus = stored.bonus ?? mine.bonus;
  return { ...stored, ...(bonus ? { bonus } : {}), quests: stored.quests.map(s => {
    // Two boards drawn apart can differ (the draw reads the inventory): the stored goal stays.
    const m = mine.quests.find(q => q.id === s.id && q.typeId === s.typeId && q.target === s.target);
    return m ? mergeQuest(before.find(q => q.id === s.id && q.typeId === s.typeId), m, s, add) : s;
  }) };
}
function mergeQuest(base: QuestInstance | undefined, mine: QuestInstance, stored: QuestInstance, add: typeof total): QuestInstance {
  const distinct = [...new Set([...stored.distinct, ...mine.distinct])].slice(0, stored.target), receipt = stored.receipt ?? mine.receipt;
  const progress = distinct.length ? distinct.length : add(base?.progress ?? 0, mine.progress, stored.progress);
  return { ...stored, distinct, progress: receipt ? stored.target : Math.min(stored.target, progress), ...(receipt ? { receipt } : {}) };
}

/** The bot streak of one level; the best run also covers the run both tabs played together. `played`: a match just ended here. */
export function mergeTabStreak(base: Streak, mine: Streak, stored: Streak, played = false): Streak {
  const cur = run(base.cur, mine.cur, stored.cur, played && mine.cur === 0);
  return { cur, best: Math.max(mine.best, stored.best, cur) };
}

/** One profile: a field this tab changed wins, items and outfit slots of both tabs stay. */
export function mergeTabProfile(base: Profile, mine: Profile, stored: Profile): Profile {
  const out: Profile = { ...stored };
  function field<K extends keyof Profile>(key: K): void {
    if (same(base[key], mine[key])) return;
    if (mine[key] === undefined) delete out[key]; else out[key] = mine[key];
  }
  for (const key of new Set([...Object.keys(base), ...Object.keys(mine)]) as Set<keyof Profile>) if (key !== 'inventory' && key !== 'outfits') field(key);
  out.inventory = [...new Set([...stored.inventory, ...mine.inventory.filter(id => !base.inventory.includes(id))])];
  const slots = Math.max(stored.outfits?.length ?? 0, mine.outfits?.length ?? 0);
  if (slots) out.outfits = Array.from({ length: slots }, (_, i): Outfit | null => {
    const now = mine.outfits?.[i] ?? null;
    return same(now, base.outfits?.[i] ?? null) ? stored.outfits?.[i] ?? null : now;
  });
  return out;
}

/**
 * The profile list: the stored order, then the profiles this tab created. A profile this tab deleted goes, and one that
 * another tab deleted does not come back.
 */
export function mergeTabProfiles(base: Profile[], mine: Profile[], stored: Profile[]): Profile[] {
  const was = new Map(base.map(p => [p.id, p])), now = new Map(mine.map(p => [p.id, p])), there = new Set(stored.map(p => p.id));
  const kept = stored.filter(p => now.has(p.id) || !was.has(p.id)).map(p => {
    const b = was.get(p.id), m = now.get(p.id);
    return b && m ? mergeTabProfile(b, m, p) : p;
  });
  return [...kept, ...mine.filter(p => !there.has(p.id) && !was.has(p.id))];
}
