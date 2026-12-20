import { W } from '../../config/constants';
import { dolphinSplash } from '../../audio/sfx';
import { spawnSplash } from '../particles';
import { seaSize } from '../sea-depth';
import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { DolphinFields } from '../../config/gimmick-state';

export const dolphin = {
  weight: 1, moving: true, layer: 'sea',
  spawn: (base, rng) => ({ ...base, x: base.dir > 0 ? rnd(rng, 40, 200) : rnd(rng, W - 200, W - 40), y: 458, v: 1.6, jumps: 2 + Math.floor(rng.next() * 2) }),
  advance: (g, { st, rng, fx }) => { if (g.t > 80 * g.jumps) g.done = true; const ph = g.t % 80; if (ph === 1 || ph === 70) spawnSplash(st, rng, fx.particles, g.x, g.y, seaSize(g)); },
  onClick: (g, c) => {
    if (!(Math.abs(c.x - g.x) < 60 && c.y > g.y - 70 && c.y < g.y + 10)) return false;
    dolphinSplash(); spawnSplash(c.st, c.rng, c.fx.particles, g.x, g.y, seaSize(g));
    return true;
  },
} satisfies GimmickDef<'dolphin'>;
