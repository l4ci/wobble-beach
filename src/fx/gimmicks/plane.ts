import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { PlaneFields } from '../../config/gimmick-state';

export const plane = {
  weight: 1, moving: true, layer: 'sky',
  spawn: (base, rng) => ({ ...base, y: rnd(rng, 50, 130), v: rnd(rng, 1.1, 1.6) }),
} satisfies GimmickDef<'plane'>;
