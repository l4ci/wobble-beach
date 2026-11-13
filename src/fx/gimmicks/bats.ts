import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { BatsFields } from '../../config/gimmick-state';

export const bats = {
  weight: 0, moving: true, layer: 'sky',
  spawn: (base, rng) => ({ ...base, y: rnd(rng, 80, 230), v: rnd(rng, 1.5, 2.1), n: 3 + Math.floor(rng.next() * 3) }),
} satisfies GimmickDef<'bats'>;
