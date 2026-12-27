import { t } from '../i18n';
import { fallbackColor, type ColorName } from '../data/colors';
import { shuffle } from '../sim/rng';
import type { Rng } from '../sim/rng';
import { buildTree, resolveTree } from './tree';
import type { TourPlayer, Tournament } from './model';

export { filledBy, isEliminated, matchNumbers, nextMatch, podium } from './tree';

export function roundName(r: number, R: number): string {
  const left = R - 1 - r;
  return left === 0 ? t('tour.round.final') : left === 1 ? t('tour.round.semi') : left === 2 ? t('tour.round.quarter') : t('tour.round.n', { n: r + 1 });
}

/** Rebuilds game names and bye text from the tree (active language; idempotent, can be called again on a language change). */
export function relabel(tour: Tournament): void {
  const R = tour.rounds.length;
  tour.rounds.forEach((rd, r) => rd.forEach(m => m.label = roundName(r, R)));
  if (tour.third) tour.third.label = t('tour.round.third');
  tour.lb.forEach((rd, r) => rd.forEach(m => m.label = t('tour.round.losers', { n: r + 1 })));
  tour.gf.forEach((g, i) => g.label = t(i === 0 ? 'tour.round.grandFinal' : 'tour.round.decider'));
  for (const m of [...tour.order, ...tour.gf]) if (m.done && m.winner !== null && (m.a === null || m.b === null)) m.score = t('tour.bye');
}

/** The colours an entrant may hold: its attached profile's owned colours, else the host's. */
export type ColorPoolOf = (player: TourPlayer) => readonly ColorName[];

/** Some entrant has no unique colour inside its own pool: every game then draws random colours. */
export function tourRandomColors(players: readonly TourPlayer[], poolOf: ColorPoolOf): boolean {
  const seen = new Set<ColorName>();
  return players.some(p => { const dup = seen.has(p.color); seen.add(p.color); return dup || !poolOf(p).includes(p.color); });
}

/** Make colors unique within each entrant's pool; players with a profile keep theirs first. An entrant whose pool is used up keeps its colour and falls back to per-match draws. */
export function dedupeTourColors(players: TourPlayer[], poolOf: ColorPoolOf): void {
  const used = new Set<ColorName>();
  const ordered = [...players].sort((a, b) => (b.profileId ? 1 : 0) - (a.profileId ? 1 : 0));
  for (const p of ordered) {
    if (!poolOf(p).includes(p.color) || used.has(p.color)) {
      const free = fallbackColor([...used], poolOf(p));
      if (!free) continue;
      p.color = free;
    }
    used.add(p.color);
  }
}

/** Seeds randomly, then builds the rounds and names them. Resets all stats. */
export function buildBracket(tour: Tournament, rng: Rng): void {
  buildTree(tour, shuffle(tour.players.map((_p, i) => i), rng));
  relabel(tour);
}

/** Propagates finished matches into dependent slots, auto-finishes byes and names what is new. */
export function resolveBracket(tour: Tournament): void {
  resolveTree(tour);
  for (const m of tour.order) if (m.done && !m.score && m.winner !== null && (m.a === null || m.b === null)) m.score = t('tour.bye');
  const decider = tour.gf[1];
  if (decider && !decider.label) decider.label = t('tour.round.decider');
}
