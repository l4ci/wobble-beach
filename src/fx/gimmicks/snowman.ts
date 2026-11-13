import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { SnowmanFields } from '../../config/gimmick-state';

export const snowman = {
  weight: 0, moving: false, layer: 'sand',
  spawn: (base, rng, env) => {
    const x = rng.next() < 0.5 ? rnd(rng, 80, 300) : rnd(rng, 500, 720);
    const margin = Math.min(35, Math.max(0, (env.view.x1 - env.view.x0) / 2));
    return { ...base, x: Math.max(env.view.x0 + margin, Math.min(env.view.x1 - margin, x)), y: rnd(rng, 580, 590) };
  },
  advance: g => { if (g.t > 60 * 50) g.done = true; },
} satisfies GimmickDef<'snowman'>;
