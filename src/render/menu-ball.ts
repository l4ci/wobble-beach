import { BALL_R0, GROUND, H, W } from '../config/constants';
import type { BallState } from '../sim/types';
import type { BallStyle } from './ball-styles';

export interface Rect { left: number; top: number; right: number; bottom: number }
export interface MenuBallPlacement {
  ball: BallState;
  ground: number;
  /** Home keeps the natural view even during the wardrobe camera's return tween. */
  transform?: { s: number; ox: number; oy: number };
}
export interface MenuBall extends MenuBallPlacement { radius: number; style: BallStyle }

export function restingMenuBall(x: number, ground = GROUND): MenuBallPlacement {
  return { ball: { x, y: ground - BALL_R0, vx: 0, vy: 0, ang: 0, lastHitBy: -1, grounded: true }, ground };
}

/** Static home prop: choose the nearest free sand patch using settled CSS-pixel bounds. */
export function homeBallPlacement(width: number, height: number, blobX: number, obstacles: readonly Rect[]): MenuBallPlacement {
  const s = Math.min(width / W, height / H), ox = (width - W * s) / 2, oy = (height - H * s) / 2;
  const radius = BALL_R0 * s, gap = 8;
  const preferredX = ox + (blobX - 94) * s, ground = oy + GROUND * s;
  const preferredY = ground - radius;
  const figure = { left: ox + (blobX - 54) * s, right: ox + (blobX + 54) * s,
    top: oy + (GROUND - 158) * s, bottom: ground + 12 * s };
  const blocked = [...obstacles, figure];
  const clear = (x: number, y: number) => blocked.every(r =>
    x + radius + gap <= r.left || x - radius - gap >= r.right || y + radius + gap <= r.top || y - radius - gap >= r.bottom);
  // Rect edges are the only places where clearance changes; include the grounded preference first.
  const xs = [preferredX, radius + gap, width - radius - gap,
    ...blocked.flatMap(r => [r.left - radius - gap, r.right + radius + gap])];
  const ys = [preferredY, height - radius - 24,
    ...blocked.flatMap(r => [r.top - radius - gap, r.bottom + radius + gap])];
  const candidates = xs.flatMap(x => ys.map(y => ({ x, y }))).filter(p =>
    p.x >= radius + gap && p.x <= width - radius - gap && p.y >= preferredY && p.y <= height - radius - gap && clear(p.x, p.y));
  candidates.sort((a, b) => (a.x - preferredX) ** 2 + (a.y - preferredY) ** 2 - ((b.x - preferredX) ** 2 + (b.y - preferredY) ** 2));
  const p = candidates[0] ?? { x: preferredX, y: preferredY };
  return { ...restingMenuBall((p.x - ox) / s, (p.y + radius - oy) / s), transform: { s, ox, oy } };
}
