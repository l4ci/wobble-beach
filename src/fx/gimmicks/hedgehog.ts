import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { HedgehogFields } from '../../config/gimmick-state';

export const hedgehog = {
  weight: 0, moving: true, layer: 'sand',
  spawn: (base, rng) => ({ ...base, y: rnd(rng, 530, 580), v: rnd(rng, 0.22, 0.32) }),
} satisfies GimmickDef<'hedgehog'>;
