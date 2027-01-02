import type { GameMode } from '../config/rules';
import { RUN_WIN_STEP, runStart, type RunRules } from '../config/run-bonuses';
import type { MatchStats } from '../sim/types';
import type { ProfileStats } from '../config/types';
import { CONTROL_HINT_GAME_LIMIT } from '../config/constants';
import { runWinsCounted } from '../data/run-wins';

export interface MatchResult {
  winner: 0 | 1;
  /** The score of the last set. */
  score: [number, number];
  /** The points of all sets, per side (`matchPoints`). */
  points: readonly [number, number];
  sets: [number, number];
  stats: MatchStats;
  maxDeficit: [number, number];
  playSeconds: number;
  level: number;
  mode: GameMode;
  turbo: boolean;
  setsMode: number;
  /** Played with custom rules that differ from the defaults (house-rules achievement). */
  houseRules?: boolean;
  /** Team match only (#3327): who the player's side played against (`teamRivals`). Two bots pay as a bot match does, however many people stand against them. */
  rivals?: 'bots' | 'people';
  /** Set by the host for a completed match, including a resolved Random selection. */
  arena?: import('../config/arenas').Arena;
  /** Local hour 0-23 at match end (owl secret). */
  hour: number;
}

/** Guests remembered for the invite achievement; more than the highest threshold, bounded so the stats doc stays small. */
export const LINK_JOIN_CAP = 16;

/** Remembers a link-joined guest by its invite hash. A known hash changes nothing; past the cap the oldest drops. */
export function recordLinkJoin(st: ProfileStats, hash: string): void {
  const joins = st.linkJoins ??= [];
  if (joins.includes(hash)) return;
  joins.push(hash);
  if (joins.length > LINK_JOIN_CAP) joins.splice(0, joins.length - LINK_JOIN_CAP);
}

/**
 * Union of two devices' join sets, `older` first: a hash keeps the age of its first appearance (like `recordLinkJoin`, a
 * repeat does not refresh it) and past the cap the oldest drop. Pure; absent sets count as empty.
 */
export function mergeLinkJoins(older: readonly string[] | undefined, newer: readonly string[] | undefined): string[] {
  return [...new Set([...(older ?? []), ...(newer ?? [])])].slice(-LINK_JOIN_CAP);
}

/** Receipts kept per profile; older ones are long past any redelivery (a wrong-match message is rejected by the protocol anyway). */
export const AFK_RECEIPT_CAP = 8;
/** Longest receipt id the codec accepts. */
export const AFK_RECEIPT_MAX_LEN = 64;

export function hasAfkReceipt(st: ProfileStats, id: string): boolean { return !!st.afkReceipts?.includes(id); }
/** Remembers a credited AFK end; the oldest receipt drops past the cap. */
export function addAfkReceipt(st: ProfileStats, id: string): void {
  const list = st.afkReceipts ??= [];
  if (!list.includes(id)) list.push(id);
  if (list.length > AFK_RECEIPT_CAP) list.splice(0, list.length - AFK_RECEIPT_CAP);
}

export interface AfkRecord {
  winner: 0 | 1;
  /** Points of finished sets plus the open set, per side. */
  points: readonly [number, number];
  stats: MatchStats;
  playSeconds: number;
}
/**
 * Records an AFK end for the profile playing `side`: the game and its declared outcome plus the facts that were observed
 * (points, touches, smashes, faults, rally, time). Completion feats (shutout, comeback, series, clean win) need a
 * finished game and are not granted. No save, no achievements check.
 */
export function recordAfkSide(st: ProfileStats, side: 0 | 1, r: AfkRecord): void {
  recordForfeitSide(st, side, r.winner);
  // The declared outcome moves the win streak like a finished online game (ruling on #282).
  moveStreak(st, r.winner === side);
  addObservedCounters(st, side, r);
}

function moveStreak(st: ProfileStats, won: boolean): void {
  if (won) { st.streak++; st.bestStreak = Math.max(st.bestStreak, st.streak); } else st.streak = 0;
}

/** The counters a match shows while it runs: points, touches, smashes, faults, rally, time. No game, outcome or reward. */
export function addObservedCounters(st: ProfileStats, side: 0 | 1, r: Pick<AfkRecord, 'points' | 'stats' | 'playSeconds'>): void {
  const other = side === 0 ? 1 : 0;
  st.points += r.points[side]; st.pointsAgainst += r.points[other];
  st.touches += r.stats.touches[side]; st.smashes += r.stats.smashes[side]; st.faults += r.stats.faults[side];
  st.longestRally = Math.max(st.longestRally, r.stats.longest);
  st.seconds += Math.round(r.playSeconds);
  st.maxSmashGame = Math.max(st.maxSmashGame, r.stats.smashes[side]);
}

/** One more online win; call only for a win that `wins` counts too (game, AFK and forfeit ends alike). */
export function recordOnlineWin(st: ProfileStats): void { st.onlineWins = (st.onlineWins ?? 0) + 1; }

export function bumpSecret(st: ProfileStats, key: string, n = 1): void {
  st.secret = st.secret || {};
  st.secret[key] = (st.secret[key] || 0) + n;
}

/** A scored forfeit counts only the game and its outcome, without played-match feats or rewards (the streak and toasts live in `settleGame`). */
export function recordForfeitSide(st: ProfileStats, side: 0 | 1, winner: 0 | 1): void {
  st.games++;
  if (winner === side) st.wins++; else st.losses++;
}

/**
 * A local give-up against a bot (#2410): one game and one loss, the counters of what was played, the stats streak broken. No feat
 * counter: giving up wins nothing and `zero` (lost without a point) must not be reachable by quitting at 0:0.
 */
export function recordGiveUpSide(st: ProfileStats, side: 0 | 1, r: Omit<MatchResult, 'hour'>): void {
  recordForfeitSide(st, side, side === 0 ? 1 : 0);
  moveStreak(st, false);
  addObservedCounters(st, side, r);
}

/** Records one finished game for the profile playing `side`. No save, no achievements check. */
export function recordProfileSide(st: ProfileStats, side: 0 | 1, r: MatchResult): void {
  const won = r.winner === side, other = side === 0 ? 1 : 0;
  recordForfeitSide(st, side, r.winner);
  moveStreak(st, won);
  addObservedCounters(st, side, r);
  if (r.mode === 'bot' && won) st.botWins[r.level] = (st.botWins[r.level] ?? 0) + 1;
  st.secret = st.secret || {};
  if (r.arena) st.secret[`arena_${r.arena}`] = 1;
  if (r.hour < 5) st.secret.owl = 1;
  if (!won && r.score[side] === 0 && r.setsMode === 1) st.secret.zero = (st.secret.zero || 0) + 1;
  if (won && r.score[other] === 0 && r.setsMode === 1) st.shutouts++;
  if (won && r.maxDeficit[side] >= 5) st.comebacks++;
  if (won && r.turbo) st.turboWins++;
  if (won && r.setsMode > 1) st.bo3Wins++;
  if (won && r.stats.faults[side] === 0) st.cleanWins++;
}

/**
 * Records one match of a Bonus Run, finished or given up (`gaveUp`), for the player on side 0 (#3099). The whole run is one match,
 * counted at the end of its first one, and one win, counted when match `RUN_WIN_STEP` is won; lost before that, it is one loss. What
 * was played adds up from every match, without the points either side had at the start. Streaks stay as they are, and so does each
 * record a bonus makes too easy: longest rally, clean wins, shutouts and wins by bot level.
 */
export function recordRunSide(st: ProfileStats, r: MatchResult, run: RunRules, gaveUp: boolean): void {
  const won = !gaveUp && r.winner === 0, [own, rival] = runStart(run), secret = st.secret ??= {};
  if (run.step === 1) st.games++;
  if (won && run.step === RUN_WIN_STEP) st.wins++;
  if (!won && run.step <= RUN_WIN_STEP) st.losses++;
  addObservedCounters(st, 0, { ...r, points: [Math.max(0, r.points[0] - own), Math.max(0, r.points[1] - rival)], stats: { ...r.stats, longest: 0 } });
  if (won) secret.runwins = runWinsCounted(st) + 1;
  if (gaveUp) return;
  if (r.arena) secret[`arena_${r.arena}`] = 1;
  if (r.hour < 5) secret.owl = 1;
  if (!won && r.score[0] === 0) secret.zero = (secret.zero ?? 0) + 1;
}

/**
 * Notes the wins of a Bonus Run; the most in one run stays. Returns whether `st` changed. The old best run is the start of `runwins`
 * (#3101), so it is kept there before a higher one replaces it: this runs before or after `recordRunSide` of the same match.
 */
export function recordRunBest(st: ProfileStats, wins: number): boolean {
  if (wins <= (st.runBest ?? 0)) return false;
  (st.secret ??= {}).runwins ??= runWinsCounted(st);
  st.runBest = wins;
  return true;
}

/** Records one finished tournament for the profile; `won` = it took first place. No save. */
export function recordTournament(st: ProfileStats, won: boolean): void {
  st.tournaments++;
  if (won) st.tournamentWins++;
}

/**
 * Whether the start-of-match control hint shows, given the finished `games` of each profile on a seat.
 * Guest and bot seats pass nothing; a match without any profile shows the hint, as does one with any profile below the limit.
 */
export function controlHintDue(seatGames: readonly number[]): boolean {
  return seatGames.length === 0 || seatGames.some(games => games < CONTROL_HINT_GAME_LIMIT);
}
