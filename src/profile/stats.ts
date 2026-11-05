import type { GameMode } from '../config/rules';
import type { MatchStats } from '../sim/types';
import type { ProfileStats } from '../config/types';

export interface MatchResult {
  winner: 0 | 1;
  score: [number, number];
  sets: [number, number];
  stats: MatchStats;
  maxDeficit: [number, number];
  playSeconds: number;
  level: number;
  mode: GameMode;
  turbo: boolean;
  setsMode: number;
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

export function bumpSecret(st: ProfileStats, key: string, n = 1): void {
  st.secret = st.secret || {};
  st.secret[key] = (st.secret[key] || 0) + n;
}

/** A scored forfeit counts only the game and its outcome, without played-match feats or rewards. */
export function recordForfeitSide(st: ProfileStats, side: 0 | 1, winner: 0 | 1): void {
  st.games++;
  if (winner === side) st.wins++; else st.losses++;
}

/** Records one finished game for the profile playing `side`. No save, no achievements check. */
export function recordProfileSide(st: ProfileStats, side: 0 | 1, r: MatchResult): void {
  const won = r.winner === side, other = 1 - side;
  st.games++;
  if (won) { st.wins++; st.streak++; st.bestStreak = Math.max(st.bestStreak, st.streak); } else { st.losses++; st.streak = 0; }
  st.points += r.score[side]; st.pointsAgainst += r.score[other];
  st.touches += r.stats.touches[side]; st.smashes += r.stats.smashes[side]; st.faults += r.stats.faults[side];
  st.longestRally = Math.max(st.longestRally, r.stats.longest);
  st.seconds += Math.round(r.playSeconds);
  if (r.mode === 'bot' && won) st.botWins[r.level]++;
  st.maxSmashGame = Math.max(st.maxSmashGame, r.stats.smashes[side]);
  st.secret = st.secret || {};
  if (r.hour < 5) st.secret.owl = 1;
  if (!won && r.score[side] === 0 && r.setsMode === 1) st.secret.zero = (st.secret.zero || 0) + 1;
  if (won && r.score[other] === 0 && r.setsMode === 1) st.shutouts++;
  if (won && r.maxDeficit[side] >= 5) st.comebacks++;
  if (won && r.turbo) st.turboWins++;
  if (won && r.setsMode > 1) st.bo3Wins++;
  if (won && r.stats.faults[side] === 0) st.cleanWins++;
}

/** Records one finished tournament for the profile; `won` = it took first place. No save. */
export function recordTournament(st: ProfileStats, won: boolean): void {
  st.tournaments++;
  if (won) st.tournamentWins++;
}
