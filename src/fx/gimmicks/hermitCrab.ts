import { sandPoint } from '../shells';
import { rnd } from '../state';
import type { GimmickDef } from './types';

export const HERMIT_HIDE_TICKS = 180;
export const hermitCrab = {
  weight: 1, moving: true, layer: 'sand',
  spawn: (base, rng, env) => ({ ...base, ...sandPoint(rng, env.view), v: rnd(rng, .18, .28), hiding: 0 }),
  speed: g => g.hiding ? 0 : 1,
  advance: (g, { view }) => {
    if (g.hiding && ++g.hiding >= HERMIT_HIDE_TICKS) g.hiding = 0;
    const left = Math.max(30, view.x0 + 24), right = Math.max(left, Math.min(770, view.x1 - 24));
    if (g.x <= left) { g.x = left; g.dir = 1; }
    if (g.x >= right) { g.x = right; g.dir = -1; }
    if (g.t > 60 * 50) g.done = true;
  },
  onClick: (g, c) => {
    if (!c.near(g.x, g.y - 4, 22 + c.pad)) return false;
    if (!g.hiding) g.hiding = 1;
    return true;
  },
} satisfies GimmickDef<'hermitCrab'>;
