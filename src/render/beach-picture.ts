import { drawBeach, globe, robot, trophy, type BeachLayout, type BeachSky, type Ctx } from './beach';
import { SCENE_PROPS } from './beach-props';

/**
 * The backdrops of `ui/components/beach-picture.ts`. Each is painted once around x = 0 and CSS crops it with `object-fit: cover`,
 * so what tells the picture apart stays near the middle. A new shape is one more row in `FRAMES`.
 */
export type BeachFrame = 'wide' | 'band' | 'tile' | 'stage' | 'card' | 'scene';
/** What stands in the middle of a picture without a player, or beside the wobble of an empty state. */
export type BeachMotif = 'botEasy' | 'botMedium' | 'botHard' | 'globe' | 'trophy' | keyof typeof SCENE_PROPS;

const FRAMES: Readonly<Record<BeachFrame, BeachLayout>> = {
  // Beside or above a figure: palms at both ends, the sky between them stays free for text.
  wide: { width: 720, height: 180, sand: 142, clouds: [[-30, 28, 1.2], [110, 18, 0.8], [240, 36, 1.3], [-320, 30, 0.9]], palms: [[330, 154, -1, 1.35], [-340, 152, 1, 1.1]] },
  // `wide` without the palms, for a flat strip that would cut their trunks (#3260).
  band: { width: 720, height: 180, sand: 142, clouds: [[-30, 28, 1.2], [110, 18, 0.8], [240, 36, 1.3], [-320, 30, 0.9]], palms: [] },
  // Wider than any tile, so the height sets the scale and a motif is never cropped.
  tile: { width: 420, height: 70, sand: 52, clouds: [[-58, 16, 0.8], [58, 20, 0.7], [-150, 20, 0.7], [150, 15, 0.8]], palms: [] },
  // Behind the podium: about square, with a palm at each edge and the sand under the steps.
  stage: { width: 300, height: 300, sand: 236, clouds: [[-100, 40, 1.2], [10, 24, 0.9], [100, 60, 1.3], [-60, 100, 0.8]], palms: [[-142, 246, 1, 1.3], [142, 246, -1, 1.2]] },
  // A replay card (#2883): a wobble at each side, the score between them.
  card: { width: 420, height: 100, sand: 76, clouds: [[-136, 20, 1], [-60, 11, 0.6], [75, 14, 0.7], [142, 26, 0.95]], palms: [] },
  // An empty state (#3253): the wobble left of the middle, its prop right of it.
  scene: { width: 480, height: 170, sand: 124, clouds: [[-108, 26, 1.2], [112, 38, 0.8]], palms: [] },
};
/** Canvas pixels per unit: about two per CSS pixel at the size the screens show. */
const PIXELS = 2.4;

/** The eyes tell the level: green, yellow, red. */
const bot = (lamp: string) => (c: Ctx): void => robot(c, { x: 0, foot: 63, size: 0.44, side: 1, lamp });
const MOTIFS: Readonly<Record<BeachMotif, (c: Ctx) => void>> = {
  botEasy: bot('#4be08a'), botMedium: bot('#ffd84a'), botHard: bot('#ff5a4d'),
  globe: c => globe(c, 34, 25),
  trophy: c => trophy(c, 0, 61, 0.82),
  ...SCENE_PROPS,
};

export function drawBeachPicture(canvas: HTMLCanvasElement, frame: BeachFrame, sky: BeachSky, motif?: BeachMotif): void {
  const layout = FRAMES[frame];
  canvas.width = Math.round(layout.width * PIXELS); canvas.height = Math.round(layout.height * PIXELS);
  const c = canvas.getContext('2d');
  if (!c) return;
  c.setTransform(PIXELS, 0, 0, PIXELS, canvas.width / 2, 0);
  drawBeach(c, sky, layout);
  if (motif) MOTIFS[motif](c);
}
