import { rnd } from '../state';
import type { GimmickDef } from './types';
import { HULL_COLORS } from './sail';

export type { RowFields } from '../../config/gimmick-state';

export const row = {
  weight: 1, moving: true, layer: 'sea',
  spawn: (base, rng) => ({ ...base, y: 456, v: rnd(rng, 0.25, 0.4), hull: HULL_COLORS[Math.floor(rng.next() * HULL_COLORS.length)] }),
} satisfies GimmickDef<'row'>;
