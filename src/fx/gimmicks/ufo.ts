import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { UfoFields } from '../../config/gimmick-state';

export const ufo = {
  weight: 1, moving: true, layer: 'sky',
  spawn: (base, rng) => ({ ...base, y: rnd(rng, 60, 160), v: rnd(rng, 1.4, 2.2) }),
} satisfies GimmickDef<'ufo'>;
