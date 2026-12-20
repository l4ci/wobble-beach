import { W } from '../../config/constants';
import { whaleBlow } from '../../audio/sfx';
import { whaleBlowParticle } from '../particles';
import { seaSize } from '../sea-depth';
import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { WhaleFields } from '../../config/gimmick-state';

export const whale = {
  weight: 1, moving: false, layer: 'sea',
  spawn: (base, rng) => ({ ...base, x: rnd(rng, 120, W - 120), y: 444 }),
  advance: (g, { st, rng, fx }) => { if (g.t > 60 && g.t < 110 && g.t % 2 === 0 && fx.particles) whaleBlowParticle(st, rng, g.x, g.y, seaSize(g)); if (g.t > 260) g.done = true; },
  onClick: (g, c) => {
    if (!(Math.abs(c.x - g.x) < 50 && c.y > g.y - 24 && c.y < g.y + 12)) return false;
    whaleBlow(); if (c.fx.particles) for (let i = 0; i < 12; i++) whaleBlowParticle(c.st, c.rng, g.x, g.y, seaSize(g));
    return true;
  },
} satisfies GimmickDef<'whale'>;
