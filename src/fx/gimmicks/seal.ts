import { W } from '../../config/constants';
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
    // Schnauf-Partikel im Tick (60 Hz), nicht beim Zeichnen: unabhängig von der Bildrate.
    // Nach dem Dekrement wie im alten Zeichenpfad, der erst nach dem Tick lief: kein Puff mehr beim letzten Schnauf-Tick.
    if (g.snort > 0 && fx.particles && g.t % 3 === 0) st.particles.push({ x: g.x + g.dir * 32, y: g.y - 4, vx: g.dir * rnd(rng, 1, 2), vy: -rnd(rng, 0.5, 1.5), life: 14, color: 'rgba(200,210,220,.6)' });
    if (g.t > 60 * 40) { g.x += 0.6 * g.dir; if (g.x < view.x0 - 80 || g.x > view.x1 + 80) g.done = true; }
  },
} satisfies GimmickDef<'seal'>;
