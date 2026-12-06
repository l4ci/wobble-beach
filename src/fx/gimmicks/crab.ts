import type { CrabVariant } from '../../config/gimmick-state';
import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { CrabFields } from '../../config/gimmick-state';

const variant = (roll: number): CrabVariant => roll < .7 ? 'red' : roll < .82 ? 'blue' : roll < .92 ? 'purple' : roll < .99 ? 'olive' : 'gold';

export const crab = {
  weight: 1, moving: true, layer: 'sand',
  spawn: (base, rng) => ({ ...base, y: rnd(rng, 535, 585), v: rnd(rng, 1.2, 1.8), variant: variant(rng.next()) }),
  // The crab walks in bursts with pauses; when scared it runs straight through
  speed: g => (g.scare! > 0 ? 3 : (Math.sin(g.t * 0.05) > -0.2 ? 1 : 0)),
} satisfies GimmickDef<'crab'>;
