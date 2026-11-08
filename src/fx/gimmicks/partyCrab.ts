import { rnd } from '../state';
import type { GimmickDef } from './types';

export type PartyCrabFields = { v: number };

export const partyCrab = {
  weight: 0, moving: true, layer: 'sand',
  spawn: (base, rng) => ({ ...base, y: rnd(rng, 550, 580), v: rnd(rng, 1.2, 1.8) }),
} satisfies GimmickDef<'partyCrab'>;
