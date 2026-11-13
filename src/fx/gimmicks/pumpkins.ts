import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { PumpkinsFields } from '../../config/gimmick-state';

export const pumpkins = {
  weight: 0, moving: false, layer: 'sand',
  spawn: (base, rng, env) => {
    // Keep castle's side/position draws and bands; clamp only seasonal decor to the visible sand.
    const x = rng.next() < 0.5 ? rnd(rng, 70, 300) : rnd(rng, 500, 730);
    const margin = Math.min(40, Math.max(0, (env.view.x1 - env.view.x0) / 2));
    return { ...base, x: Math.max(env.view.x0 + margin, Math.min(env.view.x1 - margin, x)), y: rnd(rng, 560, 590) };
  },
  advance: g => { if (g.t > 60 * 50) g.done = true; },
} satisfies GimmickDef<'pumpkins'>;
