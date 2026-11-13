import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { CrabFields } from '../../config/gimmick-state';

export const crab = {
  weight: 1, moving: true, layer: 'sand',
  spawn: (base, rng) => ({ ...base, y: rnd(rng, 535, 585), v: rnd(rng, 1.2, 1.8) }),
  // Krabbe läuft in Schüben mit Pausen – erschreckt rennt sie durch
  speed: g => (g.scare! > 0 ? 3 : (Math.sin(g.t * 0.05) > -0.2 ? 1 : 0)),
} satisfies GimmickDef<'crab'>;
