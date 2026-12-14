import { crabClack } from '../../audio/sfx';
import { sandPoint } from '../shells';
import type { GimmickDef } from './types';

/** 18 ticks to open, a short hold, 18 ticks to close; zero is resting. */
export const CLAM_REACTION_TICKS = 150;
export const clam = {
  weight: 1, moving: false, layer: 'sand',
  spawn: (base, rng, env) => ({ ...base, ...sandPoint(rng, env.view), opening: 0, pearl: false }),
  advance: g => {
    if (g.opening > 0 && ++g.opening >= CLAM_REACTION_TICKS) g.opening = 0;
    if (g.t > 60 * 50) g.done = true;
  },
  onClick: (g, c) => {
    if (!c.near(g.x, g.y - 6, 24 + c.pad)) return false;
    if (!g.opening) { g.opening = 1; g.pearl = c.rng.next() < .25; crabClack(); }
    return true;
  },
} satisfies GimmickDef<'clam'>;
