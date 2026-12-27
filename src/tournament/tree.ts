import { newPlayerStats } from './model';
import type { Match, MatchSrc, Podium, Tournament } from './model';

/** The bracket without its texts: the server builds the same tree for an online tournament (#2892). `bracket.ts` adds the names of the rounds. */

function mk(a: Match['a'], b: Match['b'], label: string): Match {
  return { a, b, srcA: null, srcB: null, winner: null, done: false, score: '', label };
}
function src(m: Match, kind: 'W' | 'L') { return { m, kind }; }
function loserOf(m: Match): number | null { return m.winner === null ? null : (m.winner === m.a ? m.b as number | null : m.a as number | null); }

/** Builds single or double elimination rounds; `seeds` are the player indices in drawing order. Resets all stats. */
export function buildTree(tour: Tournament, seeds: readonly number[]): void {
  const n = tour.players.length; let size = 1, k = 0; while (size < n) { size *= 2; k++; }
  tour.rounds = []; tour.lb = []; tour.gf = []; tour.third = null; tour.order = [];
  tour.stage = 'running'; tour.cur = null; tour.lastResult = null; tour.bracketId = undefined;   // the server bracket belongs to one run (#1497)
  for (const p of tour.players) p.stats = newPlayerStats();
  // main round (winners bracket)
  const r1: Match[] = [];
  for (let i = 0; i < size / 2; i++) r1.push(mk(seeds[i] ?? null, seeds[size - 1 - i] ?? null, ''));
  tour.rounds.push(r1);
  for (let r = 1; r < k; r++) {
    const prev = tour.rounds[r - 1]!, rd: Match[] = [];
    for (let i = 0; i < prev.length / 2; i++) { const m = mk(undefined, undefined, ''); m.srcA = src(prev[2 * i]!, 'W'); m.srcB = src(prev[2 * i + 1]!, 'W'); rd.push(m); }
    tour.rounds.push(rd);
  }
  if (tour.format === 'single') {
    if (k >= 2) { const semis = tour.rounds[k - 2]!; tour.third = mk(undefined, undefined, ''); tour.third.srcA = src(semis[0]!, 'L'); tour.third.srcB = src(semis[1]!, 'L'); }
    tour.rounds.forEach((rd, r) => { if (r === k - 1 && tour.third) tour.order.push(tour.third); tour.order.push(...rd); });
  } else {
    // losers bracket: alternating "Minor" (LB winners against new WB losers) and "Major" (LB winners against each other)
    let prevLb: Match[] | null = null;
    for (let j = 1; j <= k - 1; j++) {
      // round 2j-1
      const rdA: Match[] = [];
      if (j === 1) { const wb1 = tour.rounds[0]!; for (let i = 0; i < wb1.length / 2; i++) { const m = mk(undefined, undefined, ''); m.srcA = src(wb1[2 * i]!, 'L'); m.srcB = src(wb1[2 * i + 1]!, 'L'); rdA.push(m); } }
      else { for (let i = 0; i < prevLb!.length / 2; i++) { const m = mk(undefined, undefined, ''); m.srcA = src(prevLb![2 * i]!, 'W'); m.srcB = src(prevLb![2 * i + 1]!, 'W'); rdA.push(m); } }
      tour.lb.push(rdA);
      // round 2j: against the losers of WB round j+1 (reverse order so opponents do not meet again at once)
      const wbNext = tour.rounds[j]!, rdB: Match[] = [];
      for (let i = 0; i < rdA.length; i++) { const m = mk(undefined, undefined, ''); m.srcA = src(rdA[i]!, 'W'); m.srcB = src(wbNext[wbNext.length - 1 - i]!, 'L'); rdB.push(m); }
      tour.lb.push(rdB); prevLb = rdB;
    }
    const wbFinal = tour.rounds[k - 1]![0]!;
    const gf = mk(undefined, undefined, ''); gf.srcA = src(wbFinal, 'W');
    gf.srcB = prevLb ? src(prevLb[0]!, 'W') : src(wbFinal, 'L');
    tour.gf = [gf];
    // order: WB1, LB1, WB2, LB2, LB3, WB3, LB4, LB5, ..., Grand Final
    tour.order.push(...tour.rounds[0]!);
    if (tour.lb[0]) tour.order.push(...tour.lb[0]!);
    for (let r = 1; r < k; r++) {
      tour.order.push(...tour.rounds[r]!);
      const li = 2 * r - 1; if (tour.lb[li]) tour.order.push(...tour.lb[li]!);
      if (tour.lb[li + 1]) tour.order.push(...tour.lb[li + 1]!);
    }
    tour.order.push(gf);
  }
  resolveTree(tour);
}

/** Propagates finished matches into dependent slots and auto-finishes byes. */
export function resolveTree(tour: Tournament): void {
  let changed = true;
  const all = [...tour.order, ...tour.gf];
  while (changed) {
    changed = false;
    for (const m of all) {
      for (const [slot, sr] of [['a', m.srcA], ['b', m.srcB]] as const) {
        if (m[slot] === undefined && sr && sr.m.done) { m[slot] = sr.kind === 'W' ? sr.m.winner : loserOf(sr.m); changed = true; }
      }
      if (!m.done && m.a !== undefined && m.b !== undefined && (m.a === null || m.b === null)) {
        m.winner = m.a !== null ? m.a : (m.b !== null ? m.b : null); m.done = true; changed = true;
      }
    }
  }
  // double elimination: if the losers side wins the Grand Final, a decider follows
  if (tour.format === 'double' && tour.gf.length === 1 && tour.gf[0]!.done && tour.gf[0]!.winner === tour.gf[0]!.b && tour.gf[0]!.a !== tour.gf[0]!.b) {
    const rs = mk(tour.gf[0]!.a, tour.gf[0]!.b, ''); tour.gf.push(rs); tour.order.push(rs);
  }
}

export function nextMatch(tour: Tournament): Match | null {
  for (const m of tour.order) if (!m.done && m.a !== undefined && m.b !== undefined && m.a !== null && m.b !== null) return m;
  return null;
}

type Slot = 'a' | 'b';
const sourceOf = (m: Match, slot: Slot): MatchSrc | null => slot === 'a' ? m.srcA : m.srcB;

/** Nobody will ever stand here: a bye, or a place that only a bye would fill. */
function staysEmpty(m: Match, slot: Slot): boolean {
  if (m[slot] !== undefined) return m[slot] === null;
  const from = sourceOf(m, slot);
  if (!from) return false;
  const a = staysEmpty(from.m, 'a'), b = staysEmpty(from.m, 'b');
  return from.kind === 'W' ? a && b : a || b;
}

/** The number of each match in the order of play, as the overlay's subtitle counts them; a match with a bye is never played and has none. */
export function matchNumbers(tour: Tournament): Map<Match, number> {
  const played = tour.order.filter(m => !staysEmpty(m, 'a') && !staysEmpty(m, 'b'));
  return new Map(played.map((m, i) => [m, i + 1]));
}

/** The match whose winner or loser fills an open place, looking through byes; null when nobody will come. */
export function filledBy(m: Match, slot: Slot): MatchSrc | null {
  const from = sourceOf(m, slot);
  if (!from || staysEmpty(m, slot)) return null;
  if (staysEmpty(from.m, 'a')) return filledBy(from.m, 'b');
  if (staysEmpty(from.m, 'b')) return filledBy(from.m, 'a');
  return from;
}

export function podium(tour: Tournament): Podium {
  const k = tour.rounds.length;
  if (tour.format === 'double') {
    const last = tour.gf[tour.gf.length - 1]!;
    const first = last.winner, second = loserOf(last);
    const lbLast = tour.lb.length ? tour.lb[tour.lb.length - 1]![0]! : null;
    const third = lbLast ? loserOf(lbLast) : null;
    return { first, second, third };
  }
  const fin = tour.rounds[k - 1]![0]!;
  const first = fin.winner, second = loserOf(fin);
  let third: number | null = null;
  if (tour.third) third = tour.third.winner;
  else if (k >= 2) { const l = tour.rounds[k - 2]!.filter(m => m.a !== null && m.b !== null).map(loserOf); if (l.length === 1) third = l[0]!; }
  return { first, second, third };
}

/** Single: one lost game · Double: two lost games. `order` already holds the grand final and decider. */
export function isEliminated(tour: Tournament, pid: number): boolean {
  let losses = 0;
  for (const m of tour.order) if (m.done && m.a !== null && m.b !== null && (m.a === pid || m.b === pid) && m.winner !== pid) losses++;
  return losses >= (tour.format === 'double' ? 2 : 1);
}
