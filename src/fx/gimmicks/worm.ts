import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { WormFields } from '../../config/gimmick-state';

export const worm = {
  weight: 1, moving: false, layer: 'sand',
  spawn: (base, rng) => ({ ...base, x: rng.next() < 0.5 ? rnd(rng, 60, 330) : rnd(rng, 470, 740), y: 548 }),
  advance: g => { if (g.t > 240) g.done = true; },
} satisfies GimmickDef<'worm'>;
