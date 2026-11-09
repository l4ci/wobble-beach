import { rnd } from '../state';
import type { GimmickDef } from './types';

export type CruiseFields = { v: number; sinking?: { elapsed: number } };

export const cruise = {
  weight: 1, moving: true, layer: 'sea',
  spawn: (base, rng, env) => ({ ...base, y: 446, v: rnd(rng, 0.18, 0.28), x: base.dir > 0 ? env.view.x0 - 200 : env.view.x1 + 200 }),
  /** Sinking ship: only the countdown runs. */
  preempt: g => {
    if (!g.sinking) return false;
    if (++g.sinking.elapsed >= 150) g.done = true;
    return true;
  },
} satisfies GimmickDef<'cruise'>;
