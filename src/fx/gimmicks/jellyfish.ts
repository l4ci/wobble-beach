import { rnd } from '../state';
import type { GimmickDef } from './types';

/** A short, slow drift within the visible water strip; glow is fixed at spawn. */
export const jellyfish = {
  weight: 1, moving: true, layer: 'sea',
  spawn: (base, rng, env) => ({ ...base,
    x: rnd(rng, env.view.x0 + 35, env.view.x1 - 35), y: rnd(rng, 448, 453),
    v: rnd(rng, .09, .16), night: !!env.night,
  }),
  advance: (g, { view }) => {
    if (g.x < view.x0 + 25) g.dir = 1;
    if (g.x > view.x1 - 25) g.dir = -1;
    if (g.t >= 720) g.done = true;
  },
} satisfies GimmickDef<'jellyfish'>;
