import { W } from '../../config/constants';
import { spawnSplash } from '../particles';
import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { DolphinFields } from '../../config/gimmick-state';

export const dolphin = {
  weight: 1, moving: true, layer: 'sea',
  spawn: (base, rng) => ({ ...base, x: base.dir > 0 ? rnd(rng, 40, 200) : rnd(rng, W - 200, W - 40), y: 458, v: 1.6, jumps: 2 + Math.floor(rng.next() * 2) }),
  advance: (g, { st, rng, fx }) => { if (g.t > 80 * g.jumps) g.done = true; const ph = g.t % 80; if (ph === 1 || ph === 70) spawnSplash(st, rng, fx.particles, g.x, 460); },
} satisfies GimmickDef<'dolphin'>;
