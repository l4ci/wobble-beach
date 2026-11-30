import { GROUND, W } from '../config/constants';
import {
  bellDing, crabClack, dolphinSplash, flagFlap, gullCry, heronCroak, postKnock, sandCrunch, shipHorn, sealSnort, splash, sunDing,
  tweet, whaleBlow, whistle,
} from '../audio/sfx';
import type { Rng } from '../sim/rng';
import type { FxFlags } from '../config/types';
import { pokeCloud, type Cloud } from './clouds';
import { spawnSplash, whaleBlowParticle } from './particles';
import { collapseCastle } from './gimmicks';
import { kiteGeometry, nearestCurvePoint, octopusGeometry } from './gimmick-geometry';
import { hitTestBlob, hitTestScene, type SceneEnv } from './scene';
import { rnd, type FxState } from './state';

const SEA_TOP = 440, SEA_BOTTOM = 472;   // Meeresstreifen zwischen Horizont und Strand

export interface SceneFxEnv {
  fx: FxFlags;
  viewY0: number;
  /** CSS pixels per world unit, including camera zoom (DPR is already excluded). */
  viewScale?: number;
  pointerType?: string;
  visibleBounds?: { x0: number; x1: number; y0: number; y1: number };
  /** Sonnenmitte der Tageszeit (Welt); fehlt = Legacy-Sonne. Nachts liefert der Host `fx.sun` aus. */
  sunPos?: { x: number; y: number };
  postVisible?: boolean;
  netTop?: number;
  menuBall?: SceneEnv['menuBall'];
  phase: string;
  ball: { x: number; y: number };
  ballR: number;
  blobs: readonly { x: number; y: number }[];
  clouds: readonly Cloud[];
}

// Klick-Effekte in der Szene: Sand staubt, Wasser spritzt – rein kosmetisch
export function sceneFx(st: FxState, rng: Rng, env: SceneFxEnv, wx: number, wy: number, ground: boolean): void {
  const { fx } = env;
  const scale = env.viewScale && Number.isFinite(env.viewScale) && env.viewScale > 0 ? env.viewScale : 1;
  const gimmickPadding = (env.pointerType === 'touch' ? 6 : 3) / scale;
  const near = (x: number, y: number, r: number) => Math.hypot(wx - x, wy - y) < r;
  // Sonne, sichtbarer Netzmast (Erfolg zählt sceneClick), toter Ball / Schildkröte / Fisch: eigene Klickziele – kein Sand-/Wassereffekt darüber
  const hit = hitTestScene(wx, wy, { sunOn: fx.sun, sunPos: env.sunPos, postVisible: env.postVisible, netTop: env.netTop, menuBall: env.menuBall, viewY0: env.viewY0, phase: env.phase, ball: env.ball, ballR: env.ballR, gimmicks: st.gimmicks });
  if (hit) {
    if (hit.target === 'sun') { st.sunFlash = 30; sunDing(); }
    else if (hit.target === 'post') postKnock();
    return;
  }
  // Blobs und Außenpfosten: kein Durchklicken auf Sand/Wasser
  if (env.blobs.some(b => hitTestBlob(wx, wy, b))) return;
  if ((Math.abs(wx) < 8 || Math.abs(wx - W) < 8) && wy > GROUND - 236 && wy < GROUND + 4) return;
  // Wimpel an den Außenpfosten
  for (let i = 0; i < 2; i++) { const px = i ? W : 0; if (wx > px - 6 && wx < px + 36 && wy > GROUND - 236 && wy < GROUND - 204) { st.flagFlapT[i] = 50; flagFlap(); return; } }
  // Gimmicks
  for (const g of fx.gimmicks ? st.gimmicks : []) {
    if (g.done) continue;
    if (g.type === 'castle' && Math.abs(wx - g.x) < 34 + gimmickPadding && wy >= g.y - 40 - gimmickPadding && wy <= g.y + gimmickPadding) { collapseCastle(st, rng, fx.particles, g); return; }
    if ((g.type === 'gulls' || g.type === 'swallows' || g.type === 'heron') && !(g.scare! > 0)) {
      const cx = g.type === 'heron' ? g.x : g.x - (g.n - 1) * (g.type === 'gulls' ? 20 : 9) * g.dir;
      if (near(cx, g.y + 6, g.type === 'gulls' ? 70 : 45)) { g.scare = 60; (g.type === 'gulls' ? gullCry : g.type === 'swallows' ? tweet : heronCroak)(); return; }
    }
    if (g.type === 'hermitCrab' && near(g.x, g.y - 4, 22 + gimmickPadding)) { if (!g.hiding) g.hiding = 1; return; }
    if (g.type === 'starfish' && near(g.x, g.y, 25 + gimmickPadding)) { if (!g.turn) g.turn = 1; return; }
    if (g.type === 'clam' && near(g.x, g.y - 6, 24 + gimmickPadding)) { if (!g.opening) { g.opening = 1; g.pearl = rng.next() < .25; crabClack(); } return; }
    if (g.type === 'octopus' && fx.sea) {
      const { curve, up } = octopusGeometry(g);
      const nearest = nearestCurvePoint(curve, { x: wx, y: wy }, scale);
      if (up > .1 && wy <= g.y + gimmickPadding && nearest.distance <= 9 - nearest.u * 6 + gimmickPadding) {
        if (g.sink === undefined) {
          g.sink = 0;
          spawnSplash(st, rng, fx.particles, g.x, g.y);
          st.ripples.push({ x: g.x, y: g.y, t: 0 });
          splash();
        }
        return;
      }
    }
    if (g.type === 'crab' && near(g.x, g.y, 26)) { g.scare = 90; g.dir = wx < g.x ? 1 : -1; crabClack(); return; }
    if (g.type === 'sail' && near(g.x, g.y - 14, 34)) { bellDing(); return; }
    if (g.type === 'cruise' && Math.abs(wx - g.x) < 95 && wy > g.y - 50 && wy < g.y + 12) { if (!g.sinking) { g.sinking = { elapsed: 0 }; shipHorn(); } return; }
    if (g.type === 'row' && near(g.x, g.y - 4, 30) && !(g.wave! > 0)) { g.wave = 70; whistle(); return; }
    if (g.type === 'seal' && near(g.x + g.dir * 8, g.y - 2, 40) && !g.snort) { g.snort = 40; sealSnort(); return; }
    if (g.type === 'dolphin' && Math.abs(wx - g.x) < 60 && wy > g.y - 70 && wy < g.y + 10) { dolphinSplash(); spawnSplash(st, rng, fx.particles, g.x, 460); return; }
    if (g.type === 'whale' && Math.abs(wx - g.x) < 50 && wy > g.y - 24 && wy < g.y + 12) { whaleBlow(); if (fx.particles) for (let i = 0; i < 12; i++) whaleBlowParticle(st, rng, g.x, g.y); return; }
  }
  // Existing gimmick body targets keep priority over the newly interactive sky strings.
  for (const g of fx.gimmicks ? st.gimmicks : []) {
    if (g.done) continue;
    if (g.type === 'kite') {
      const geometry = kiteGeometry(g, fx.sea);
      const nearest = nearestCurvePoint(g.cut?.curve ?? geometry.string, { x: wx, y: wy }, scale);
      const bounds = env.visibleBounds;
      // Sky strings are painted over by the sea/dune starting at y=440, even inside the viewport.
      const visible = (p: { x: number; y: number }) => p.y < SEA_TOP && (!bounds || (p.x >= bounds.x0 && p.x <= bounds.x1 && p.y >= bounds.y0 && p.y <= bounds.y1));
      if (visible({ x: wx, y: wy }) && visible(nearest.point) && nearest.distance <= (env.pointerType === 'touch' ? 12 : 6) / scale) {
        if (!g.cut) g.cut = { elapsed: 0, curve: geometry.string, u: nearest.u, point: nearest.point, body: geometry.body, angle: geometry.angle, boat: geometry.boat, gap: 6 / scale };
        return;
      }
    }
  }
  if (fx.clouds) {
    const lift = Math.min(0, env.viewY0) * 0.75;
    const c = env.clouds.find(c => Math.abs(wx - c.x) < 120 * c.s && Math.abs(wy - (c.y + lift - 35 * c.s)) < 55 * c.s);
    if (c) { pokeCloud(c); return; }
  }
  if (!ground) return;
  if (wy >= SEA_TOP && wy < SEA_BOTTOM && fx.sea) {
    if (fx.particles) for (let i = 0; i < 14; i++) {
      const a = -Math.PI / 2 + rnd(rng, -0.9, 0.9), sp = rnd(rng, 1.5, 4.5);
      st.particles.push({ x: wx + rnd(rng, -6, 6), y: wy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1, life: rnd(rng, 18, 34), size: rnd(rng, 2, 3.5), sand: true, drop: true, floor: wy + rnd(rng, 0, 3),
                       color: ['#dff6ff', '#ffffff', '#8fd6f2', '#bfe9fb'][Math.floor(rng.next() * 4)] });
    }
    st.ripples.push({ x: wx, y: wy, t: 0 }); st.ripples.push({ x: wx, y: wy, t: -8 });
    splash();
  } else if (wy >= SEA_BOTTOM) {
    if (fx.particles) for (let i = 0; i < 12; i++) {
      const sd = rng.next() < 0.5 ? -1 : 1;
      st.particles.push({ x: wx + sd * rnd(rng, 2, 14), y: wy - rnd(rng, 0, 4), vx: sd * rnd(rng, 0.8, 3.2), vy: -rnd(rng, 1.5, 4.2), life: rnd(rng, 18, 30), size: rnd(rng, 2, 4), sand: true, floor: wy + rnd(rng, 0, 2),
                       color: ['#a9742c', '#c9953f', '#fff1c2', '#8a5a1e'][Math.floor(rng.next() * 4)] });
    }
    sandCrunch();
  }
}
