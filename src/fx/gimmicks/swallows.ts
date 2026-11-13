import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { SwallowsFields } from '../../config/gimmick-state';

export const swallows = {
  weight: 1, moving: true, layer: 'sky',
  spawn: (base, rng) => ({ ...base, y: rnd(rng, 90, 260), v: rnd(rng, 2.6, 3.4), n: 4 + Math.floor(rng.next() * 4) }),
  speed: g => (g.scare! > 0 ? 2 : 1),
  advance: g => { if (g.scare! > 0) g.y -= 1.2 * (g.scare! / 60); },   // aufgeschreckt nach oben weg
} satisfies GimmickDef<'swallows'>;
