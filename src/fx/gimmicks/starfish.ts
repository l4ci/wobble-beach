import { sandPoint } from '../shells';
import { rnd } from '../state';
import type { GimmickDef } from './types';

export const STARFISH_TURN_TICKS = 120;
export const starfish = {
  weight: 1, moving: false, layer: 'sand',
  spawn: (base, rng, env) => ({ ...base, ...sandPoint(rng, env.view), angle: rnd(rng, 0, Math.PI * 2), turn: 0 }),
  advance: g => {
    if (g.turn > 0 && ++g.turn >= STARFISH_TURN_TICKS) { g.angle = (g.angle + Math.PI / 2) % (Math.PI * 2); g.turn = 0; }
    if (g.t > 60 * 50) g.done = true;
  },
  onClick: (g, c) => {
    if (!c.near(g.x, g.y, 25 + c.pad)) return false;
    if (!g.turn) g.turn = 1;
    return true;
  },
} satisfies GimmickDef<'starfish'>;
