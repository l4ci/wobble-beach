import { W } from '../../config/constants';
import { whaleBlowParticle } from '../particles';
import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { WhaleFields } from '../../config/gimmick-state';

export const whale = {
  weight: 1, moving: false, layer: 'sea',
  spawn: (base, rng) => ({ ...base, x: rnd(rng, 120, W - 120), y: 444 }),
  advance: (g, { st, rng, fx }) => { if (g.t > 60 && g.t < 110 && g.t % 2 === 0 && fx.particles) whaleBlowParticle(st, rng, g.x, g.y); if (g.t > 260) g.done = true; },
} satisfies GimmickDef<'whale'>;
