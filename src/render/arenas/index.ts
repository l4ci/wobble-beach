import type { Arena } from '../../config/arenas';
import { arenaAllows, hasSea } from '../../config/arena-visitors';
import type { Daytime, ThemeWeekId } from '../../config/sky';
import type { FxFlags } from '../../config/types';
import type { FxState } from '../../fx/state';
import { inLayer, type Gimmick } from '../../fx/gimmicks';
import { HEADLAND_FOOT } from '../../fx/sea-depth';
import { drawKiteBoats } from '../gimmicks/kite';
import { farToNear, scaleToDistance } from '../gimmicks/distance';
import { drawCourtBounds, type BackgroundEnv } from '../background';
import { drawShells } from '../shells';
import { artTop } from './height';
import { createIllustration, type CrowdRest } from './illustration';
import { labelFontReady } from './lettering';
import { visitorPainter } from './visitors';
import { WEEK_DECOR } from './week-decor';

/** The decoration of the running week, if it belongs to this arena. */
const decorOf = ({ id, week }: ArenaScene) => { const decor = week && WEEK_DECOR[week]; return decor?.arena === id ? decor : undefined; };

export interface ArenaScene {
  id: Arena;
  owner: FxState;
  identity: number | string;
  reduced: boolean;
  /** The running theme week: it decorates one arena (#2950). */
  week?: ThemeWeekId;
}
type Stage = ReturnType<typeof makeStage>;
const active = new WeakMap<FxState, Stage>();
/** The match whose message bottle was opened. Only the match counts, so a new stage for the same match (resize, setting) keeps it. */
const openedBottle = new WeakMap<FxState, number | string>();
/** The rest of the stadium crowd, kept for the match in the same way. */
const crowds = new WeakMap<FxState, CrowdRest & { identity: number | string }>();
export const activeArena = (owner: FxState) => active.get(owner);
export const forgetArena = (owner: FxState) => active.delete(owner);

function makeStage(ctx: CanvasRenderingContext2D, scene: ArenaScene, env: BackgroundEnv, signature: string, width: number) {
  const { id, owner, identity } = scene;
  const bottle = { spent: () => openedBottle.get(owner) === identity, spend: () => openedBottle.set(owner, identity) };
  let crowd = crowds.get(owner);
  if (crowd?.identity !== identity) crowds.set(owner, crowd = { identity, lastWave: -Infinity });
  const scale = (env.view.x1 - env.view.x0) / 1000;
  const art = createIllustration(ctx, id, env.daytime, { ...env.fx }, width, scale, bottle, artTop(env.view.y0), crowd, decorOf(scene));
  const visitors = visitorPainter(ctx);
  // Only scenery is fitted to the screen. The court, actors, shells and visitor hit boxes stay in world units.
  let left = 0;
  return {
    ctx,
    signature,
    sea: env.fx.sea && hasSea(id),
    sun: () => art.sun && { x: left + art.sun.x * scale, y: art.sun.y },
    tap: (x: number, y: number, ground: boolean) => art.tap((x - left) / scale, y, ground),
    tapExtra: (x: number, y: number, viewScale: number) => art.tapExtra((x - left) / scale, y, viewScale),
    layer(env: BackgroundEnv, sand: boolean, only: (g: Gimmick) => boolean = () => true) {
      const { fx } = env;
      if (!fx.gimmicks) return;
      const gimmicks = farToNear(env.gimmicks).filter(only);
      const sea = fx.sea && hasSea(id);
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      // A distant boat: over the sky with its kite string, under every sea gimmick.
      let boats = !sand && sea;
      const paintBoats = () => {
        if (boats) drawKiteBoats(ctx, gimmicks, true);
        boats = false;
      };
      for (const g of gimmicks) {
        if (inLayer(g, 'sea')) paintBoats();
        if (inLayer(g, 'sand') !== sand || !arenaAllows(id, g.type) || (!sea && inLayer(g, 'sea'))) continue;
        ctx.save();
        if (sand) art.objectShadow(g);
        scaleToDistance(ctx, g);
        visitors(g, sea);
        ctx.restore();
      }
      paintBoats();
      ctx.restore();
    },
    draw(env: BackgroundEnv, reduced: boolean) {
      const { view, frame, fx, flagFlapT, shells } = env;
      left = view.x0;
      const fitted = () => {
        ctx.save();
        ctx.translate(left, 0);
        ctx.scale(scale, 1);
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
      };
      fitted();
      art.paintBack(frame / 60, reduced, view.y0);
      ctx.restore();
      // The sky and sea gimmicks are painted behind the beach and the foreground. In the cove the far ones pass behind the rocks.
      const behindRocks = (g: Gimmick) => id === 'cove' && inLayer(g, 'sea') && g.y < HEADLAND_FOOT;
      this.layer(env, false, behindRocks);
      fitted();
      art.paintHeadlands();
      ctx.restore();
      this.layer(env, false, (g) => !behindRocks(g));
      fitted();
      art.paintFront(view.y1, env.actors, env.extra);
      if (env.sunFlash > 0 && art.sun) {
        ctx.fillStyle = `rgba(255,249,199,${env.sunFlash / 70})`;
        ctx.beginPath();
        const r = art.sun.r + 30 - env.sunFlash;
        ctx.ellipse(art.sun.x, art.sun.y, r / scale, r, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      if (fx.gimmicks && shells && (id === 'beach' || id === 'cove')) {
        for (const s of shells) art.groundCast(s.x, s.y + 2, 7 * s.size, 5 * s.size);
        drawShells(ctx, shells);
      }
      const shadow = fx.shadows ? art.shadow : null;
      if (!env.noBounds) drawCourtBounds(ctx, view, shadow, frame, flagFlapT);
      return shadow;
    },
  };
}

/** Reuse the static sky, water and foreground between ticks. Replacing the entry releases the previous scene. */
export function drawArena(ctx: CanvasRenderingContext2D, scene: ArenaScene, env: BackgroundEnv) {
  const { id, owner, identity, reduced } = scene,
    { fx, daytime } = env;
  const width = ctx.canvas.width > 1250 ? 1500 : 1000;
  // The stadium boards carry lettering in the cached art: when the font arrives late, the art is built once more.
  const lettering = id !== 'stadium' || labelFontReady();
  const signature = [identity, id, daytime, width, env.view.x1 - env.view.x0, artTop(env.view.y0), fx.sea, fx.sun, fx.clouds, fx.shadows, fx.gimmicks, lettering, decorOf(scene) ? scene.week : ''].join('/');
  let stage = active.get(owner);
  if (!stage || stage.ctx !== ctx || stage.signature !== signature) {
    stage = makeStage(ctx, scene, env, signature, width);
    active.set(owner, stage);
  }
  const shadow = stage.draw(env, reduced);
  return { shadow, foreground: () => stage.layer(env, true) };
}

const PICTURE_FX: FxFlags = { gimmicks: true, clouds: true, sun: true, sea: true, shadows: true, particles: false, fps: false, screenShake: false };
/** One still of an arena for the menus (#2815), 5:3. The art is built at the width of the canvas and nothing of it is kept. */
export function paintArenaPicture(canvas: HTMLCanvasElement, id: Arena, daytime: Daytime): void {
  const ctx = canvas.getContext('2d')!;
  ctx.save();
  ctx.scale(canvas.width / 1000, canvas.height / 600);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const art = createIllustration(ctx, id, daytime, PICTURE_FX, canvas.width);
  art.paintBack(0, true, 0);
  art.paintHeadlands();
  art.paintFront(600, []);
  ctx.restore();
}
