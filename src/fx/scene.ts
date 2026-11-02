import { GROUND, NET_TOP, NET_X } from '../config/constants';
import type { Gimmick } from './gimmicks';

export type SceneTarget = 'sun' | 'post' | 'ball' | 'turtle' | 'fish';

export interface SceneEnv {
  /** `fx.sun` flag. */
  sunOn: boolean;
  /** `view.y0` (the sun drifts with the zoomed-out camera). */
  viewY0: number;
  phase: string;
  ball: { x: number; y: number };
  ballR: number;
  gimmicks: readonly Gimmick[];
  /** Sonnenmitte in Weltkoordinaten (tageszeitabhängig, schon mit `viewY0` verrechnet); fehlt = Legacy-Sonne bei 660/110. Bei Nacht `sunOn` aus. */
  sunPos?: { x: number; y: number };
}

/**
 * Click targets shared by `sceneClick` (secret achievements) and `sceneFx` (click effects), in world coordinates.
 * Both legacy callers used the same four regions in the same order, so one priority list serves both:
 * sun > net post > dead ball > first turtle/fish (gimmick list order). Returns the first match.
 */
export function hitTestScene(wx: number, wy: number, env: SceneEnv): { target: SceneTarget; ref?: Gimmick } | null {
  const near = (x: number, y: number, r: number) => Math.hypot(wx - x, wy - y) < r;
  if (env.sunOn && (env.sunPos ? near(env.sunPos.x, env.sunPos.y, 60) : near(660, 110 + Math.min(0, env.viewY0) * 0.85, 60))) return { target: 'sun' };
  if (Math.abs(wx - NET_X) < 12 && wy > NET_TOP - 8 && wy < GROUND) return { target: 'post' };
  if ((env.phase === 'point' || env.phase === 'setend' || env.phase === 'over') && near(env.ball.x, env.ball.y, env.ballR + 6)) return { target: 'ball' };
  for (const g of env.gimmicks) {
    if (g.type === 'turtle' && near(g.x, g.y, 26)) return { target: 'turtle', ref: g };
    if (g.type === 'fish' && near(g.x, g.y - 30, 40)) return { target: 'fish', ref: g };
  }
  return null;
}
