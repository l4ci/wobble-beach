import { rnd } from '../state';
import type { GimmickDef } from './types';

export const octopus = {
  weight: 1, moving: false, layer: 'sea',
  spawn: (base, rng, env) => ({ ...base, x: rnd(rng, env.view.x0 + 45, env.view.x1 - 45), y: 460 }),
  advance: g => {
    if (g.sink !== undefined && ++g.sink >= 24) g.done = true;
    if (g.t >= 300) g.done = true;
  },
} satisfies GimmickDef<'octopus'>;
