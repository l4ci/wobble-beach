import { splash } from '../../audio/sfx';
import { nearestCurvePoint, octopusGeometry } from '../gimmick-geometry';
import { spawnSplash } from '../particles';
import { seaSize } from '../sea-depth';
import { rnd } from '../state';
import type { GimmickDef } from './types';

export const octopus = {
  weight: 1, moving: false, layer: 'sea',
  spawn: (base, rng, env) => ({ ...base, x: rnd(rng, env.view.x0 + 45, env.view.x1 - 45), y: 460 }),
  advance: g => {
    if (g.sink !== undefined && ++g.sink >= 24) g.done = true;
    if (g.t >= 300) g.done = true;
  },
  onClick: (g, c) => {
    if (!c.fx.sea) return false;
    const { curve, up } = octopusGeometry(g);
    const nearest = nearestCurvePoint(curve, { x: c.x, y: c.y }, c.scale);
    if (!(up > .1 && c.y <= g.y + c.pad && nearest.distance <= 9 - nearest.u * 6 + c.pad)) return false;
    if (g.sink === undefined) {
      g.sink = 0;
      spawnSplash(c.st, c.rng, c.fx.particles, g.x, g.y, seaSize(g));
      c.st.ripples.push({ x: g.x, y: g.y, t: 0, scale: seaSize(g), scenery: true });
      splash();
    }
    return true;
  },
} satisfies GimmickDef<'octopus'>;
