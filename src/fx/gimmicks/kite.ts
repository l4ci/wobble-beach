import { rnd } from '../state';
import type { Curve, Point } from '../gimmick-geometry';
import type { GimmickDef } from './types';

export type KiteFields = { v: number; col: string[]; cut?: { elapsed: number; curve: Curve; u: number; point: Point; body: Point; angle: number; boat: Point; gap: number } };

export const KITE_COLORS = [['#ff5a5a', '#ffd21f'], ['#2f8cff', '#ffffff'], ['#2ecc71', '#ffd21f'], ['#b36bff', '#ff8cc8']];

export const kite = {
  weight: 1, moving: true, layer: 'sky',
  spawn: (base, rng) => ({ ...base, y: rnd(rng, 70, 170), v: rnd(rng, 0.5, 0.8), col: KITE_COLORS[Math.floor(rng.next() * KITE_COLORS.length)] }),
  /** Cut loose: drifts on for 120 ticks. */
  preempt: g => {
    if (!g.cut) return false;
    g.x += g.v * g.dir;
    if (++g.cut.elapsed >= 120) g.done = true;
    return true;
  },
} satisfies GimmickDef<'kite'>;
