import { COLORS } from '../../data/colors';
import { t } from '../../i18n';
import { filledBy, matchNumbers, roundName } from '../../tournament/bracket';
import type { Match, Tournament } from '../../tournament/model';
import { esc } from '../dom';

export interface BracketView {
  /** The match that stands out: the next one, or the player's own. */
  next: Match | null;
  /** What stands at the right of a match's last line. Default: its score. */
  foot?(m: Match): string;
  /** What stands beside both players of a match. Default: nothing. */
  side?(m: Match): string;
}

/** One place of a match: the player, the match that fills it, or a dash when nobody comes. */
function pTag(tour: Tournament, m: Match, slot: 'a' | 'b', numbers: ReadonlyMap<Match, number>): string {
  const pid = m[slot];
  if (pid === null || pid === undefined) {
    const from = pid === undefined ? filledBy(m, slot) : null;
    return `<span class="p tbd"><span>${from ? t(from.kind === 'W' ? 'menu.tour.winnerOf' : 'menu.tour.loserOf', { n: numbers.get(from.m)! }) : '–'}</span></span>`;
  }
  const p = tour.players[pid], cls = !m.done || m.winner === null ? '' : m.winner === pid ? 'win' : 'lose';
  return `<span class="p ${cls}"><span><i class="dot" style="background:${COLORS[p.color][0]}"></i>${esc(p.name)}</span></span>`;
}
/**
 * The bracket is one grid (#2816). Every match row is equally high and a match stands in the middle of its rows, so the height at
 * which a line starts and ends is a fixed share of the rows it spans: the lines need no measuring and scroll with their boxes.
 */
export function bracketHtml(tour: Tournament, { next: nm, foot = m => (m.score ? `<span class="match-score">${esc(m.score)}</span>` : ''), side = () => '' }: BracketView): string {
  const W = tour.rounds.length, L = tour.lb.length, numbers = matchNumbers(tour);
  const rows = tour.rounds[0].length, lbRow = 3 + rows;   // row 1: titles; the row before the losers bracket holds its label and titles
  const at = new Map<Match, { col: number; row: number; span: number }>();
  const round = (title: string, matches: readonly Match[], col: number, row: number, span: number): string => {
    const boxes = matches.map((m, i) => {
      const place = { col, row: row + i * span, span }, n = numbers.get(m), beside = side(m);
      at.set(m, place);
      return `<div class="match ${m === nm ? 'next' : ''} ${m.done ? 'done' : ''}${beside && ' beside'}" style="grid-column:${2 * col - 1};grid-row:${place.row}/span ${span}">${pTag(tour, m, 'a', numbers)}${pTag(tour, m, 'b', numbers)}${beside}` +
        `<div class="match-foot">${n ? `<span>${t('menu.tour.matchNo', { n })}</span>` : ''}${foot(m)}</div></div>`;
    });
    return `<div class="round"><h4 style="grid-column:${2 * col - 1};grid-row:${row - 1}">${title}</h4>${boxes.join('')}</div>`;
  };
  // Double elimination: a winners' round stands over the losers' round its losers drop into.
  let html = tour.rounds.map((rd, r) => round(roundName(r, W), rd, L && r ? 2 * r : r + 1, 2, 2 ** r)).join('');
  if (tour.third) html += round(t('menu.tour.thirdHead'), [tour.third], W + 1, 2, rows);
  html += tour.gf.map((g, i) => round(t(i === 0 ? 'menu.tour.grandFinal' : 'menu.tour.deciderHead'), [g], (L || W) + 1 + i, 2, rows)).join('');
  if (L) html += `<h2 class="section-head" style="--own:${2 * L};--all:${2 * (L + tour.gf.length)};grid-row:${lbRow - 1}">${t('menu.tour.losersBracket')}</h2>` +
    tour.lb.map((rd, r) => round(t('tour.round.n', { n: r + 1 }), rd, r + 1, lbRow, 2 ** (r >> 1))).join('');
  const link = (from: Match, to: Match): string => {
    const s = at.get(from)!, e = at.get(to)!, top = Math.min(s.row, e.row), size = Math.max(s.row + s.span, e.row + e.span) - top;
    const middle = (p: typeof s) => (p.row + p.span / 2 - top) / size * 100, y0 = middle(s), y1 = middle(e);
    const way = y0 === y1 ? '' : y0 < y1 ? ' down' : ' up', path = { '': 'M0 0H1', ' down': 'M0 0H.5V1H1', ' up': 'M0 1H.5V0H1' }[way];
    const color = from.done && from.winner !== null ? `;--line:${COLORS[tour.players[from.winner].color][0]}` : '';
    return `<i class="link${way}${color && ' done'}" style="grid-column:${2 * s.col}/${2 * e.col - 1};grid-row:${top}/span ${size};--y:${Math.min(y0, y1)}%;--h:${Math.abs(y0 - y1)}%${color}">` +
      `<svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true"><path d="${path}"/><path d="${path}"/></svg></i>`;
  };
  for (const to of at.keys()) for (const from of [to.srcA, to.srcB]) if (from?.kind === 'W') html += link(from.m, to);
  if (tour.gf[1]) html += link(tour.gf[0], tour.gf[1]);
  const label = t(tour.format === 'double' ? 'menu.tour.winnersBracket' : 'menu.tour.bracket');
  return `<h2 class="section-head">${label}</h2><div class="bracket" style="--rows:${L ? rows + 1 + tour.lb[0].length : rows}">${html}</div>`;
}
