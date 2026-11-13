import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { SatelliteFields } from '../../config/gimmick-state';

export const satellite = {
  weight: 1, moving: true, layer: 'sky',
  spawn: (base, rng, env) => ({ ...base, y: rnd(rng, 30, 90) + Math.min(0, env.view.y0) * 0.8, v: rnd(rng, 0.35, 0.55) }),
} satisfies GimmickDef<'satellite'>;
