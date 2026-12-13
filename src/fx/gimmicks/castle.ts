import { rnd } from '../state';
import type { Rng } from '../../sim/rng';
import { sandSpray } from '../particles';
import type { FxState } from '../state';
import type { GimmickDef, GimmickOf } from './types';

export type { CastleFields } from '../../config/gimmick-state';

export const castle = {
  weight: 1, moving: false, layer: 'sand',
  spawn: (base, rng) => ({ ...base, x: rng.next() < 0.5 ? rnd(rng, 70, 300) : rnd(rng, 500, 730), y: rnd(rng, 560, 590), fall: 0 }),
  advance: g => {
    if (g.fall > 0 && g.fall < 40) g.fall++;
    if (g.t > 60 * 50 || (g.fall >= 40 && g.t > 0)) { if (g.fall >= 40) g.done = true; else if (g.t > 60 * 50) g.done = true; }
  },
  onClick: (g, c) => {
    if (!(Math.abs(c.x - g.x) < 34 + c.pad && c.y >= g.y - 40 - c.pad && c.y <= g.y + c.pad)) return false;
    collapseCastle(c.st, c.rng, c.fx.particles, g);
    return true;
  },
} satisfies GimmickDef<'castle'>;

/** Radius (px) in which a landing blob topples a sandcastle. */
const CASTLE_REACT_RADIUS = 90;

/** Shared one-shot transition for landing and direct pointer hits. */
export function collapseCastle(st: FxState, rng: Rng, particles: boolean, g: GimmickOf<'castle'>): void {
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
