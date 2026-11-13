import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { BunnyFields } from '../../config/gimmick-state';

export const bunny = {
  weight: 0, moving: true, layer: 'sand',
  spawn: (base, rng) => ({ ...base, y: rnd(rng, 560, 585), v: rnd(rng, 0.7, 1) }),
} satisfies GimmickDef<'bunny'>;
