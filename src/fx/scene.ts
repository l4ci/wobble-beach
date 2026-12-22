import { BLOB_LOW_Y, BLOB_R_LOW, BLOB_R_UP, BLOB_UP_Y, GROUND, NET_TOP, NET_X } from '../config/constants';
import type { Gimmick } from './gimmicks';
import { seaSize } from './sea-depth';

export type SceneTarget = 'sun' | 'post' | 'ball' | 'turtle' | 'fish';
/** First scene target under a click; `ref` is the hit turtle or fish. */
export type SceneHit = { target: SceneTarget; ref?: Gimmick };

export interface SceneEnv {
  /** `fx.sun` flag. */
  sunOn: boolean;
  /** `view.y0` (the sun drifts with the zoomed-out camera). */
  viewY0: number;
  /** The click in the view that paints the scenery, when that is not the camera's own: sun and animals are hit there. */
  sceneryPoint?: { x: number; y: number };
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
  /** Blobs as drawn: their bodies block sand and water effects; on the free menu blob 0 rerolls the Random colour. */
  blobs?: readonly { x: number; y: number }[];
  /** legacy: the secret counts the sun at `sunPos` (or the legacy spot) even while `sunOn` is off (at night). */
  secretSun?: boolean;
}

/** Everything one click hits, from a single pass over the scene targets. */
export interface SceneHits {
  /** Target that takes the click effect. Priority: sun > net post > menu/dead ball > first turtle/fish (gimmick list order). */
  effect: SceneHit | null;
  /** Target whose secret counts: same priority, but the menu ball is no dead ball and `secretSun` adds the night sun. */
  secret: SceneTarget | null;
  /** The resting menu ball, whatever lies in front of it (free-menu reroll, #577). */
  menuBall: boolean;
  /** Any blob body. */
  blob: boolean;
}

/** One click's hit test in world coordinates: effect, secret and menu targets together. */
export function sceneHits(wx: number, wy: number, env: SceneEnv): SceneHits {
  const { x: sx, y: sy } = env.sceneryPoint ?? { x: wx, y: wy };
  const painted = (x: number, y: number, r: number) => Math.hypot(sx - x, sy - y) < r;
  const sun = (env.sunOn || !!env.secretSun) && hitTestSun(sx, sy, env.sunPos, env.viewY0);
  const post = env.postVisible !== false && Math.abs(wx - NET_X) < 12 && wy > (env.netTop ?? NET_TOP) - 8 && wy < GROUND;
  const menuBall = !!env.menuBall && hitTestMenuBall(wx, wy, env.menuBall, env.menuBall.radius, env.menuBall.scale);
  const deadBall = (env.phase === 'point' || env.phase === 'setend' || env.phase === 'over') && Math.hypot(wx - env.ball.x, wy - env.ball.y) < env.ballR + 6;
  let pet: SceneHit | null = null;
  for (const g of env.gimmicks) {
    if (g.type === 'turtle' && painted(g.x, g.y, 26)) { pet = { target: 'turtle', ref: g }; break; }
    if (g.type === 'fish' && painted(g.x, g.y - 30 * seaSize(g), 40 * seaSize(g))) { pet = { target: 'fish', ref: g }; break; }
  }
  const effect: SceneHit | null = sun && env.sunOn ? { target: 'sun' } : post ? { target: 'post' } : menuBall || deadBall ? { target: 'ball' } : pet;
  const secret: SceneTarget | null = sun ? 'sun' : post ? 'post' : deadBall ? 'ball' : pet?.target ?? null;
  return { effect, secret, menuBall, blob: !!env.blobs?.some(b => hitTestBlob(wx, wy, b)) };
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
