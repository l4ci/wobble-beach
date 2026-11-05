import { W } from '../config/constants';
import type { SeasonId } from '../data/seasons';
import type { Rng } from '../sim/rng';
import type { Curve, Point } from './gimmick-geometry';
import type { FxFlags } from '../config/types';
import { sandSpray, spawnSplash, whaleBlowParticle } from './particles';
import { retain, rnd, type FxState } from './state';

interface GimmickBase {
  dir: number; t: number; x: number; y: number; done: boolean;
  /** Absent until the first interaction, as in legacy decor state. */
  scare?: number; wave?: number;
}
interface GimmickFields {
  gulls: { v: number; n: number };
  swallows: { v: number; n: number };
  heron: { v: number };
  plane: { v: number };
  ufo: { v: number };
  rocket: { v: number; vy: number; trail: { x: number; y: number; t: number }[] };
  satellite: { v: number };
  meteor: { v: number; vy: number; trail: { x: number; y: number; t: number }[] };
  sail: { v: number; sail: string; hull: string; size: number };
  row: { v: number; hull: string };
  cruise: { v: number; sinking?: { elapsed: number } };
  fish: Record<never, never>;
  worm: Record<never, never>;
  crab: { v: number };
  turtle: { v: number };
  bats: { v: number; n: number };
  hedgehog: { v: number };
  kite: { v: number; col: string[]; cut?: { elapsed: number; curve: Curve; u: number; point: Point; body: Point; angle: number; boat: Point; gap: number } };
  dolphin: { v: number; jumps: number };
  whale: Record<never, never>;
  castle: { fall: number };
  pumpkins: Record<never, never>;
  seal: { snort: number };
  fireworks: Record<never, never>;
  heartBirds: { v: number };
  rainbow: Record<never, never>;
  fireflies: Record<never, never>;
  santa: { v: number };
  partyCrab: { v: number };
  bunny: { v: number };
  snowman: Record<never, never>;
}
export type GimmickType = keyof GimmickFields;
export type Gimmick = { [K in GimmickType]: GimmickBase & { type: K } & GimmickFields[K] }[GimmickType];
type MovingGimmick = Extract<Gimmick, { v: number }>;

export interface GimmickEnv {
  fx: Pick<FxFlags, 'gimmicks' | 'sea' | 'particles'>;
  view: { x0: number; x1: number; y0: number };
  /** Nachts ersetzt die Zufallsauswahl Möwen/Schwalben/Reiher durch Fledermäuse und die Schildkröte durch einen Igel. */
  night?: boolean;
  seasons?: readonly SeasonId[];
  reducedMotion?: boolean;
}

export const SAIL_COLORS = ['#ffffff', '#ff5a5a', '#ffd21f', '#2f8cff', '#2ecc71', '#ff8c42'];
export const HULL_COLORS = ['#6b3e1e', '#2a2a2a', '#1d4e89', '#8b1e1e', '#f0f0f0'];
export type GimmickLayer = 'sky' | 'sea' | 'sand';
/**
 * One row per type: spawn weight (entries in the random draw), whether it travels along x (`v`) and the layer it is drawn in.
 * Sea gimmicks need the sea effect. Key order is the legacy spawn-list order: it fixes which type a given `rng.next()` picks, so keep it.
 */
const TRAITS = {
  gulls: { weight: 1, moving: true, layer: 'sky' },
  swallows: { weight: 1, moving: true, layer: 'sky' },
  heron: { weight: 1, moving: true, layer: 'sky' },
  plane: { weight: 1, moving: true, layer: 'sky' },
  ufo: { weight: 1, moving: true, layer: 'sky' },
  rocket: { weight: 1, moving: true, layer: 'sky' },
  satellite: { weight: 1, moving: true, layer: 'sky' },
  meteor: { weight: 1, moving: true, layer: 'sky' },
  sail: { weight: 2, moving: true, layer: 'sea' },
  row: { weight: 1, moving: true, layer: 'sea' },
  cruise: { weight: 1, moving: true, layer: 'sea' },
  fish: { weight: 1, moving: false, layer: 'sea' },
  worm: { weight: 1, moving: false, layer: 'sand' },
  crab: { weight: 1, moving: true, layer: 'sand' },
  turtle: { weight: 1, moving: true, layer: 'sand' },
  kite: { weight: 1, moving: true, layer: 'sky' },
  dolphin: { weight: 1, moving: true, layer: 'sea' },
  whale: { weight: 1, moving: false, layer: 'sea' },
  castle: { weight: 1, moving: false, layer: 'sand' },
  seal: { weight: 1, moving: false, layer: 'sand' },
  // Nur nachts (NIGHT_SWAP); nicht im Tag-Pool, sonst änderte sich die Legacy-Auswahl.
  bats: { weight: 0, moving: true, layer: 'sky' },
  hedgehog: { weight: 0, moving: true, layer: 'sand' },
  pumpkins: { weight: 0, moving: false, layer: 'sand' },
  fireworks: { weight: 0, moving: false, layer: 'sky' },
  heartBirds: { weight: 0, moving: true, layer: 'sky' },
  rainbow: { weight: 0, moving: false, layer: 'sky' },
  fireflies: { weight: 0, moving: false, layer: 'sky' },
  santa: { weight: 0, moving: true, layer: 'sky' },
  partyCrab: { weight: 0, moving: true, layer: 'sand' },
  bunny: { weight: 0, moving: true, layer: 'sand' },
  snowman: { weight: 0, moving: false, layer: 'sand' },
} as const satisfies Record<GimmickType, { weight: number; moving: boolean; layer: GimmickLayer }>;
/** Nacht-Ersatz, nach dem unveränderten Tag-Zug angewendet: der `rng.next()`-Verbrauch bleibt wie bei Tag. */
const NIGHT_SWAP: Partial<Record<GimmickType, GimmickType>> = { gulls: 'bats', swallows: 'bats', heron: 'bats', turtle: 'hedgehog' };
/** Applied after the night swap without drawing another random value. Forced spawns bypass both tables. */
export const SEASON_SWAP: Record<SeasonId, Partial<Record<GimmickType, GimmickType>>> = {
  newYear: { rocket: 'fireworks', crab: 'partyCrab' }, valentine: { gulls: 'heartBirds' },
  stPatrick: { kite: 'rainbow' }, easter: { turtle: 'bunny' }, midsummer: { bats: 'fireflies' },
  halloween: { castle: 'pumpkins', heron: 'bats' }, christmas: { plane: 'santa' }, winter: { seal: 'snowman' },
};
type LayerType<L extends GimmickLayer> = { [K in GimmickType]: (typeof TRAITS)[K]['layer'] extends L ? K : never }[GimmickType];
const SPAWN_POOL = (Object.keys(TRAITS) as GimmickType[]).flatMap(t => Array<GimmickType>(TRAITS[t].weight).fill(t));
function isMoving(g: Gimmick): g is MovingGimmick { return TRAITS[g.type].moving; }
const needsSea = (t: GimmickType): boolean => TRAITS[t].layer === 'sea';
/** Narrows to the gimmicks drawn in one layer, so each draw switch is exhaustive over just its own types. */
export function inLayer<L extends GimmickLayer>(g: Gimmick, layer: L): g is Extract<Gimmick, { type: LayerType<L> }> { return TRAITS[g.type].layer === layer; }
export const KITE_COLORS = [['#ff5a5a', '#ffd21f'], ['#2f8cff', '#ffffff'], ['#2ecc71', '#ffd21f'], ['#b36bff', '#ff8cc8']];

export function spawnGimmick(st: FxState, rng: Rng, env: GimmickEnv, force?: GimmickType): void {
  const drawn = force || SPAWN_POOL[Math.floor(rng.next() * SPAWN_POOL.length)];
  const nightType = !force && env.night ? NIGHT_SWAP[drawn] ?? drawn : drawn;
  let t = nightType;
  if (!force) {
    for (const season of env.seasons ?? []) {
      const swapped = SEASON_SWAP[season][nightType];
      if (swapped) { t = env.reducedMotion && (swapped === 'fireworks' || swapped === 'fireflies') ? nightType : swapped; break; }
    }
  }
  if (st.gimmicks.some(g => g.type === t)) return;    // nicht zweimal dasselbe
  if (!env.fx.sea && needsSea(t)) return;   // ohne Meer keine Wasser-Gimmicks
  const dir = rng.next() < 0.5 ? 1 : -1;
  const base = { type: t, dir, t: 0, x: dir > 0 ? env.view.x0 - 120 : env.view.x1 + 120, done: false };
  let g: Gimmick;
  switch (t) {
    case 'fireworks':
    case 'rainbow':
    case 'fireflies': {
      const margin = Math.min(60, (env.view.x1 - env.view.x0) / 2);
      g = { ...base, type: t, x: rnd(rng, env.view.x0 + margin, env.view.x1 - margin), y: rnd(rng, 175, 205) };
      break;
    }
    case 'heartBirds': g = { ...base, type: t, y: rnd(rng, 165, 215), v: rnd(rng, 1, 1.6) }; break;
    case 'santa': g = { ...base, type: t, y: rnd(rng, 195, 215), v: rnd(rng, 1.1, 1.6) }; break;
    case 'gulls': g = { ...base, type: t, y: rnd(rng, 60, 200), v: rnd(rng, 1.0, 1.6), n: 2 + Math.floor(rng.next() * 3) }; break;
    case 'swallows': g = { ...base, type: t, y: rnd(rng, 90, 260), v: rnd(rng, 2.6, 3.4), n: 4 + Math.floor(rng.next() * 4) }; break;
    case 'heron': g = { ...base, type: t, y: rnd(rng, 110, 230), v: rnd(rng, 0.8, 1.1) }; break;
    case 'plane': g = { ...base, type: t, y: rnd(rng, 50, 130), v: rnd(rng, 1.1, 1.6) }; break;
    case 'ufo': g = { ...base, type: t, y: rnd(rng, 60, 160), v: rnd(rng, 1.4, 2.2) }; break;
    case 'rocket': g = { ...base, type: t, y: 420, v: rnd(rng, 1.6, 2.2), vy: -rnd(rng, 1.0, 1.4), trail: [] }; break;
    case 'satellite': g = { ...base, type: t, y: rnd(rng, 30, 90) + Math.min(0, env.view.y0) * 0.8, v: rnd(rng, 0.35, 0.55) }; break;
    case 'meteor': g = { ...base, type: t, y: rnd(rng, -40, 60) + Math.min(0, env.view.y0), v: rnd(rng, 5, 7), vy: rnd(rng, 2.2, 3.2), trail: [] }; break;
    case 'sail': g = { ...base, type: t, y: 452, v: rnd(rng, 0.35, 0.6), sail: SAIL_COLORS[Math.floor(rng.next() * SAIL_COLORS.length)], hull: HULL_COLORS[Math.floor(rng.next() * HULL_COLORS.length)], size: rnd(rng, 0.8, 1.2) }; break;
    case 'row': g = { ...base, type: t, y: 456, v: rnd(rng, 0.25, 0.4), hull: HULL_COLORS[Math.floor(rng.next() * HULL_COLORS.length)] }; break;
    case 'cruise': g = { ...base, type: t, y: 446, v: rnd(rng, 0.18, 0.28), x: dir > 0 ? env.view.x0 - 200 : env.view.x1 + 200 }; break;
    case 'fish': g = { ...base, type: t, x: rnd(rng, 60, W - 60), y: 462 }; break;
    case 'partyCrab': g = { ...base, type: t, y: rnd(rng, 550, 580), v: rnd(rng, 1.2, 1.8) }; break;
    case 'bunny': g = { ...base, type: t, y: rnd(rng, 560, 585), v: rnd(rng, 0.7, 1) }; break;
    case 'crab': g = { ...base, type: t, y: rnd(rng, 535, 585), v: rnd(rng, 1.2, 1.8) }; break;
    case 'turtle': g = { ...base, type: t, y: rnd(rng, 530, 580), v: rnd(rng, 0.22, 0.32) }; break;
    case 'bats': g = { ...base, type: t, y: rnd(rng, 80, 230), v: rnd(rng, 1.5, 2.1), n: 3 + Math.floor(rng.next() * 3) }; break;
    case 'hedgehog': g = { ...base, type: t, y: rnd(rng, 530, 580), v: rnd(rng, 0.22, 0.32) }; break;
    case 'worm': g = { ...base, type: t, x: rng.next() < 0.5 ? rnd(rng, 60, 330) : rnd(rng, 470, 740), y: 548 }; break;
    case 'kite': g = { ...base, type: t, y: rnd(rng, 70, 170), v: rnd(rng, 0.5, 0.8), col: KITE_COLORS[Math.floor(rng.next() * KITE_COLORS.length)] }; break;
    case 'dolphin': g = { ...base, type: t, x: dir > 0 ? rnd(rng, 40, 200) : rnd(rng, W - 200, W - 40), y: 458, v: 1.6, jumps: 2 + Math.floor(rng.next() * 2) }; break;
    case 'whale': g = { ...base, type: t, x: rnd(rng, 120, W - 120), y: 444 }; break;
    case 'castle': g = { ...base, type: t, x: rng.next() < 0.5 ? rnd(rng, 70, 300) : rnd(rng, 500, 730), y: rnd(rng, 560, 590), fall: 0 }; break;
    case 'pumpkins': {
      // Keep castle's side/position draws and bands; clamp only seasonal decor to the visible sand.
      const x = rng.next() < 0.5 ? rnd(rng, 70, 300) : rnd(rng, 500, 730);
      const margin = Math.min(40, Math.max(0, (env.view.x1 - env.view.x0) / 2));
      g = { ...base, type: t, x: Math.max(env.view.x0 + margin, Math.min(env.view.x1 - margin, x)), y: rnd(rng, 560, 590) };
      break;
    }
    case 'snowman': {
      const x = rng.next() < 0.5 ? rnd(rng, 80, 300) : rnd(rng, 500, 720);
      const margin = Math.min(35, Math.max(0, (env.view.x1 - env.view.x0) / 2));
      g = { ...base, type: t, x: Math.max(env.view.x0 + margin, Math.min(env.view.x1 - margin, x)), y: rnd(rng, 580, 590) };
      break;
    }
    case 'seal': g = { ...base, type: t, x: rng.next() < 0.5 ? rnd(rng, 80, 300) : rnd(rng, 500, 720), y: rnd(rng, 565, 590), snort: 0 }; g.dir = g.x < W / 2 ? 1 : -1; break;
  }
  st.gimmicks.push(g);
}

/** Radius (px) in which a landing blob topples a sandcastle. */
const CASTLE_REACT_RADIUS = 90;

/** Shared one-shot transition for landing and direct pointer hits. */
export function collapseCastle(st: FxState, rng: Rng, particles: boolean, g: Extract<Gimmick, { type: 'castle' }>): void {
  if (g.done || g.fall !== 0) return;
  g.fall = 1;
  sandSpray(st, rng, particles, g.x, 14, false);
}

/**
 * A blob landed at x (sim `land` event, emitted by stepMatch after decor ran): a standing sandcastle
 * nearby collapses in the same tick. Legacy polled `landT === frame` before landT was written and never fired (D25).
 */
export function reactToLanding(st: FxState, rng: Rng, particles: boolean, x: number): void {
  for (const g of st.gimmicks) {
    if (g.type === 'castle' && g.fall === 0 && Math.abs(x - g.x) < CASTLE_REACT_RADIUS) { collapseCastle(st, rng, particles, g); }
  }
}

export function updateGimmicks(st: FxState, rng: Rng, env: GimmickEnv): void {
  const { fx, view } = env;
  if (!fx.gimmicks) { st.gimmicks.length = 0; return; }
  if (!fx.sea) retain(st.gimmicks, g => !needsSea(g.type));
  if (--st.nextGimmick <= 0) {
    // meist nur eins auf einmal; ein zweites nur selten, nie ein drittes
    if (st.gimmicks.length === 0 || (st.gimmicks.length === 1 && rng.next() < 0.2)) spawnGimmick(st, rng, env);
    st.nextGimmick = 60 * rnd(rng, 14, 28);
  }
  for (const g of st.gimmicks) {
    g.t++;
    if (g.scare! > 0) g.scare!--;
    if (g.wave! > 0) g.wave!--;
    if (g.type === 'cruise' && g.sinking) {
      if (++g.sinking.elapsed >= 150) g.done = true;
      continue;
    }
    if (g.type === 'kite' && g.cut) {
      g.x += g.v * g.dir;
      if (++g.cut.elapsed >= 120) g.done = true;
      continue;
    }
    if (isMoving(g)) {
      // Krabbe läuft in Schüben mit Pausen – erschreckt rennt sie durch
      const run = g.type === 'crab' ? (g.scare! > 0 ? 3 : (Math.sin(g.t * 0.05) > -0.2 ? 1 : 0)) : (g.scare! > 0 && ['gulls', 'swallows', 'heron'].includes(g.type)) ? 2 : 1;
      g.x += g.v * g.dir * run;
      if (g.scare! > 0 && ['gulls', 'swallows', 'heron'].includes(g.type)) g.y -= 1.2 * (g.scare! / 60);   // Vögel: aufgeschreckt nach oben weg
      if (g.type === 'dolphin') { if (g.t > 80 * g.jumps) g.done = true; const ph = g.t % 80; if (ph === 1 || ph === 70) spawnSplash(st, rng, fx.particles, g.x, 460); }
      if (g.type === 'rocket') { g.y += g.vy; g.vy -= 0.006; if (g.t % 2 === 0) g.trail.push({ x: g.x, y: g.y, t: 0 }); }
      if (g.type === 'meteor') { g.y += g.vy; if (g.t > 140 || g.y > 330) g.done = true; }
      if ('trail' in g) { for (const q of g.trail) q.t++; g.trail = g.trail.filter((q: { t: number }) => q.t < 50); }
      if (g.type === 'rocket' && g.y < view.y0 - 80) g.done = true;
      if (g.x < view.x0 - 220 || g.x > view.x1 + 220) g.done = true;
    }
    if ((g.type === 'fireworks' || g.type === 'rainbow' || g.type === 'fireflies') && g.t > 60 * 20) g.done = true;
    if (g.type === 'fish') { if (g.t > 70) g.done = true; if (g.t === 2 || g.t === 62) spawnSplash(st, rng, fx.particles, g.x, 462); }
    if (g.type === 'worm') { if (g.t > 240) g.done = true; }
    if (g.type === 'whale') { if (g.t > 60 && g.t < 110 && g.t % 2 === 0 && fx.particles) whaleBlowParticle(st, rng, g.x, g.y); if (g.t > 260) g.done = true; }
    if (g.type === 'castle') {
      if (g.fall > 0 && g.fall < 40) g.fall++;
      if (g.t > 60 * 50 || (g.fall >= 40 && g.t > 0)) { if (g.fall >= 40) g.done = true; else if (g.t > 60 * 50) g.done = true; }
    }
    if ((g.type === 'pumpkins' || g.type === 'snowman') && g.t > 60 * 50) g.done = true;
    if (g.type === 'seal') {
      if (g.snort > 0) g.snort--;
      // Schnauf-Partikel im Tick (60 Hz), nicht beim Zeichnen: unabhängig von der Bildrate.
      // Nach dem Dekrement wie im alten Zeichenpfad, der erst nach dem Tick lief: kein Puff mehr beim letzten Schnauf-Tick.
      if (g.snort > 0 && fx.particles && g.t % 3 === 0) st.particles.push({ x: g.x + g.dir * 32, y: g.y - 4, vx: g.dir * rnd(rng, 1, 2), vy: -rnd(rng, 0.5, 1.5), life: 14, color: 'rgba(200,210,220,.6)' });
      if (g.t > 60 * 40) { g.x += 0.6 * g.dir; if (g.x < view.x0 - 80 || g.x > view.x1 + 80) g.done = true; }
    }
  }
  retain(st.gimmicks, g => !g.done);
}
