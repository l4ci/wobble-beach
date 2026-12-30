import type { Arena } from '../../config/arenas';
import type { ThemeWeekId } from '../../config/sky';
import { brushes } from './brushes';
import { flowerX } from './extras';

/** The arena that a theme week decorates (#2950), and what it paints over the finished scenery, in art units (1000 x 600). `dark`: at night. `sceneScale`: the art's stretch to the screen width. */
export interface WeekDecor { arena: Arena; paint(ctx: CanvasRenderingContext2D, dark: boolean, sceneScale: number): void }

type Brushes = ReturnType<typeof brushes>;

/** A cloth flag on a cord, green with a gold crown: the colours of the ball of the week. */
const crownFlag = ({ rect, path, dot, line }: Brushes, dark: boolean): void => {
  const ink = '#28384b', gold = dark ? '#d9a63a' : '#ffd034';
  line(ink, 2, -14, 0, 0, -34, 14, 0);
  path('M-17 0H17V74L0 62L-17 74Z', dark ? '#23683c' : '#38a852', ink, 2.5);
  path('M-12 5H12V64L0 55.5L-12 64Z', null, gold, 1.5);
  path('M-9.5 36L-10.5 20L-5 26.5L0 16L5 26.5L10.5 20L9.5 36Z', gold, ink, 1.5);
  for (const x of [-10.5, 0, 10.5]) dot(x, x ? 19 : 15, 1.7, gold);
  rect(-21, -3, 42, 6, '#8a4b2f', 3, ink, 2);
};
/** A red toadstool; it stands on y = 0. */
const toadstool = ({ path, oval }: Brushes, dark: boolean): void => {
  const ink = '#28384b', white = dark ? '#cfc6d8' : '#fff6e6';
  oval(1, 0, 15, 3, '#2a163055');
  path('M-5 -17Q-4 -7 -7 -1Q0 2.5 7 -1Q4 -7 5 -17Z', white, ink, 2);
  path('M-18 -15Q-17 -36 0 -36Q17 -36 18 -15Q0 -9 -18 -15Z', dark ? '#a32b3a' : '#e8433f', ink, 2);
  for (const [x, y, r] of [[-9, -20, 2.8], [0, -29, 3.4], [9.5, -21, 3], [1, -17, 2]]) oval(x, y, r, r * 0.8, white);
};

const INK = '#1d2340';
/** The violet flag of a theme week on its light mast; it stands on y = 0. `dir` 1: the cloth flies to the right. The sign has its middle at 0/0. */
const weekFlag = ({ oval, path, line, local }: Brushes, dark: boolean, dir: 1 | -1, sign: () => void): void => {
  oval(0, 0, 15, 3, '#2a163055');
  path('M-8 1Q0-7 8 1Z', dark ? '#6f6aa3' : '#8f8abb', INK, 2);
  line(INK, 6.5, 0, -1, 0, -104); line(dark ? '#b3bad0' : '#dfe6f5', 3, 0, -1, 0, -104);
  path(dir > 0 ? 'M0 -102L52 -102L52 -60Q39 -55 26 -60Q13 -65 0 -60Z' : 'M0 -102L-52 -102L-52 -60Q-39 -55 -26 -60Q-13 -65 0 -60Z', dark ? '#4a35a0' : '#6a4bd6', INK, 2.5);
  local(27 * dir, -81.5, 1, sign);
  oval(0, -106, 4, 4, dark ? '#dca936' : '#ffd034', 0, INK, 2);
};
const cometSign = ({ oval, path }: Brushes, dark: boolean) => (): void => {
  path('M-19 -11.5Q-5 -9.5 5 1.5L0 10.5Q-10 -1.5 -19 -2.5Q-13 -5.5 -19 -11.5Z', dark ? '#7fc3dd' : '#8fe9ff');
  oval(7, 7.5, 7.5, 7.5, dark ? '#dca936' : '#ffd034', 0, INK, 1.6); oval(5.5, 6, 3, 3, dark ? '#e6dcae' : '#fff6c8');
};
/** A brass telescope on three legs that looks up to the left; it stands on y = 0. */
const telescope = ({ local, rect, oval, line, grad }: Brushes, dark: boolean): void => {
  const ink = '#1d2340', light = dark ? '#b3bad0' : '#dfe6f5';
  const brass = dark ? grad(-11, 11, '#d1b871', '#be8b30', '#8a5717') : grad(-11, 11, '#ffe08a', '#e8a93a', '#a86a1c');
  oval(0, 0, 25, 3.5, '#2a163055');
  for (const [col, w] of [[ink, 7], [dark ? '#975f30' : '#b8743a', 3.4]] as const) for (const x of [-22, 22, 0]) line(col, w, 0, -46, x, -1);
  local(0, -51, 1, () => {
    rect(-48, -11, 58, 22, brass, 3, ink, 2.5); rect(-57, -14, 13, 28, dark ? '#573daf' : '#6a4bd6', 3, ink, 2.5);
    rect(10, -8, 20, 16, brass, 2, ink, 2.5); rect(29, -5, 9, 10, ink, 2);
    line(dark ? '#d1caa4' : '#fff6c8', 2.4, -38, -6, 4, -6);
  }, 70 * Math.PI / 180);
  oval(0, -46, 5, 5, light, 0, ink, 2);
};

/**
 * Where the flag and the telescope stand, in world units (the court is 0 to 800). The flag poles keep their place in the world and the scenery
 * follows the screen, so a fixed place in the art meets a pole on some screen. `beside` is the room between a pole and the screen edge.
 * The telescope keeps to the edge and needs 63 units. Between the upright screens, which show no pole, and 1.55:1 it stays away.
 */
function moonPlaces(sceneScale: number): { flag: number; telescope?: number } {
  const beside = Math.max(0, 500 * sceneScale - 400), foot = flowerX(sceneScale) * sceneScale + 46;
  return { flag: foot + 62 <= beside ? foot - beside : Math.max(24, foot - beside), ...(beside < 0.5 || beside >= 63) && { telescope: 775 + beside } };
}

const portholeSign = ({ oval, path, dot }: Brushes, dark: boolean) => (): void => {
  oval(0, 0, 15.5, 15.5, dark ? '#dca936' : '#ffd034', 0, INK, 1.8); oval(0, 0, 10.8, 10.8, dark ? '#1c79ad' : '#2fb0e6', 0, INK, 1.6);
  path('M-3 0L-8.4 -4.4L-8.4 4.4Z M-4.6 0Q-1 -5.4 3.4 -4.8Q8 -3.4 8.2 0Q8 3.6 3.4 5Q-1 5.4 -4.6 0Z', dark ? '#e0c23c' : '#ffe03d', INK, 1.3);
  dot(4.6, -1, 1.2, INK);
};
/** An old iron anchor that leans with its ring to the left; it stands on y = 0. A starfish sits at its foot. */
const anchor = ({ local, oval, path, line }: Brushes, dark: boolean): void => {
  const iron = dark ? '#5b6a93' : '#7f93c4', light = dark ? '#8c9ac0' : '#c3d0ee', rope = dark ? '#b08a4c' : '#eec27a';
  oval(0, 0, 31, 4, '#2a163055');
  local(0, -5, 1, () => {
    for (const [col, w] of [[INK, 11.5], [iron, 7]] as const) { line(col, w, 0, -52, 0, -2); line(col, w - 1, -14, -44, 14, -44); }
    path('M-29 -22L-31 -7Q-20 5 0 6Q20 5 31 -7L29 -22L18 -13L23 -10Q14 -4 0 -4Q-14 -4 -23 -10L-18 -13Z', iron, INK, 2.4);
    oval(0, -60, 7, 7, null, 0, INK, 8.4); oval(0, -60, 7, 7, null, 0, iron, 4.2);
    line(light, 2, -1.6, -50, -1.6, -10);
    for (const [col, w] of [[INK, 5.8], [rope, 3]] as const) path('M-6 -62C-24 -64 -30 -48 -22 -38S-30 -20 -40 -12', null, col, w);
  }, -0.2);
  local(24, 14.5, 0.7, () => path('M0 -15L3.6 -5.6L13.6 -5L5.8 1.4L8.4 11L0 5.6L-8.4 11L-5.8 1.4L-13.6 -5L-3.6 -5.6Z', dark ? '#c4553c' : '#ff7a4d', INK, 2.2));
};
/** Room between a figure and a flag pole or a fixed object of the arena, and between it and the screen edge, in world units. */
const GAP = 8, EDGE = 6;
/**
 * World x of the outermost free place for a figure on one side (-1 left, 1 right). It reaches `out` to the screen edge and `inward` to the net.
 * `object`: how far in the fixed object at that edge comes, in art units. An upright screen shows no pole; it stands at 0 and 800, 4 units to each side.
 */
function outerPlace(side: -1 | 1, out: number, inward: number, sceneScale: number, object?: number): number {
  const half = 500 * sceneScale;
  let limit = Math.min(half - EDGE, object === undefined ? Infinity : Math.abs(object - 500) * sceneScale - GAP);
  if (half > 400.5 && limit > 396 - GAP && limit - out - inward < 404 + GAP) limit = 396 - GAP;
  return 400 + side * (limit - out);
}
/** Draws a figure on its foot at a world x, without the stretch of the scenery. */
const standing = (b: Brushes, sceneScale: number) => (x: number, y: number, s: number, draw: () => void): void => b.local((x - 400) / sceneScale + 500, y, s / sceneScale, draw, 0, s);
/** The size of the week flag, and how far it reaches from its mast: the foot to the back, the cloth to the front. */
const FLAG = 0.95, FLAG_BACK = 15 * FLAG;

export const WEEK_DECOR: Readonly<Partial<Record<ThemeWeekId, WeekDecor>>> = {
  // Fairy Tale Week in Lantern Lake: two flags hang from the blossom branches, three toadstools stand on the deck at the shore. The lake dragon swims at x 834 to 930.
  weekFairy: { arena: 'lake', paint(ctx, dark) {
    const b = brushes(ctx);
    for (const x of [112, 888]) b.local(x, 118, 1, () => crownFlag(b, dark));
    for (const [x, y, s] of [[24, 478, 1.15], [58, 483, 0.8], [973, 480, 1]]) b.local(x, y, s, () => toadstool(b, dark));
  } },
  // Space Week in Moon Base: a comet flag beside the glass flower, a telescope at the right edge. No rocket and no comet in the sky: both fly past as visitors.
  weekSpace: { arena: 'moon', paint(ctx, dark, sceneScale) {
    const b = brushes(ctx), places = moonPlaces(sceneScale), stand = standing(b, sceneScale);
    stand(places.flag, 463, 0.95, () => weekFlag(b, dark, 1, cometSign(b, dark)));
    if (places.telescope !== undefined) stand(places.telescope, 464, 0.75, () => telescope(b, dark));
  } },
  // Ocean Week in Coral Cove: the porthole flag with an anchor at its foot, on the right. The left side belongs to the palm and the lighthouse keeper.
  weekOcean: { arena: 'cove', paint(ctx, dark, sceneScale) {
    const b = brushes(ctx), stand = standing(b, sceneScale), x = outerPlace(1, FLAG_BACK, 67, sceneScale, 917);
    stand(x, 463, FLAG, () => weekFlag(b, dark, -1, portholeSign(b, dark)));
    stand(x - 34, 467, 0.74, () => anchor(b, dark));
  } },
};
