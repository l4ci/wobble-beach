import type { ShellDecoration } from '../config/gimmick-state';
import type { Rng } from '../sim/rng';
import { rnd } from './state';
import type { GimmickEnv } from './gimmicks/types';

/** Foreground sand, below the court line, shadows and the blobs' feet. */
export function sandPoint(rng: Rng, view: GimmickEnv['view']): { x: number; y: number } {
  const left = Math.max(30, view.x0 + 24), right = Math.min(770, view.x1 - 24);
  return { x: rnd(rng, left, Math.max(left, right)), y: rnd(rng, 550, 580) };
}

/** Still decor, stratified across the visible beach; alternating shapes and colours guarantee variety. */
export function createShells(rng: Rng, view: GimmickEnv['view']): ShellDecoration[] {
  const left = Math.max(30, view.x0 + 20), right = Math.min(770, view.x1 - 20);
  const shells: ShellDecoration[] = Array.from({ length: 4 }, (_, i) => ({
    x: left + Math.max(0, right - left) * (i + rnd(rng, .2, .8)) / 4,
    y: rnd(rng, 550, 585), angle: rnd(rng, -.45, .45), size: rnd(rng, .6, .8),
    shape: i % 2 ? 'spiral' : 'fan', color: i % 2 ? '#f5dfbb' : '#e5aaa6',
  }));
  // Append optional still finds after the original shell draws, preserving their placement.
  for (const shape of ['urchin', 'sandDollar'] as const) {
    if (rng.next() < .65) shells.push({ ...sandPoint(rng, view), shape, color: '', size: .8, angle: rnd(rng, -.4, .4) });
  }
  return shells;
}
