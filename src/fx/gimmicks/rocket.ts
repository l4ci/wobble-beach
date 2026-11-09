import { rnd } from '../state';
import type { GimmickDef } from './types';

export type RocketFields = { v: number; vy: number; trail: { x: number; y: number; t: number }[] };

export const rocket = {
  weight: 1, moving: true, layer: 'sky',
  spawn: (base, rng) => ({ ...base, y: 420, v: rnd(rng, 1.6, 2.2), vy: -rnd(rng, 1.0, 1.4), trail: [] }),
  advance: (g, { view }) => { g.y += g.vy; g.vy -= 0.006; if (g.t % 2 === 0) g.trail.push({ x: g.x, y: g.y, t: 0 }); if (g.y < view.y0 - 80) g.done = true; },
} satisfies GimmickDef<'rocket'>;
