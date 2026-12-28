import type { ArenaScene, drawArena } from './arenas';
import type { BallDeformation } from '../fx/impact-motion';
import { GROUND, NET_X, W } from '../config/constants';
import { TEAM_W } from '../config/tower';
import { paletteFor } from '../data/colors';
import type { Cloud, Glitter } from '../fx/clouds';
import type { FxState } from '../fx/state';
import type { FxFlags } from '../config/types';
import type { Daytime } from '../data/daytime';
import { drawBackground } from './background';
import type { BallStyle } from './ball-styles';
import { drawBall } from './ball';
import type { MenuBall } from './menu-ball';
import { drawBlob } from './blob';
import { daytimeLook } from './daytime';
import { drawSandGimmicks } from './old-visitors';
import type { HudRules, HudScene } from './hud';
import { drawNet } from './net';
import { drawReactionBubble, type BubbleView } from './reaction-bubble';
import { setViewTransform, type View } from './view';
import type { FaceKind } from '../config/face-kind';
import type { Skin } from './skins/types';
import { isMatchRunning } from '../sim/phase-class';

export interface SceneRules extends HudRules { maxTouches: number }
/** Decor state (fx/state arrays, owned and mutated only by fx/ in the tick; render reads them) plus the static sprites the background needs. */
export interface Decor extends Pick<FxState, 'particles' | 'confetti' | 'puffs' | 'ripples' | 'flagFlapT' | 'sunFlash' | 'gimmicks' | 'actors' | 'shells'>, Partial<Pick<FxState, 'extra'>> {
  clouds: Cloud[]; glitter: Glitter[]; sandTex: HTMLCanvasElement;
}
/** Complete read-only input of one rendered frame; the host assembles it each frame. `rng` is only for per-frame visual flicker (rocket flame, HUD shake), never for spawning state. */
export interface Scene extends HudScene {
  /** Draws the HUD over the court (`drawHudLayer`, game-view chunk #2088); absent: no HUD, as in the menu. */
  drawHud?: (ctx: CanvasRenderingContext2D, scene: Scene) => void;
  rules: SceneRules; fx: FxFlags; decor: Decor; ballStyle: BallStyle; look: { x: number; y: number };
  faces: [FaceKind, FaceKind]; skins: [Skin, Skin];
  /** Time of day of the set (noon in the menu). */
  daytime: Daytime;
  arena?: ArenaScene & { draw: typeof drawArena };
  /** Local colour effects; disabled by Purist mode, including during replay. */
  colorEffects?: boolean;
  menuBall?: MenuBall;
  /** Lobby home (#1126): the wobble stands alone in the middle of the beach. */
  lobby?: boolean;
  /** The menus and the wardrobe: a beach without the net pole. */
  noNet?: boolean;
  /** Behind a panel: neither wobble nor ball. */
  noFigures?: boolean;
  /** Behind every menu panel and in the wardrobe: no flag poles and no shade beside the court. */
  noBounds?: boolean;
  /** The view the arena is painted in when it is not `view`: the wardrobe camera is closer than its scenery. */
  backdrop?: View;
  /** Ball-trail opacity 0..1 (speed-driven, smoothed by the host). */
  trailIntensity: number;
  ballDeformation?: BallDeformation;
  /** Blended loose-piece angles per side (#2302), stepped by the host on the match tick. */
  swing?: readonly [{ a: number; b: number }, { a: number; b: number }];
  /** Canvas court offset in CSS pixels; HUD and HTML overlays stay fixed. */
  impactShake?: { x: number; y: number };
  /** Two against two (#3000): the court is wider and drawn smaller, and places 2 and 3 have their own looks. */
  team?: { skins: readonly [Skin, Skin]; faces: readonly [FaceKind, FaceKind] };
  /** Emoji reaction bubble per side, drawn above the blob. */
  reactions?: readonly [BubbleView | null, BubbleView | null];
  /** Attract match behind onboarding (#1240): the scene runs without its HUD (no score, set markers or names). */
  attract?: boolean;
  /** Unzoomed fit for the HUD (`render/view.hudView`); absent or equal to `view` draws the HUD in `view` as before. */
  hudView?: View;
  /** Dark veil 0..1 over the whole canvas; the home scene fades in from it after the attract match (#1240). */
  veil?: number;
}

export function drawFrame(ctx: CanvasRenderingContext2D, scene: Scene): void {
  const { view, match, rules, fx, decor } = scene;
  const { ball, blobs, trail } = match;
  const { particles, confetti, puffs, ripples } = decor;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  setViewTransform(ctx, view);
  ctx.save();
  const background = { view, fx, noBounds: scene.noBounds, frame: match.frame, sunFlash: decor.sunFlash, flagFlapT: decor.flagFlapT, clouds: decor.clouds, glitter: decor.glitter, gimmicks: decor.gimmicks, actors: decor.actors, extra: decor.extra, shells: decor.shells?.items, sandTex: decor.sandTex, rng: scene.rng, daytime: scene.daytime };
  const { backdrop } = scene;
  const inBackdrop = <T,>(paint: () => T): T => {
    if (!backdrop) return paint();
    ctx.save(); setViewTransform(ctx, backdrop);
    try { return paint(); } finally { ctx.restore(); }
  };
  const arena = inBackdrop(() => scene.arena?.draw(ctx, scene.arena, backdrop ? { ...background, view: backdrop } : background));
  if (!arena) drawBackground(ctx, background);
  // Keep the full-bleed background covered; only court objects move under the fixed sky and HUD.
  if (scene.impactShake) ctx.translate(scene.impactShake.x / view.s, scene.impactShake.y / view.s);
  const shadow = arena ? arena.shadow : fx.shadows ? daytimeLook(scene.daytime).shadow : null;
  // A dead ball rolling on the ground passes behind the net post, so the post is drawn over it again later
  const ballBehind = (match.phase === 'point' || match.phase === 'setend' || match.phase === 'over') && ball.grounded;
  const { team } = scene;
  const wideCourt = (): void => { const k = W / TEAM_W; ctx.save(); ctx.translate(0, GROUND * (1 - k)); ctx.scale(k, k); };   // the sand stays where it is
  if (team) wideCourt();
  const net = (post: boolean): void => {
    if (team) { ctx.save(); ctx.translate(TEAM_W / 2 - NET_X, 0); }
    drawNet(ctx, shadow, post, rules.netTop);
    if (team) ctx.restore();
  };
  if (!scene.noNet) net(false);
  for (const p of particles) if (!p.sand) { ctx.globalAlpha = Math.min(1, p.life / 20); ctx.fillStyle = p.color; const d = 4 * (p.scale ?? 1); const dot = () => ctx.fillRect(p.x - d / 2, p.y - d / 2, d, d); if (p.scenery) inBackdrop(dot); else dot(); }
  ctx.globalAlpha = 1;
  const menuScene = match.phase === 'menu';
  const sizeOf = (i: 0 | 1) => (rules.blobK ?? 1) * (rules.run?.size[i] ?? 1);
  const blobEnv = (i: 0 | 1) => ({ shadow, frame: match.frame, phase: match.phase, ball, look: scene.look,
    colorEffects: scene.colorEffects, size: sizeOf(i), palette: paletteFor(blobs[i].color), skin: scene.skins[i], face: scene.faces[i], swing: scene.swing?.[i] });
  if (!scene.noFigures) drawBlob(ctx, blobs[0], 0, blobEnv(0));
  if (!menuScene && !scene.noFigures) drawBlob(ctx, blobs[1], 1, blobEnv(1));
  if (team && !menuScene) for (const m of [0, 1] as const) {
    const b = blobs[m + 2];
    if (b) drawBlob(ctx, b, m, { ...blobEnv(m), palette: paletteFor(b.color), skin: team.skins[m], face: team.faces[m], swing: undefined });
  }
  // Touch indicator below each figure (follows the blob)
  if (isMatchRunning(match.phase)) {
    for (let p = 0; p < (team ? blobs.length : 2); p++) {
      const s2 = (p & 1) as 0 | 1, b = blobs[p]!, limit = rules.maxTouches + (rules.run?.touches[s2] ?? 0);
      for (let i = 0; i < limit && limit <= 5; i++) {
        const x = b.x - 7 * (limit - 1) + i * 14, y = GROUND + 16;
        const on = i < match.touches[s2];
        ctx.fillStyle = on ? (match.touches[s2] >= limit ? '#ff3b3b' : '#fff') : 'rgba(255,255,255,.35)';
        ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      if (b.cos.cool) {   // playtest moves (#2982): the spike comes back; a ring fills beside the dots, on the side of the net
        const x = b.x + (s2 === 0 ? 1 : -1) * 42, y = GROUND + 21, ring = (color: string, width: number, share: number): void => {
          ctx.strokeStyle = color; ctx.lineWidth = width;
          ctx.beginPath(); ctx.arc(x, y, 13.3, -Math.PI / 2, -Math.PI / 2 + share * Math.PI * 2); ctx.stroke();
        };
        ctx.lineCap = 'butt';
        ring('rgba(29,35,64,.75)', 12, 1); ring('#ffd21f', 6.7, 1 - b.cos.cool);
      }
    }
  }
  if (!menuScene && scene.reactions) for (const i of [0, 1] as const) { const b = scene.reactions[i]; if (b) drawReactionBubble(ctx, blobs[i], b, sizeOf(i), view); }
  // Motion trail: opacity follows the ball speed (smoothed by the host); the trail ends at the drawn ball
  if (fx.particles && scene.trailIntensity > 0.005 && trail.length > 2) {
    for (let i = 0; i < trail.length; i++) {
      const f = i / trail.length;
      ctx.globalAlpha = 0.28 * f * scene.trailIntensity; ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(trail[i].x, trail[i].y, rules.ballR * (0.45 + 0.5 * f), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  if (!menuScene && !scene.noFigures) drawBall(ctx, ball, rules.ballR, shadow, scene.ballStyle, GROUND, scene.ballDeformation);
  else if (scene.menuBall) {
    const prop = scene.menuBall;
    ctx.save();
    if (prop.transform) {
      const { s, ox, oy } = prop.transform;
      ctx.setTransform(view.dpr * s, 0, 0, view.dpr * s, ox * view.dpr, oy * view.dpr);
    }
    drawBall(ctx, prop.ball, prop.radius, shadow, prop.style, prop.ground);
    ctx.restore();
  }
  if (ballBehind && !scene.noNet) net(true);
  if (team) ctx.restore();   // confetti falls over the whole view
  for (const c of confetti) {
    ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.rot); ctx.globalAlpha = Math.min(1, c.life / 40);
    ctx.fillStyle = c.color; ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h); ctx.restore();
  }
  if (team) wideCourt();
  // Dust cloud & sand grains in front of the figures
  for (const q of puffs) {
    const p = q.t / 24;
    ctx.fillStyle = `rgba(222,190,120,${0.45 * (1 - p)})`;
    for (const sd of [-1, 1]) { ctx.beginPath(); ctx.ellipse(q.x + sd * (18 + p * 30), GROUND - 4 - p * 10, 12 + p * 16, 6 + p * 8, 0, 0, Math.PI * 2); ctx.fill(); }
  }
  for (const r of ripples) {
    if (r.t < 0) continue;
    const q = r.t / 40, k = r.scale ?? 1;
    ctx.strokeStyle = `rgba(255,255,255,${0.7 * (1 - q)})`; ctx.lineWidth = 1.5;
    const ring = () => { ctx.beginPath(); ctx.ellipse(r.x, r.y, (4 + q * 42) * k, (1.5 + q * 9) * k, 0, 0, Math.PI * 2); ctx.stroke(); };
    if (r.scenery) inBackdrop(ring); else ring();
  }
  for (const p of particles) if (p.sand) { ctx.globalAlpha = Math.min(1, p.life / 12); ctx.fillStyle = p.color; ctx.fillRect(p.x - p.size! / 2, p.y - p.size! / 2, p.size!, p.size!); }
  ctx.globalAlpha = 1;
  if (team) ctx.restore();
  if (arena) inBackdrop(arena.foreground);
  else drawSandGimmicks(ctx, decor.gimmicks, { frame: match.frame, enabled: fx.gimmicks });
  ctx.restore();
  if (!scene.attract) scene.drawHud?.(ctx, scene);
  if (scene.veil) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = `rgba(8,16,32,${Math.min(1, scene.veil)})`; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }
}
