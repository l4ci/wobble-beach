import { heronCroak } from '../../audio/sfx';
import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { HeronFields } from '../../config/gimmick-state';

export const heron = {
  weight: 1, moving: true, layer: 'sky',
  spawn: (base, rng) => ({ ...base, y: rnd(rng, 110, 230), v: rnd(rng, 0.8, 1.1) }),
  speed: g => (g.scare! > 0 ? 2 : 1),
  advance: g => { if (g.scare! > 0) g.y -= 1.2 * (g.scare! / 60); },   // scared: flies off upwards
  onClick: (g, c) => {
    if (g.scare! > 0 || !c.near(g.x, g.y + 6, 45)) return false;
    g.scare = 60; heronCroak();
    return true;
  },
} satisfies GimmickDef<'heron'>;
