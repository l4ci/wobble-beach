import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { FireworksFields } from '../../config/gimmick-state';

export const fireworks = {
  weight: 0, moving: false, layer: 'sky',
  spawn: (base, rng, env) => {
    const margin = Math.min(60, (env.view.x1 - env.view.x0) / 2);
    return { ...base, x: rnd(rng, env.view.x0 + margin, env.view.x1 - margin), y: rnd(rng, 175, 205) };
  },
  advance: g => { if (g.t > 60 * 20) g.done = true; },
} satisfies GimmickDef<'fireworks'>;
