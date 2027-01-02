import { isMatchVoidReason, type AccountCollection, type MatchVoidReason, type PublicProfileStats, type VerifiedResult } from '@wobble/shared';
import { ARENAS, careerOpponent, matchArena, ACH_TIERS, achReported, decodeProfiles, decodeStats, newProfileStats, ownedCounts, seatView, settleVerified } from '@wobble/shared/match';
import { neverPlayable, type StoredTicket } from './match-store';
import type { HeldSeats } from './ending-counts';

/**
 * Achievement progress on the server (#1481, option A of the decision on that issue): the server pays an achievement tier only
 * when its own facts reach it, never on the statistics the client uploads. Per (account, profile) it keeps:
 * - a baseline frozen once at the cutover (#1347): the profile's uploaded statistics, inventory and claimed tiers at that moment,
 *   at the same trust as the opening gold balance. Empty until then.
 * - counters of the verified tickets settled since (since the baseline once it exists), counted with the client's own rules
 *   (`settleVerified`), so a verified match moves each counter exactly as it moves the client's statistics.
 * An achievement the server counts (`COUNTED`) reaches baseline + counters. Those of `CHECKED` (#2937) never read the baseline,
 * for their count, because its numbers came from the game: rally, comebacks and clean count from the release on, won run matches (#3101) from version 0.39.0 on, the others from the
 * server's own tables (`LookedUp`). A tier the server already paid on the frozen baseline stays claimable (`keptTier`). Wardrobe and sets read the baseline inventory plus the items the ledger booked as purchases. The
 * achievements only the game can report (`achReported`) have no other server tier; `achievement-claims.ts` pays them on its word.
 */
export type Stats = ReturnType<typeof newProfileStats>;
export interface AchievementBaseline { stats: Stats; inventory: string[]; claims: Record<string, number>; at: number }
/** A ticket's place in issue order: issue time, then id (two tickets can share a millisecond). */
export interface TicketKey { at: number; id: string }
/** Whether `a` comes before `b` in issue order. Ids compare by code unit, as PostgreSQL's "C" collation does. */
export const before = (a: TicketKey, b: TicketKey): boolean => a.at < b.at || (a.at === b.at && a.id < b.id);
/** `through`: the latest ticket counted in issue order, from which the next one looks for unsettled tickets (`breaksStreak`). */
export interface AchievementProgress { counters: Stats; through: TicketKey | null }
export interface ProgressRow { baseline: AchievementBaseline | null; progress: AchievementProgress | null }
/** What `breaksStreak` reads of another ticket of the profile. */
export type TicketGap = Pick<StoredTicket, 'id' | 'issuedAt' | 'status' | 'mode' | 'startedAt'> & { reason: string | null; /** A playtest (#2982): no achievement counts it, so it breaks no streak either. */ playtest: boolean };

/**
 * The achievements the server counts from verified tickets, and how a counter joins the baseline: a total adds, a best value
 * (most smashes in one game, longest win streak) takes the larger of the two.
 */
export const COUNTED: Readonly<Record<string, 'sum' | 'max' | 'union'>> = {
  arenas: 'union', games: 'sum', wins: 'sum', points: 'sum', touches: 'sum', smashes: 'sum', smashgame: 'max', streak: 'max', bothard: 'sum',
  shutouts: 'sum', turbo: 'sum', bo3: 'sum', onlinewins: 'sum', houserules: 'sum', zero: 'sum', time: 'sum',
};

/** What the server looks up of one profile for the achievements no counter holds (#2937). */
export interface LookedUp {
  /** Tournaments the profile won: brackets whose podium the server registered. */
  tours: number;
  /** Gold the ledger paid the profile, without what this achievement itself paid. The opening balance is not in it: that number came from the game. */
  goldearned: number;
  /** Players bound to the account's invitation. */
  invites: number;
  /** 1 once two settled online matches with the same other account exist, else 0. */
  rematch: number;
}
export const NOTHING_LOOKED_UP: LookedUp = { tours: 0, goldearned: 0, invites: 0, rematch: 0 };

/** The achievements whose value is only the server's own (#2937), with that value. */
const CHECKED: Readonly<Record<string, (counted: Stats, found: LookedUp) => number>> = {
  rally: st => st.longestRally, comebacks: st => st.comebacks, clean: st => st.cleanWins,
  runwins: st => st.secret.runwins ?? 0,
  tours: (_, f) => f.tours, goldearned: (_, f) => f.goldearned, invites: (_, f) => f.invites, rematch: (_, f) => f.rematch,
};
/** The server's value of each achievement in `CHECKED`: what the list shows and what a claim is measured on. */
export function checkedCounts(row: ProgressRow, found: LookedUp): Record<string, number> {
  const counted = row.progress ? statsOf(row.progress.counters) : newProfileStats();
  return Object.fromEntries(Object.entries(CHECKED).map(([id, of]) => [id, whole(of(counted, found))]));
}

/** The statistics fields the counters keep: what the counted achievements read, plus the running streak. */
const countersOf = (st: Stats): Stats => ({
  ...newProfileStats(),
  games: st.games, wins: st.wins, points: st.points, touches: st.touches, smashes: st.smashes, maxSmashGame: st.maxSmashGame,
  streak: st.streak, bestStreak: st.bestStreak, botWins: [st.botWins[0], st.botWins[1], st.botWins[2]], shutouts: st.shutouts,
  longestRally: st.longestRally, comebacks: st.comebacks, cleanWins: st.cleanWins,
  turboWins: st.turboWins, bo3Wins: st.bo3Wins, onlineWins: st.onlineWins ?? 0, seconds: st.seconds,
  secret: { ...Object.fromEntries(ARENAS.filter(id => st.secret?.[`arena_${id}`]).map(id => [`arena_${id}`, 1])), houserules: st.secret?.houserules ?? 0, zero: st.secret?.zero ?? 0, runwins: st.secret?.runwins ?? 0 },
});
/** Stored counters or a stored baseline, read back through the client's codec (missing fields read 0). */
export const statsOf = (body: unknown): Stats => decodeStats(body === null || body === undefined ? null : JSON.stringify(body));

/**
 * The progress after the verified `result` of ticket `t` settled for the profile on seat `side`: the client's settlement run on
 * the counters, plus the result's touches (`settleVerified` keeps only the score facts). `broken`: an unsettled ticket of the
 * profile lies between the last counted one and `t` (`breaksStreak`), so the running streak starts again. `idle`: the local
 * two-player rule, as the ledger books it. A match of a Bonus Run (#3099) leaves the streak and `through` alone, so it can neither
 * end nor hide a gap; before the first other match `through` is the start of time, where no streak can break. Unchanged when the settlement counts nothing (bot vs bot).
 */
export function advanceProgress(p: AchievementProgress | null, t: StoredTicket, side: 0 | 1, result: VerifiedResult, idle: readonly [boolean, boolean] | null, broken: boolean): AchievementProgress | null {
  const st = p ? statsOf(p.counters) : newProfileStats();
  const { run } = t.rules;
  if (broken && !run) st.streak = 0;
  const { cleanWins } = st;
  // The hour feeds only the owl secret, the inventory only milestone items: neither is counted.
  if (!settleVerified(st, result, t.rules, side, { hour: 12, inventory: [], ...(idle ? { idle } : {}) })) return p;
  if (!result.ending || result.ending === 'one-receipt') {
    // The arena of a run follows the run, not the match seed, so its ticket names it; one from an older client does not.
    const arena = run ? run.arena : (t.career && careerOpponent(t.career.id)?.arena) ?? matchArena(t.rules.custom, t.seed);
    if (arena) st.secret[`arena_${arena}`] = 1;
  }
  const own = seatView(result, t.rules, side);
  st.touches += own.result.touches?.[own.side] ?? 0;
  // A result verified before #2937 does not say whether the side had a fault, so it is no clean win.
  if (!result.faults) st.cleanWins = cleanWins;
  if (run) return { counters: countersOf(st), through: p?.through ?? { at: 0, id: '' } };
  const key = { at: t.issuedAt, id: t.id };
  return { counters: countersOf(st), through: p?.through && before(key, p.through) ? p.through : key };
}

/**
 * Whether a void reason is the server's doing, not the player's: a deploy changed the canonical version, or a ranked pairing broke
 * at issue. `released` is the player's doing but no match: the client gave the ticket back before the start mark (#2706), and a
 * started ticket cannot be released. Every reason is classified, so a new one fails the type check until it is.
 */
const SERVER_VOID: Record<MatchVoidReason, boolean> = {
  version: true, interrupted: true, unattested: false, untouched: false, undecided: false, simultaneous: false, diverged: false, unconfirmed: false, released: true,
};

/**
 * Whether ticket `t` starts the streak again: `t` comes before the last counted ticket in issue order (it settles out of
 * order), or another ticket of the profile, between the last counted one and `t` in issue order, did not settle (open, rejected, or void for
 * a reason of the player's side); an open spare nobody can have played is no such gap (`neverPlayable`, #2779). A player who drops a losing log lets its ticket expire, and one who holds logs back could
 * settle them in an order of their choice; without this rule either would continue the streak. Nothing breaks before the first
 * counted ticket.
 */
export function breaksStreak(p: AchievementProgress | null, t: Pick<StoredTicket, 'id' | 'issuedAt'>, others: readonly TicketGap[], startMarkSince: number): boolean {
  const from = p?.through ?? null;
  if (from === null) return false;
  const key = { at: t.issuedAt, id: t.id };
  if (before(key, from)) return true;
  return others.some(u => !u.playtest && before(from, { at: u.issuedAt, id: u.id }) && before({ at: u.issuedAt, id: u.id }, key)
    && !neverPlayable(u, startMarkSince) && (u.status === 'open' || u.status === 'rejected' || (u.status === 'void' && !(isMatchVoidReason(u.reason) && SERVER_VOID[u.reason]))));
}

/**
 * The tier of achievement `id` the statistics of a frozen baseline reach, outside the counted ones: until #2937 the server paid these tiers on the
 * baseline alone, so they stay claimable at the amounts of then. 0 for lifetime gold and won run matches (#3101), which paid nothing then.
 */
export function keptTier(frozen: Stats | undefined, id: string): number {
  const a = ACH_TIERS.find(x => x.id === id);
  if (!a || !frozen || id === 'goldearned' || id === 'runwins' || !(achReported(id) || Object.hasOwn(CHECKED, id))) return 0;
  const value = a.val(frozen);
  return a.thresholds.filter(n => value >= n).length;
}

/**
 * The tier of achievement `id` the server's facts reach for one profile: `row` (baseline and counters) and `purchased`, the
 * items the ledger booked as the profile's purchases, and `found`. 0 for an unknown id; for one only the game can report, whose tiers the account decides (`reportedTiers`).
 */
export function reachedTier(row: ProgressRow, purchased: readonly string[], id: string, found: LookedUp): number {
  const a = ACH_TIERS.find(x => x.id === id);
  if (!a || achReported(id)) return 0;
  const base = row.baseline?.stats ?? newProfileStats();
  let value: number;
  if (Object.hasOwn(CHECKED, id)) value = checkedCounts(row, found)[id]!;
  else if (a.fromInventory) value = a.val(base, ownedCounts([...new Set([...(row.baseline?.inventory ?? []), ...purchased])]));
  else if (COUNTED[id] === 'union') {
    const played = row.progress?.counters.secret;
    value = a.val({ ...base, secret: { ...base.secret, ...played } });
  }
  else {
    const own = a.val(base), counted = row.progress ? a.val(statsOf(row.progress.counters)) : 0;
    value = COUNTED[id] === 'max' ? Math.max(own, counted) : own + counted;
  }
  return Math.max(keptTier(row.baseline?.stats, id), a.thresholds.filter(n => value >= n).length);
}

/** A stored count as a whole number of at least 0: the public reply carries integers only. */
const whole = (v: number | undefined): number => (Number.isFinite(v) ? Math.max(0, Math.floor(v!)) : 0);

/**
 * The public statistics of one profile (#2325 T2): the six numbers of the profile card, joined like the achievements that read
 * them (`COUNTED`): totals add baseline and counters, the best streak takes the larger. A profile without a row reads zeros.
 */
export function publicStatsOf(row: ProgressRow): PublicProfileStats {
  const base = row.baseline?.stats ?? newProfileStats(), counted = row.progress ? statsOf(row.progress.counters) : newProfileStats();
  const sum = (f: (st: Stats) => number | undefined): number => whole(f(base)) + whole(f(counted));
  // A frozen baseline can hold more wins than matches; capped here, no client shows a win rate over 100 %.
  const matches = sum(st => st.games);
  return {
    matches, wins: Math.min(sum(st => st.wins), matches), bestStreak: Math.max(whole(base.bestStreak), whole(counted.bestStreak)),
    onlineWins: sum(st => st.onlineWins), smashes: sum(st => st.smashes), seconds: sum(st => st.seconds),
  };
}

/**
 * The baseline of `profileId` from the account's stored documents at `at`, as the cutover (#1347) freezes it: the statistics of
 * `stats:<id>` (through the client's codec), the inventory of `profile:<id>` and the claimed tiers (`achClaims`). A missing or
 * unreadable document reads as a fresh profile.
 */
export function baselineOf(collection: AccountCollection | undefined, profileId: string, at: number): AchievementBaseline {
  const body = (key: string): unknown => collection?.find(d => d.key === key)?.body ?? null;
  const stats = statsOf(body(`stats:${profileId}`)), profileBody = body(`profile:${profileId}`);
  const profile = profileBody === null ? undefined : decodeProfiles(JSON.stringify([profileBody]), null, () => profileId).profiles[0];
  const claims: Record<string, number> = {};
  for (const [id, tier] of Object.entries(stats.achClaims ?? {})) if (Number.isInteger(tier) && tier > 0) claims[id] = tier;
  const { achClaims: _claims, quests: _quests, ...rest } = stats;
  return { stats: rest, inventory: [...(profile?.inventory ?? [])], claims, at };
}

/**
 * The seats of `t` that hold an (account, profile), with their side: each (account, profile) once, from its lower side. Both
 * stores count from this list, so a ticket counts once per profile. One profile on both seats cannot happen today (an online
 * ticket refuses its own account as opponent); if it ever does, side 0 counts. `held`: the seats whose match gold the
 * settlement holds (`heldSeats`, #1480); a held seat gains no progress from the match (#1496), the other seat counts as usual.
 */
export const progressSeats = (t: StoredTicket, held: HeldSeats | null = null): (readonly [string, string, 0 | 1])[] =>
  ([[t.accountId, t.profileId, 0], [t.opponentAccountId, t.opponentProfileId, 1]] as const)
    .filter((s): s is readonly [string, string, 0 | 1] => s[0] !== null && s[1] !== null && !held?.[s[2]])
    .filter((s, i, all) => all.findIndex(o => o[0] === s[0] && o[1] === s[1]) === i);

/**
 * Counts a ticket's seats inside the store's settling write; a fault is reported, never thrown (shadow). `gaps`: the profile's
 * tickets. `held`: the seats the settlement holds (`heldSeats`), which count nothing (`progressSeats`).
 */
export interface ProgressCreditor {
  credit(t: StoredTicket, result: VerifiedResult, at: number, idle: readonly [boolean, boolean] | null, gaps: (accountId: string, profileId: string) => TicketGap[], held: HeldSeats | null): void;
}

const copyRow = (r: ProgressRow): ProgressRow => JSON.parse(JSON.stringify(r)) as ProgressRow;

/** In-memory twin of the PostgreSQL progress rows (`pg-achievement-progress.ts`); `credit` runs in the memory match store's settling write. `startMarkSince`: see `neverPlayable`. */
export function memoryAchievementProgress(startMarkSince = -Infinity, onError: (error: unknown) => void = e => console.error(`achievement progress failed: ${e instanceof Error ? e.name : 'unknown'}`)) {
  const rows = new Map<string, ProgressRow>();
  const key = (a: string, p: string): string => `${a}\u0000${p}`;
  const read = (a: string, p: string): ProgressRow => copyRow(rows.get(key(a, p)) ?? { baseline: null, progress: null });
  const creditor: ProgressCreditor = {
    credit(t, result, _at, idle, gaps, held) {
      try {
        // Computed for every seat before anything is written, so a fault leaves no half count.
        const next = progressSeats(t, held).map(([a, p, side]) => {
          const row = read(a, p), broken = breaksStreak(row.progress, t, gaps(a, p), startMarkSince);
          return [a, p, { ...row, progress: advanceProgress(row.progress, t, side, result, idle, broken) }] as const;
        });
        for (const [a, p, row] of next) rows.set(key(a, p), copyRow(row));
      } catch (e) { onError(e); }
    },
  };
  return {
    ...creditor,
    read,
    /** The frozen baseline of each profile of the account. */
    baselines: (a: string): AchievementBaseline[] => [...rows].flatMap(([k, r]) => (k.startsWith(`${a}\u0000`) && r.baseline ? [r.baseline] : [])),
    freeze(a: string, p: string, baseline: AchievementBaseline): boolean {
      if (rows.get(key(a, p))?.baseline) return false;
      rows.set(key(a, p), copyRow({ baseline, progress: null }));
      return true;
    },
    async deleteAllForAccount(accountId: string): Promise<void> { for (const k of rows.keys()) if (k.startsWith(`${accountId}\u0000`)) rows.delete(k); },
  };
}
