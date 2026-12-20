import { inLayer, type LayerType } from '../../fx/gimmicks';
import type { Gimmick, GimmickLayer, GimmickOf } from '../../fx/gimmicks/types';
import type { Rng } from '../../sim/rng';
import { drawBats } from './bats';
import { drawBunny } from './bunny';
import { drawClam } from './clam';
import { drawStarfish } from './starfish';
import { drawHermitCrab } from './hermitCrab';
import { drawCastle } from './castle';
import { drawOctopus } from './octopus';
import { drawJellyfish } from './jellyfish';
import { drawCrab } from './crab';
import { drawCruise } from './cruise';
import { drawDolphin } from './dolphin';
import { drawFireflies } from './fireflies';
import { drawFireworks } from './fireworks';
import { drawFish } from './fish';
import { drawGulls } from './gulls';
import { drawHeartBirds } from './heartBirds';
import { drawHedgehog } from './hedgehog';
import { drawHeron } from './heron';
import { drawMeteor } from './meteor';
import { drawPlane } from './plane';
import { drawPumpkins } from './pumpkins';
import { drawRainbow } from './rainbow';
import { drawRocket } from './rocket';
import { drawRow } from './row';
import { drawSail } from './sail';
import { drawSanta } from './santa';
import { drawSatellite } from './satellite';
import { drawSeal } from './seal';
import { drawSnowman } from './snowman';
import { drawSwallows } from './swallows';
import { drawTurtle } from './turtle';
import { drawUfo } from './ufo';
import { drawWhale } from './whale';
import { drawWorm } from './worm';
import { drawKite, drawKiteBoats } from './kite';
import { scaleToDistance } from './distance';
import type { SandEnv, SeaEnv, SkyEnv } from './types';

export { drawKiteBoats };
export type { SandEnv, SeaEnv, SkyEnv };

/** One draw function per kind of a layer; the mapped type makes a missing kind a compile error. */
type Draws<L extends GimmickLayer, E> = { [K in LayerType<L>]: (ctx: CanvasRenderingContext2D, g: GimmickOf<K>, env: E) => void };

/** The draw for a gimmick of the layer (TS cannot correlate the union with its table row). */
function drawOf<L extends GimmickLayer, E>(table: Draws<L, E>, g: GimmickOf<LayerType<L>>): (ctx: CanvasRenderingContext2D, g: GimmickOf<LayerType<L>>, env: E) => void {
  return table[g.type as LayerType<L>] as unknown as ReturnType<typeof drawOf<L, E>>;
}

const SKY: Draws<'sky', SkyEnv> = {
  fireworks: drawFireworks,
  heartBirds: drawHeartBirds,
  rainbow: drawRainbow,
  fireflies: drawFireflies,
  santa: drawSanta,
  gulls: drawGulls,
  swallows: drawSwallows,
  heron: drawHeron,
  plane: drawPlane,
  ufo: drawUfo,
  rocket: drawRocket,
  satellite: drawSatellite,
  kite: drawKite,
  meteor: drawMeteor,
  bats: drawBats,
};

const SEA: Draws<'sea', SeaEnv> = {
  cruise: drawCruise,
  whale: drawWhale,
  dolphin: drawDolphin,
  sail: drawSail,
  row: drawRow,
  fish: drawFish,
  jellyfish: drawJellyfish,
  octopus: drawOctopus,
};

const SAND: Draws<'sand', SandEnv> = {
  partyCrab: drawCrab,
  crab: drawCrab,
  turtle: drawTurtle,
  hedgehog: drawHedgehog,
  bunny: drawBunny,
  snowman: drawSnowman,
  pumpkins: drawPumpkins,
  castle: drawCastle,
  clam: drawClam,
  starfish: drawStarfish,
  hermitCrab: drawHermitCrab,
  seal: drawSeal,
  worm: drawWorm,
};

export function drawSkyGimmicks(ctx: CanvasRenderingContext2D, gimmicks: Gimmick[], dark: string, rng: Rng, sea: boolean): void {
  const env: SkyEnv = { dark, rng, sea };
  for (const g of gimmicks) {
    if (!inLayer(g, 'sky')) continue;
    ctx.save();
    drawOf(SKY, g)(ctx, g, env);
    ctx.restore();
  }
}
export function drawSeaGimmicks(ctx: CanvasRenderingContext2D, gimmicks: Gimmick[], far: boolean): void {
  const env: SeaEnv = { far };
  for (const g of gimmicks) {
    if (!inLayer(g, 'sea')) continue;
    ctx.save();
    scaleToDistance(ctx, g);
    drawOf(SEA, g)(ctx, g, env);
    ctx.restore();
  }
}
/** The sand draws save and restore themselves. */
export function drawSandGimmicks(ctx: CanvasRenderingContext2D, gimmicks: Gimmick[], env: SandEnv): void {
  if (env.enabled === false) return;
  for (const g of gimmicks) {
    if (!inLayer(g, 'sand')) continue;
    drawOf(SAND, g)(ctx, g, env);
  }
}
