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
/** In the zoomed Lobby view the prop is drawn smaller than the world scale, so it fits beside the large wobble (#1126). */
export const HOME_BALL_SCALE = 0.7;
/** World distance from the wobble to the ball beside it. */
const BALL_BESIDE = 94;
export interface HomeView { s: number; ox: number; oy: number }
/** Where the ball lies in the zoomed home view while nothing pushes it away, in CSS pixels. */
export function homeBallSpot({ s, ox, oy }: HomeView, blobX: number): Rect {
  const x = ox + (blobX - BALL_BESIDE) * s, bottom = oy + GROUND * s, radius = BALL_R0 * s * HOME_BALL_SCALE;
  return { left: x - radius, right: x + radius, top: bottom - 2 * radius, bottom };
}

export function homeBallPlacement(width: number, height: number, blobX: number, obstacles: readonly Rect[], camera?: HomeView): MenuBallPlacement {
  // The Lobby home zooms the camera onto the wobble (#1126): the prop then stands in that view, at its scale.
  const s = camera?.s ?? Math.min(width / W, height / H), ox = camera?.ox ?? (width - W * s) / 2, oy = camera?.oy ?? (height - H * s) / 2;
  const k = camera ? HOME_BALL_SCALE : 1, radius = BALL_R0 * s * k, gap = 8;
  const preferredX = ox + (blobX - BALL_BESIDE) * s, ground = oy + GROUND * s;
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
  const placed = restingMenuBall((p.x - ox) / s, (p.y + radius - oy) / s);
  if (!camera) return { ...placed, transform: { s, ox, oy } };
  // The prop keeps its world coordinates but is drawn at k times the view scale, centred where the placement put it.
  const s2 = s * k;
  return { ...placed, transform: { s: s2, ox: p.x - placed.ball.x * s2, oy: p.y - placed.ball.y * s2 } };
}
