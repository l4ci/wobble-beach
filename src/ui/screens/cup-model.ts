import { TOUR_MIN_PLAYERS, type TourPlaces, type ChallengeRules } from '@wobble/shared/protocol';
import { filledBy, matchNumbers, roundName } from '../../tournament/bracket';
import { podium } from '../../tournament/tree';
import type { Match, Tournament } from '../../tournament/model';
import type { CupList, CupMatch, CupView } from '../contracts/online-tournament';

/** Most sets a room with so many places may play. */
export const cupMaxSets = (places: number): 1 | 3 => (places >= 16 ? 1 : 3);
/** The note under the choice of who sees the room. A public room is always explained; what the server has not said yet about profile and friends stays unsaid. */
export function cupNote({ profile, friendsSee }: Pick<CupList, 'profile' | 'friendsSee'>, open: boolean): 'cup.publicNote' | 'cup.needsProfile' | 'cup.privateNote' | 'cup.linkNote' | null {
  if (open) return 'cup.publicNote';
  if (profile === false) return 'cup.needsProfile';
  if (profile === null || friendsSee === null) return null;
  return friendsSee ? 'cup.privateNote' : 'cup.linkNote';
}
/** Settings a room can have: more sets than its places allow become the most it can play. */
export function cupRules(places: TourPlaces, rules: ChallengeRules): ChallengeRules {
  const max = cupMaxSets(places);
  return { turbo: rules.turbo, setsMode: rules.setsMode > max ? max : rules.setsMode, custom: { ...rules.custom, sets: Math.min(rules.custom.sets, max) } };
}

/** Median length to 5 and to 15 points with that many players (design of #2892); points between grow evenly, best of three takes 2.4 times as long. */
const MINUTES: Record<TourPlaces, readonly [number, number]> = { 4: [6, 14], 8: [9, 21], 16: [13, 29] };
/** About how many minutes a full tournament takes, in steps a player reads as a guess; null with custom rules, which can change everything. */
export function cupMinutes(places: TourPlaces, rules: ChallengeRules): number | null {
  if (rules.custom.on) return null;
  const [five, fifteen] = MINUTES[places], points = rules.turbo ? 10 : 15;
  return Math.max(5, Math.round((five + (fifteen - five) * (points - 5) / 10) * (rules.setsMode === 1 ? 1 : 2.4) / 5) * 5);
}

export const canStart = (v: CupView): boolean => v.players.length >= TOUR_MIN_PLAYERS;

/** What the running tournament asks of this player now. `index`: the match in `tour.order`; `side`: this player's place in it. */
export type CupTurn =
  | { kind: 'ready' | 'live' | 'told' | 'stranded'; index: number; side: 0 | 1; opponent: number; round: string }
  /** `after`: number and index of the match the opponent comes from. */
  | { kind: 'wait'; index: number; round: string; after: { n: number; index: number } | null }
  | { kind: 'out' };

export function roundOf(tour: Tournament, m: Match): string | null {
  const r = tour.rounds.findIndex(round => round.includes(m));
  return r < 0 ? null : roundName(r, tour.rounds.length);
}

export function cupTurn(v: CupView, thirdName: string): CupTurn {
  const tour = v.tour!, me = v.players.findIndex(p => p.me);
  const index = tour.order.findIndex((m, i) => v.matches[i]?.st !== 'done' && !m.done && (m.a === me || m.b === me));
  const m = tour.order[index];
  if (!m) return { kind: 'out' };
  const round = roundOf(tour, m) ?? thirdName, side: 0 | 1 = m.a === me ? 0 : 1, opponent = side === 0 ? m.b : m.a;
  if (typeof opponent === 'number') {
    const live = v.matches[index]!.st === 'live';
    return { kind: !live ? 'ready' : v.playing ? 'live' : v.told ? 'told' : 'stranded', index, side, opponent, round };
  }
  const from = filledBy(m, side === 0 ? 'b' : 'a')?.m, n = from && matchNumbers(tour).get(from);
  return { kind: 'wait', index, round, after: from && n ? { n, index: tour.order.indexOf(from) } : null };
}

export interface CupRow { player: number; games: number; wins: number; points: number }
/** The table at the end: the podium first, then by wins and points. Only matches that were played count. */
export function cupTable(tour: Tournament, matches: readonly CupMatch[]): CupRow[] {
  const rows = tour.players.map((_, player) => ({ player, games: 0, wins: 0, points: 0 }));
  tour.order.forEach((m, i) => {
    const r = matches[i];
    if (r?.how !== 'played' || typeof m.a !== 'number' || typeof m.b !== 'number') return;
    [m.a, m.b].forEach((p, side) => { const row = rows[p]!; row.games++; row.points += r.score[side]!; if (m.winner === p) row.wins++; });
  });
  const { first, second, third } = podium(tour), place = (p: number): number => { const at = [first, second, third].indexOf(p); return at < 0 ? 3 : at; };
  return rows.sort((x, y) => place(x.player) - place(y.player) || y.wins - x.wins || y.points - x.points);
}
