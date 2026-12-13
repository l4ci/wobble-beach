import { BLOB_LOW_Y, BLOB_R_LOW, BLOB_R_UP, BLOB_UP_Y, GROUND, NET_TOP, NET_X } from '../config/constants';
import type { Gimmick } from './gimmicks';

export type SceneTarget = 'sun' | 'post' | 'ball' | 'turtle' | 'fish';
/** First scene target under a click; `ref` is the hit turtle or fish. */
export type SceneHit = { target: SceneTarget; ref?: Gimmick };

export interface SceneEnv {
  /** `fx.sun` flag. */
  sunOn: boolean;
  /** `view.y0` (the sun drifts with the zoomed-out camera). */
  viewY0: number;
  phase: string;
  ball: { x: number; y: number };
  ballR: number;
  gimmicks: readonly Gimmick[];
  /** Sun centre in world coordinates (depends on the time of day, `viewY0` already applied); omitted = legacy sun at 660/110. At night `sunOn` is off. */
  sunPos?: { x: number; y: number };
  /** The home scene hides the net post; omitted keeps the normal court target. */
  postVisible?: boolean;
  /** Top edge of the net (#1691); omitted is the default height. */
  netTop?: number;
  /** Resting home ball: centre in this view's world coordinates; scale maps its original radius and halo into this view. */
  menuBall?: { x: number; y: number; radius: number; scale: number };
}

/**
 * Click targets in world coordinates. One click runs this once (`sceneHit`): the hit both counts the secret
 * achievement and picks the click effect. Priority: sun > net post > menu/dead ball > first turtle/fish (gimmick list order).
 * Returns the first match.
 */
export function hitTestScene(wx: number, wy: number, env: SceneEnv): SceneHit | null {
  const near = (x: number, y: number, r: number) => Math.hypot(wx - x, wy - y) < r;
  if (env.sunOn && hitTestSun(wx, wy, env.sunPos, env.viewY0)) return { target: 'sun' };
  if (env.postVisible !== false && Math.abs(wx - NET_X) < 12 && wy > (env.netTop ?? NET_TOP) - 8 && wy < GROUND) return { target: 'post' };
  if (env.menuBall && hitTestMenuBall(wx, wy, env.menuBall, env.menuBall.radius, env.menuBall.scale)) return { target: 'ball' };
  if ((env.phase === 'point' || env.phase === 'setend' || env.phase === 'over') && near(env.ball.x, env.ball.y, env.ballR + 6)) return { target: 'ball' };
  for (const g of env.gimmicks) {
    if (g.type === 'turtle' && near(g.x, g.y, 26)) return { target: 'turtle', ref: g };
    if (g.type === 'fish' && near(g.x, g.y - 30, 40)) return { target: 'fish', ref: g };
  }
  return null;
}

/** The sun disc; without `sunPos` the legacy sun at 660/110, drifting with the zoomed-out camera. */
export function hitTestSun(wx: number, wy: number, sunPos: { x: number; y: number } | undefined, viewY0: number): boolean {
  const c = sunPos ?? { x: 660, y: 110 + Math.min(0, viewY0) * 0.85 };
  return Math.hypot(wx - c.x, wy - c.y) < 60;
}

/** Main-menu click target (#577): the resting ball, in world coordinates of the view it is drawn in. */
export function hitTestMenuBall(wx: number, wy: number, ball: { x: number; y: number }, radius: number, scale = 1): boolean {
  return Math.hypot(wx - ball.x, wy - ball.y) < (radius + 8) * scale;
}

/** Main-menu click target (#577): a blob's body (lower and upper circle, same shape the click effects skip). */
export function hitTestBlob(wx: number, wy: number, blob: { x: number; y: number }): boolean {
  return Math.hypot(wx - blob.x, wy - (blob.y - BLOB_LOW_Y)) < BLOB_R_LOW + 4 || Math.hypot(wx - blob.x, wy - (blob.y - BLOB_UP_Y)) < BLOB_R_UP + 4;
}
