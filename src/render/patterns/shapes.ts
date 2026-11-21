import { smoothRing } from './scatter';
import type { Shape } from './types';

type Pt = readonly [number, number];
const r2 = (v: number): number => Math.round(v * 100) / 100;

/**
 * Tapered stripe along a centre line: `width(t)` is the full width at t ∈ [0, 1] along the line.
 * The outline runs out along one side and back along the other, then is smoothed (animal stripes, icing).
 */
export function ribbon(line: readonly Pt[], width: (t: number) => number): Shape {
  const left: [number, number][] = [], right: [number, number][] = [];
  line.forEach((p, i) => {
    const a = line[Math.max(0, i - 1)]!, b = line[Math.min(line.length - 1, i + 1)]!;
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1, w = width(i / (line.length - 1)) / 2;
    left.push([p[0] - dy / len * w, p[1] + dx / len * w]); right.push([p[0] + dy / len * w, p[1] - dx / len * w]);
  });
  return smoothRing([...left, ...right.reverse()]);
}

/** Points of a quadratic curve from `a` over control `c` to `b`, for ribbon centre lines. */
export function curve(a: Pt, c: Pt, b: Pt, n = 8): Pt[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, u = 1 - t;
    return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]] as const;
  });
}

/** Stripe width profile: pointed at both ends, widest at `peak`. */
export const lens = (max: number, peak = 0.4) => (t: number): number => max * Math.sin(Math.PI * Math.min(1, t <= peak ? t / peak / 2 : 0.5 + (t - peak) / (1 - peak) / 2));

/** Heart of height ≈ 2·s centred at (x, y), tip down, turned by `rot`. */
export function heart(x: number, y: number, s: number, rot = 0): Shape {
  const c = Math.cos(rot), n = Math.sin(rot);
  const p = (px: number, py: number) => `${r2(x + (px * c - py * n) * s)} ${r2(y + (px * n + py * c) * s)}`;
  return { kind: 'path', d: `M${p(0, 1)}C${p(-0.55, 0.55)} ${p(-1.15, 0)} ${p(-1, -0.5)}C${p(-0.85, -1)} ${p(-0.2, -1.05)} ${p(0, -0.55)}C${p(0.2, -1.05)} ${p(0.85, -1)} ${p(1, -0.5)}C${p(1.15, 0)} ${p(0.55, 0.55)} ${p(0, 1)}Z` };
}

/** Polygon from points turned by `rot` around (x, y). */
export function turned(x: number, y: number, rot: number, pts: readonly Pt[]): Shape {
  const c = Math.cos(rot), n = Math.sin(rot);
  return { kind: 'poly', pts: pts.flatMap(([px, py]) => [r2(x + px * c - py * n), r2(y + px * n + py * c)]) };
}
