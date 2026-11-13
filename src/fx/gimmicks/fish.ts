import { W } from '../../config/constants';
import { spawnSplash } from '../particles';
import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { FishFields } from '../../config/gimmick-state';

export const fish = {
  weight: 1, moving: false, layer: 'sea',
  spawn: (base, rng) => ({ ...base, x: rnd(rng, 60, W - 60), y: 462 }),
  advance: (g, { st, rng, fx }) => { if (g.t > 70) g.done = true; if (g.t === 2 || g.t === 62) spawnSplash(st, rng, fx.particles, g.x, 462); },
} satisfies GimmickDef<'fish'>;
