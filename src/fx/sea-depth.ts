import type { Arena } from '../config/arenas';
import { SAND_TOP, SEA_TOP } from '../config/constants';
import type { Gimmick, GimmickType } from '../config/gimmick-state';
import type { Rng } from '../sim/rng';

/**
 * How far out a sea gimmick is: 0 at the horizon, 1 close to the beach. Drawn once per visit from the seeded spawn stream.
 * Size, waterline, speed, splash and tap area all follow from this one number and the water on screen.
 */
const DEPTHS = [0, 0.5, 1] as const;

interface Reach {
  /** Painted size far out and close in; 1 is the size the artwork is drawn at. */
  far: number; near: number;
  /** What the artwork paints in the water above and below the waterline, at size 1: it stays between the horizon and the shore. */
  above: number; below: number;
}
const REACH: Partial<Record<GimmickType, Reach>> = {
  cruise: { far: 0.55, near: 2, above: 5, below: 15 },
  sail: { far: 0.6, near: 2, above: 5, below: 15 },
  row: { far: 0.6, near: 1.8, above: 6, below: 16 },
  whale: { far: 0.65, near: 2.2, above: 4, below: 9 },
  dolphin: { far: 0.6, near: 1.6, above: 4, below: 1 },
  fish: { far: 0.65, near: 1.5, above: 4, below: 1 },
  jellyfish: { far: 0.65, near: 1.8, above: 15, below: 13 },
  octopus: { far: 0.6, near: 1.7, above: 4, below: 5 },
};

interface Water { horizon: number; shore: number }
/** The plain backdrop, shown until the arena artwork is loaded and behind the menus. */
const PLAIN: Water = { horizon: SEA_TOP + 1, shore: SAND_TOP };
/** World heights of the painted water (`render/arenas/illustration.ts`): below the horizon line, above the sand or the rail. */
const WATER: Partial<Record<Arena, Water>> = {
  beach: { horizon: 400, shore: 463 },
  jungle: { horizon: 426, shore: 465 },
  lake: { horizon: 383, shore: 449 },
  cove: { horizon: 395, shore: 465 },
};

/** Foot of the rocks on both sides of the cove: what floats above this line is behind them. */
export const HEADLAND_FOOT = 424;
/** Share of the cove's width between the rocks. */
const OPEN_WATER = [0.32, 0.68] as const;

const mix = (a: number, b: number, u: number): number => a + (b - a) * u;

export const drawDepth = (rng: Rng): number => DEPTHS[Math.floor(rng.next() * DEPTHS.length)]!;

/** Painted size of a gimmick; 1 without a distance (sky, sand, debug fixtures). */
export function seaSize(g: { type: GimmickType; depth?: number }): number {
  const reach = REACH[g.type];
  return reach && g.depth !== undefined ? mix(reach.far, reach.near, g.depth) : 1;
}

/** Waterline of a gimmick at its distance in the water on screen. */
function waterline(type: GimmickType, depth: number, shown: Arena | undefined): number | undefined {
  const reach = REACH[type];
  if (!reach) return undefined;
  const { horizon, shore } = (shown && WATER[shown]) ?? PLAIN;
  const far = horizon + reach.above * reach.far, near = shore - reach.below * reach.near;
  return mix(far, Math.max(far, near), depth);   // the plain strip is too shallow for a near ship: it stays at the far line
}

/** Keeps a gimmick on its waterline, also when another arena comes on screen (home screen to match). */
export function floatAt(g: Gimmick, shown: Arena | undefined): void {
  if (g.depth !== undefined) g.y = waterline(g.type, g.depth, shown) ?? g.y;
}

/** Gives a fresh sea gimmick its distance and what follows from it. */
export function setDepth(g: Gimmick, depth: number, arena: Arena | undefined, view: { x0: number; x1: number }): void {
  g.depth = depth;
  floatAt(g, arena);
  // Nearer moves faster on screen, by less than it grows: a far ship must still cross in a useful time.
  if ('v' in g) g.v *= Math.sqrt(seaSize(g));
  // A visitor that enters inside the view must not come up behind the rocks of the cove.
  if (arena === 'cove' && g.y < HEADLAND_FOOT && g.x >= view.x0 && g.x <= view.x1) {
    const width = view.x1 - view.x0;
    g.x = view.x0 + width * mix(...OPEN_WATER, (g.x - view.x0) / width);
  }
}
