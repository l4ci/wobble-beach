import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { SantaFields } from '../../config/gimmick-state';

export const santa = {
  weight: 0, moving: true, layer: 'sky',
  spawn: (base, rng) => ({ ...base, y: rnd(rng, 195, 215), v: rnd(rng, 1.1, 1.6) }),
} satisfies GimmickDef<'santa'>;
