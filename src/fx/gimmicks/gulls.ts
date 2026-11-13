import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { GullsFields } from '../../config/gimmick-state';

export const gulls = {
  weight: 1, moving: true, layer: 'sky',
  spawn: (base, rng) => ({ ...base, y: rnd(rng, 60, 200), v: rnd(rng, 1.0, 1.6), n: 2 + Math.floor(rng.next() * 3) }),
  speed: g => (g.scare! > 0 ? 2 : 1),
  advance: g => { if (g.scare! > 0) g.y -= 1.2 * (g.scare! / 60); },   // aufgeschreckt nach oben weg
} satisfies GimmickDef<'gulls'>;
