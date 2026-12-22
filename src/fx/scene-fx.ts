import { GROUND, SEA_BOTTOM, SEA_TOP, W } from '../config/constants';
import { flagFlap, postKnock, sandCrunch, splash, sunDing } from '../audio/sfx';
import type { Rng } from '../sim/rng';
import type { FxFlags } from '../config/types';
import { pokeCloud, type Cloud } from './clouds';
import { GIMMICKS } from './gimmicks/table';
import type { GimmickClick, GimmickDef, GimmickType } from './gimmicks/types';
import { seaSize } from './sea-depth';
import { sceneHits, type SceneEnv, type SceneHits } from './scene';
import { rnd, type FxState } from './state';

export interface SceneFxEnv {
  /** Custom scenery replaces the beach cloud, sand and water reactions after foreground hit testing. */
  backgroundTap?(): void;
  fx: FxFlags;
  viewY0: number;
  /** The click in the view that paints the scenery; absent: the camera paints it. Only the grains and rings a tap throws up are painted by the camera. */
  sceneryPoint?: SceneEnv['sceneryPoint'];
  /** CSS pixels per world unit of the scenery, including camera zoom (DPR is already excluded). */
  viewScale?: number;
  pointerType?: string;
  visibleBounds?: { x0: number; x1: number; y0: number; y1: number };
  /** Sun centre for the time of day (world); omitted = legacy sun. At night the host turns `fx.sun` off. */
  sunPos?: { x: number; y: number };
  postVisible?: boolean;
  /** False: the scene has no flag poles to hit. */
  boundsVisible?: boolean;
  netTop?: number;
  menuBall?: SceneEnv['menuBall'];
  secretSun?: boolean;
  phase: string;
  ball: { x: number; y: number };
  ballR: number;
  blobs: readonly { x: number; y: number }[];
  clouds: readonly Cloud[];
}

/** The scene hit test for one click (`sceneHits`), over the gimmicks in `st`. */
export function sceneHit(st: FxState, env: SceneFxEnv, wx: number, wy: number): SceneHits {
  return sceneHits(wx, wy, { sunOn: env.fx.sun, sunPos: env.sunPos, sceneryPoint: env.sceneryPoint, secretSun: env.secretSun, postVisible: env.postVisible, netTop: env.netTop, menuBall: env.menuBall, blobs: env.blobs,
    viewY0: env.viewY0, phase: env.phase, ball: env.ball, ballR: env.ballR, gimmicks: st.gimmicks });
}

/** The click in the gimmick's own units: a kind's hit geometry describes the artwork at size 1, whatever its distance. */
function atSize(c: GimmickClick, g: FxState['gimmicks'][number]): GimmickClick {
  const k = seaSize(g);
  if (k === 1) return c;
  const x = g.x + (c.x - g.x) / k, y = g.y + (c.y - g.y) / k;
  return { ...c, x, y, scale: c.scale * k, pad: c.pad / k, near: (cx, cy, r) => Math.hypot(x - cx, y - cy) < r };
}

/** True when a live gimmick took the click: its kind's `onClick` from the gimmick table, in list order, thin targets last. */
function clickGimmicks(st: FxState, c: GimmickClick): boolean {
  for (const late of [false, true]) {
    for (const g of st.gimmicks) {
      const def = GIMMICKS[g.type] as GimmickDef<GimmickType>;
      if (!g.done && !!def.clickAfterBodies === late && def.onClick?.(g, atSize(c, g))) return true;
    }
  }
  return false;
}

// Click effects in the scene: sand puffs, water splashes; purely cosmetic. `hits` is the click's scene hit test, when the caller already ran it.
export function sceneFx(st: FxState, rng: Rng, env: SceneFxEnv, wx: number, wy: number, ground: boolean, hits: SceneHits = sceneHit(st, env, wx, wy)): void {
  const { fx } = env, { x: sx, y: sy } = env.sceneryPoint ?? { x: wx, y: wy };
  const scale = env.viewScale && Number.isFinite(env.viewScale) && env.viewScale > 0 ? env.viewScale : 1;
  const touch = env.pointerType === 'touch';
  // Sun, visible net post (sceneClick counts the achievement), dead ball / turtle / fish: own click targets, no sand/water effect over them
  const hit = hits.effect;
  if (hit) {
    if (hit.target === 'sun') { st.sunFlash = 30; sunDing(); }
    else if (hit.target === 'post') postKnock();
    return;
  }
  // Blobs and outer posts: no click-through to sand/water
  if (hits.blob) return;
  const poles = env.boundsVisible !== false;
  if (poles && (Math.abs(wx) < 8 || Math.abs(wx - W) < 8) && wy > GROUND - 236 && wy < GROUND + 4) return;
  // Pennants on the outer posts
  if (poles) for (let i = 0; i < 2; i++) { const px = i ? W : 0; if (wx > px - 6 && wx < px + 36 && wy > GROUND - 236 && wy < GROUND - 204) { st.flagFlapT[i] = 50; flagFlap(); return; } }
  if (fx.gimmicks && clickGimmicks(st, { st, rng, fx, x: sx, y: sy, scale, pad: (touch ? 6 : 3) / scale, touch, visibleBounds: env.visibleBounds,
    near: (x, y, r) => Math.hypot(sx - x, sy - y) < r })) return;
  if (env.backgroundTap) { env.backgroundTap(); return; }
  if (fx.clouds) {
    const lift = Math.min(0, env.viewY0) * 0.75;
    const c = env.clouds.find(c => Math.abs(sx - c.x) < 120 * c.s && Math.abs(sy - (c.y + lift - 35 * c.s)) < 55 * c.s);
    if (c) { pokeCloud(c); return; }
  }
  if (!ground) return;
  if (sy >= SEA_TOP && sy < SEA_BOTTOM && fx.sea) {
    if (fx.particles) for (let i = 0; i < 14; i++) {
      const a = -Math.PI / 2 + rnd(rng, -0.9, 0.9), sp = rnd(rng, 1.5, 4.5);
      st.particles.push({ x: wx + rnd(rng, -6, 6), y: wy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1, life: rnd(rng, 18, 34), size: rnd(rng, 2, 3.5), sand: true, drop: true, floor: wy + rnd(rng, 0, 3),
                       color: ['#dff6ff', '#ffffff', '#8fd6f2', '#bfe9fb'][Math.floor(rng.next() * 4)] });
    }
    st.ripples.push({ x: wx, y: wy, t: 0 }); st.ripples.push({ x: wx, y: wy, t: -8 });
    splash();
  } else if (sy >= SEA_BOTTOM) {
    if (fx.particles) for (let i = 0; i < 12; i++) {
      const sd = rng.next() < 0.5 ? -1 : 1;
      st.particles.push({ x: wx + sd * rnd(rng, 2, 14), y: wy - rnd(rng, 0, 4), vx: sd * rnd(rng, 0.8, 3.2), vy: -rnd(rng, 1.5, 4.2), life: rnd(rng, 18, 30), size: rnd(rng, 2, 4), sand: true, floor: wy + rnd(rng, 0, 2),
                       color: ['#a9742c', '#c9953f', '#fff1c2', '#8a5a1e'][Math.floor(rng.next() * 4)] });
    }
    sandCrunch();
  }
}
