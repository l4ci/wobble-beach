import { t } from '../i18n';
import { fallbackColor, type ColorName } from '../data/colors';
import { shuffle } from '../sim/rng';
import type { Rng } from '../sim/rng';
import { newPlayerStats } from './model';
import type { Match, Podium, TourPlayer, Tournament } from './model';

function mk(a: Match['a'], b: Match['b'], label: string): Match {
  return { a, b, srcA: null, srcB: null, winner: null, done: false, score: '', label };
}
function src(m: Match, kind: 'W' | 'L') { return { m, kind }; }
function loserOf(m: Match): number | null { return m.winner === null ? null : (m.winner === m.a ? m.b as number | null : m.a as number | null); }

export function roundName(r: number, R: number): string {
  const left = R - 1 - r;
  return left === 0 ? t('tour.round.final') : left === 1 ? t('tour.round.semi') : left === 2 ? t('tour.round.quarter') : t('tour.round.n', { n: r + 1 });
}

/** Setzt Spielnamen und Freilos-Text aus der Baumstruktur neu (aktive Sprache; idempotent, beim Sprachwechsel erneut aufrufbar). */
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

/** Seeds randomly, then builds single or double elimination rounds. Resets all stats. */
export function buildBracket(tour: Tournament, rng: Rng): void {
  const n = tour.players.length; let size = 1, k = 0; while (size < n) { size *= 2; k++; }
  const seeds = shuffle(tour.players.map((_p, i) => i), rng);
  tour.rounds = []; tour.lb = []; tour.gf = []; tour.third = null; tour.order = [];
  tour.stage = 'running'; tour.cur = null; tour.lastResult = null; tour.bracketId = undefined;   // the server bracket belongs to one run (#1497)
  for (const p of tour.players) p.stats = newPlayerStats();
  // Hauptrunde (Winners Bracket)
  const r1: Match[] = [];
  for (let i = 0; i < size / 2; i++) r1.push(mk(seeds[i] ?? null, seeds[size - 1 - i] ?? null, ''));
  tour.rounds.push(r1);
  for (let r = 1; r < k; r++) {
    const prev = tour.rounds[r - 1], rd: Match[] = [];
    for (let i = 0; i < prev.length / 2; i++) { const m = mk(undefined, undefined, ''); m.srcA = src(prev[2 * i], 'W'); m.srcB = src(prev[2 * i + 1], 'W'); rd.push(m); }
    tour.rounds.push(rd);
  }
  tour.rounds.forEach((rd, r) => rd.forEach(m => m.label = roundName(r, k)));
  if (tour.format === 'single') {
    if (k >= 2) { const semis = tour.rounds[k - 2]; tour.third = mk(undefined, undefined, t('tour.round.third')); tour.third.srcA = src(semis[0], 'L'); tour.third.srcB = src(semis[1], 'L'); }
    tour.rounds.forEach((rd, r) => { if (r === k - 1 && tour.third) tour.order.push(tour.third); tour.order.push(...rd); });
  } else {
    // Verlierer-Bracket: abwechselnd "Minor" (LB-Sieger gegen neue WB-Verlierer) und "Major" (LB-Sieger untereinander)
    let prevLb: Match[] | null = null;
    for (let j = 1; j <= k - 1; j++) {
      // Runde 2j-1
      const rdA: Match[] = [];
      if (j === 1) { const wb1 = tour.rounds[0]; for (let i = 0; i < wb1.length / 2; i++) { const m = mk(undefined, undefined, ''); m.srcA = src(wb1[2 * i], 'L'); m.srcB = src(wb1[2 * i + 1], 'L'); rdA.push(m); } }
      else { for (let i = 0; i < prevLb!.length / 2; i++) { const m = mk(undefined, undefined, ''); m.srcA = src(prevLb![2 * i], 'W'); m.srcB = src(prevLb![2 * i + 1], 'W'); rdA.push(m); } }
      tour.lb.push(rdA);
      // Runde 2j: gegen die Verlierer der WB-Runde j+1 (umgekehrte Reihenfolge, damit sich Gegner nicht sofort wieder treffen)
      const wbNext = tour.rounds[j], rdB: Match[] = [];
      for (let i = 0; i < rdA.length; i++) { const m = mk(undefined, undefined, ''); m.srcA = src(rdA[i], 'W'); m.srcB = src(wbNext[wbNext.length - 1 - i], 'L'); rdB.push(m); }
      tour.lb.push(rdB); prevLb = rdB;
    }
    tour.lb.forEach((rd, r) => rd.forEach(m => m.label = t('tour.round.losers', { n: r + 1 })));
    const wbFinal = tour.rounds[k - 1][0];
    const gf = mk(undefined, undefined, t('tour.round.grandFinal')); gf.srcA = src(wbFinal, 'W');
    gf.srcB = prevLb ? src(prevLb[0], 'W') : src(wbFinal, 'L');
    tour.gf = [gf];
    // Reihenfolge: WB1, LB1, WB2, LB2, LB3, WB3, LB4, LB5, ..., Grand Final
    tour.order.push(...tour.rounds[0]);
    if (tour.lb[0]) tour.order.push(...tour.lb[0]);
    for (let r = 1; r < k; r++) {
      tour.order.push(...tour.rounds[r]);
      const li = 2 * r - 1; if (tour.lb[li]) tour.order.push(...tour.lb[li]);
      if (tour.lb[li + 1]) tour.order.push(...tour.lb[li + 1]);
    }
    tour.order.push(gf);
  }
  resolveBracket(tour);
}

/** Propagates finished matches into dependent slots and auto-finishes byes. */
export function resolveBracket(tour: Tournament): void {
  let changed = true;
  const all = [...tour.order, ...tour.gf];
  while (changed) {
    changed = false;
    for (const m of all) {
      for (const [slot, sr] of [['a', m.srcA], ['b', m.srcB]] as const) {
        if (m[slot] === undefined && sr && sr.m.done) { m[slot] = sr.kind === 'W' ? sr.m.winner : loserOf(sr.m); changed = true; }
      }
      if (!m.done && m.a !== undefined && m.b !== undefined && (m.a === null || m.b === null)) {
        m.winner = m.a !== null ? m.a : (m.b !== null ? m.b : null); m.done = true; m.score = m.winner === null ? '' : t('tour.bye'); changed = true;
      }
    }
  }
  // Double Elimination: gewinnt die Verlierer-Seite das Grand Final, gibt es ein Entscheidungsspiel
  if (tour.format === 'double' && tour.gf.length === 1 && tour.gf[0].done && tour.gf[0].winner === tour.gf[0].b && tour.gf[0].a !== tour.gf[0].b) {
    const rs = mk(tour.gf[0].a, tour.gf[0].b, t('tour.round.decider')); tour.gf.push(rs); tour.order.push(rs);
  }
}

export function nextMatch(tour: Tournament): Match | null {
  for (const m of tour.order) if (!m.done && m.a !== undefined && m.b !== undefined && m.a !== null && m.b !== null) return m;
  return null;
}

export function podium(tour: Tournament): Podium {
  const k = tour.rounds.length;
  if (tour.format === 'double') {
    const last = tour.gf[tour.gf.length - 1];
    const first = last.winner, second = loserOf(last);
    const lbLast = tour.lb.length ? tour.lb[tour.lb.length - 1][0] : null;
    const third = lbLast ? loserOf(lbLast) : null;
    return { first, second, third };
  }
  const fin = tour.rounds[k - 1][0];
  const first = fin.winner, second = loserOf(fin);
  let third: number | null = null;
  if (tour.third) third = tour.third.winner;
  else if (k >= 2) { const l = tour.rounds[k - 2].filter(m => m.a !== null && m.b !== null).map(loserOf); if (l.length === 1) third = l[0]; }
  return { first, second, third };
}

/** Single: one lost game · Double: two lost games. `order` already holds the grand final and decider. */
export function isEliminated(tour: Tournament, pid: number): boolean {
  let losses = 0;
  for (const m of tour.order) if (m.done && m.a !== null && m.b !== null && (m.a === pid || m.b === pid) && m.winner !== pid) losses++;
  return losses >= (tour.format === 'double' ? 2 : 1);
}
