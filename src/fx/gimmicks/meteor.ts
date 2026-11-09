import { rnd } from '../state';
import type { GimmickDef } from './types';

export type MeteorFields = { v: number; vy: number; trail: { x: number; y: number; t: number }[] };

export const meteor = {
  weight: 1, moving: true, layer: 'sky',
  spawn: (base, rng, env) => ({ ...base, y: rnd(rng, -40, 60) + Math.min(0, env.view.y0), v: rnd(rng, 5, 7), vy: rnd(rng, 2.2, 3.2), trail: [] }),
  advance: g => { g.y += g.vy; if (g.t > 140 || g.y > 330) g.done = true; },
} satisfies GimmickDef<'meteor'>;
