import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { HeartBirdsFields } from '../../config/gimmick-state';

export const heartBirds = {
  weight: 0, moving: true, layer: 'sky',
  spawn: (base, rng) => ({ ...base, y: rnd(rng, 165, 215), v: rnd(rng, 1, 1.6) }),
} satisfies GimmickDef<'heartBirds'>;
