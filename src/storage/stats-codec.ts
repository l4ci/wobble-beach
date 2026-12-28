import { RUN_MAX_STEP } from '../config/run-bonuses';
import { newProfileStats } from '../profile/model';
import type { ProfileStats } from '../config/types';
import { clampStats } from './save-sanity';
import { AFK_RECEIPT_CAP, AFK_RECEIPT_MAX_LEN, LINK_JOIN_CAP } from '../profile/stats';
import { clampCareerStep } from '../profile/career';

/** Bounds of the claimed-tier map: more ids, longer ids or higher tiers than any catalogue has. */
const ACH_CLAIM_CAP = 128, ACH_CLAIM_ID_MAX_LEN = 64, ACH_CLAIM_MAX = 64;

/** Whole number >= 0; anything else (negative, NaN, Infinity, non-numeric) becomes 0. */
function wholeNonNeg(v: unknown): number { return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0; }

/** Required plain-number fields of the stats document. */
type RequiredNumberKey = { [K in keyof ProfileStats]-?: undefined extends ProfileStats[K] ? never : ProfileStats[K] extends number ? K : never }[keyof ProfileStats];
/** Counters coerced to whole numbers >= 0; economy and watching time have their own rules below. */
type CounterKey = Exclude<RequiredNumberKey, 'gold' | 'xp' | 'botWatchSeconds'>;

// `satisfies Record<CounterKey, true>`: a counter added to ProfileStats but missing here fails typecheck (#709 depends on it).
const COUNTER_SET = {
  games: true, wins: true, losses: true, points: true, pointsAgainst: true, touches: true, smashes: true, faults: true, longestRally: true,
  tournaments: true, tournamentWins: true, seconds: true, bestStreak: true, streak: true, shutouts: true, comebacks: true, turboWins: true,
  bo3Wins: true, cleanWins: true, maxSmashGame: true,
} as const satisfies Record<CounterKey, true>;

export const COUNTER_KEYS = Object.keys(COUNTER_SET) as readonly CounterKey[];

/** Merge stored fields over defaults; clamp economy to whole numbers and watching time to finite seconds >= 0. */
export function normStats(raw: unknown, clamp = true): ProfileStats {
  const st = raw && typeof raw === 'object' && !Array.isArray(raw) ? Object.assign(newProfileStats(), raw) : newProfileStats();
  st.gold = wholeNonNeg(st.gold); st.xp = wholeNonNeg(st.xp);
  // Every other counter reaches innerHTML in the stats screen, so a stored string must never survive decoding (#709).
  for (const k of COUNTER_KEYS) st[k] = wholeNonNeg(st[k]);
  st.botWins = Array.isArray(st.botWins) && st.botWins.length === 3 ? [wholeNonNeg(st.botWins[0]), wholeNonNeg(st.botWins[1]), wholeNonNeg(st.botWins[2])] : [0, 0, 0];
  st.secret = st.secret && typeof st.secret === 'object' && !Array.isArray(st.secret) ? Object.fromEntries(Object.entries(st.secret).map(([k, v]) => [k, wholeNonNeg(v)])) : {};
  if (typeof st.botWatchSeconds !== 'number' || !Number.isFinite(st.botWatchSeconds) || st.botWatchSeconds < 0) st.botWatchSeconds = 0;
  // Optional and absent until used, so stats stored before the invite achievement re-encode byte for byte.
  if (typeof st.inviteToken !== 'string') delete st.inviteToken;
  if (Array.isArray(st.linkJoins)) st.linkJoins = [...new Set(st.linkJoins.filter((h): h is string => typeof h === 'string'))].slice(-LINK_JOIN_CAP); else delete st.linkJoins;
  // Optional like the two above: an absent count keeps old documents (and their sync hash) unchanged.
  if (typeof st.rewardStreak === 'number' && Number.isFinite(st.rewardStreak) && st.rewardStreak >= 0) st.rewardStreak = Math.min(Math.floor(st.rewardStreak), Number.MAX_SAFE_INTEGER); else delete st.rewardStreak;
  // Optional lifetime counters: absent until used, so older documents keep their bytes (and sync hash).
  for (const k of ['onlineWins', 'goldEarned', 'achOwnGold', 'rewardLevel'] as const) if (typeof st[k] === 'number' && Number.isFinite(st[k]) && st[k]! >= 0) st[k] = Math.floor(st[k]!); else delete st[k];
  if (st.firstWinGold !== true) delete st.firstWinGold;
  // Optional receipts of credited AFK ends: bounded, unique, short strings; anything else (legacy or damaged) is dropped.
  if (Array.isArray(st.afkReceipts)) {
    const ids = [...new Set(st.afkReceipts.filter((v): v is string => typeof v === 'string' && v.length > 0 && v.length <= AFK_RECEIPT_MAX_LEN))].slice(-AFK_RECEIPT_CAP);
    if (ids.length) st.afkReceipts = ids; else delete st.afkReceipts;
  } else delete st.afkReceipts;
  // Optional claimed achievement tiers (#1406): short ids with a whole tier >= 1; absent until the first claim, so old documents keep their bytes.
  const tierMap = (v: unknown, keep: (id: string, tier: number) => boolean): Record<string, number> | undefined => {
    const all = v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v).map(([k, n]) => [k, Math.min(wholeNonNeg(n), ACH_CLAIM_MAX)] as const).filter(([k, n]) => keep(k, n)).slice(0, ACH_CLAIM_CAP) : [];
    return all.length ? Object.fromEntries(all) : undefined;
  };
  const claims = tierMap(st.achClaims, (k, n) => k.length > 0 && k.length <= ACH_CLAIM_ID_MAX_LEN && n > 0);
  if (claims) st.achClaims = claims; else delete st.achClaims;
  // Which of those claims were paid the lower gold (#2937): a tier from 0 up to the claimed one; absent until the first such claim.
  const low = tierMap(st.achLowFrom, (k, n) => n <= (claims?.[k] ?? -1));
  if (low) st.achLowFrom = low; else delete st.achLowFrom;
  // Optional career step (#1725): absent until the first career win, so old documents keep their bytes; a stored number outside
  // the ladder or not whole reads as the nearest valid step, anything else is dropped (read as 0).
  if (typeof st.careerStep === 'number' && !Number.isNaN(st.careerStep)) st.careerStep = clampCareerStep(st.careerStep); else delete st.careerStep;
  // The best Bonus Run (#2976): whole wins, no more than a run can have.
  if (typeof st.runBest === 'number' && st.runBest >= 1) st.runBest = Math.min(RUN_MAX_STEP, Math.floor(st.runBest)); else delete st.runBest;
  // Edited saves: plausibility bounds clamp instead of rejecting, so an honest save is never lost (config/save-limits).
  if (clamp) clampStats(st);
  return st;
}

/** Defaults for absent, corrupt or non-object input. */
export function decodeStats(raw: string | null, clamp = true): ProfileStats {
  try { return normStats(JSON.parse(raw || 'null'), clamp); } catch { return newProfileStats(); }
}

export function encodeStats(s: ProfileStats): string { return JSON.stringify(s); }
