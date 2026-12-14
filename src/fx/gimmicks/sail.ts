import { bellDing } from '../../audio/sfx';
import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { SailFields } from '../../config/gimmick-state';

export const SAIL_COLORS = ['#ffffff', '#ff5a5a', '#ffd21f', '#2f8cff', '#2ecc71', '#ff8c42'];
export const HULL_COLORS = ['#6b3e1e', '#2a2a2a', '#1d4e89', '#8b1e1e', '#f0f0f0'];

export const sail = {
  weight: 2, moving: true, layer: 'sea',
  spawn: (base, rng) => ({ ...base, y: 452, v: rnd(rng, 0.35, 0.6), sail: SAIL_COLORS[Math.floor(rng.next() * SAIL_COLORS.length)], hull: HULL_COLORS[Math.floor(rng.next() * HULL_COLORS.length)], size: rnd(rng, 0.8, 1.2) }),
  onClick: (g, c) => {
    if (!c.near(g.x, g.y - 14, 34)) return false;
    bellDing();
    return true;
  },
} satisfies GimmickDef<'sail'>;
