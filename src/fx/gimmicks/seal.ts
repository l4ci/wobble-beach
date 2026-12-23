import { W } from '../../config/constants';
import { sealSnort } from '../../audio/sfx';
import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { SealFields } from '../../config/gimmick-state';

export const seal = {
  weight: 1, moving: false, layer: 'sand',
  spawn: (base, rng) => {
    const g = { ...base, x: rng.next() < 0.5 ? rnd(rng, 80, 300) : rnd(rng, 500, 720), y: rnd(rng, 565, 590), snort: 0 };
    g.dir = g.x < W / 2 ? 1 : -1;
    return g;
  },
  advance: (g, { st, rng, fx, view }) => {
    if (g.snort > 0) g.snort--;
    // Snort particles in the tick (60 Hz), not in the draw: independent of the frame rate.
    // After the decrement, as in the old draw path that ran after the tick: no puff on the last snort tick.
    if (g.snort > 0 && fx.particles && g.t % 3 === 0) st.particles.push({ x: g.x + g.dir * 32, y: g.y - 4, vx: g.dir * rnd(rng, 1, 2), vy: -rnd(rng, 0.5, 1.5), life: 14, color: 'rgba(200,210,220,.6)', scenery: true });
    if (g.t > 60 * 40) { g.x += 0.6 * g.dir; if (g.x < view.x0 - 80 || g.x > view.x1 + 80) g.done = true; }
  },
  onClick: (g, c) => {
    if (!c.near(g.x + g.dir * 8, g.y - 2, 40) || g.snort) return false;
    g.snort = 40; sealSnort();
    return true;
  },
} satisfies GimmickDef<'seal'>;
