import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { TurtleFields } from '../../config/gimmick-state';

export const turtle = {
  weight: 1, moving: true, layer: 'sand',
  spawn: (base, rng) => ({ ...base, y: rnd(rng, 530, 580), v: rnd(rng, 0.22, 0.32) }),
} satisfies GimmickDef<'turtle'>;
