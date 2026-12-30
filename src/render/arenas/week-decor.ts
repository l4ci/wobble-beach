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
const rosetteSign = ({ oval, path, dot }: Brushes, dark: boolean) => (): void => {
  const red = dark ? '#c12c3d' : '#ff3d50', white = dark ? '#cfd3e6' : '#ffffff';
  path('M-7 4L-10 17.5L-5.4 15.4L-2 18L1 6Z', red, INK, 1.4); path('M7 4L10 17.5L5.4 15.4L2 18L-1 6Z', red, INK, 1.4);
  oval(0, -3, 13, 13, white, 0, INK, 1.8);
  for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5; dot(Math.cos(a) * 9.8, Math.sin(a) * 9.8 - 3, 2.3, red); }
  oval(0, -3, 6.8, 6.8, dark ? '#dca936' : '#ffd034', 0, INK, 1.6);
};
/** A gold cup on a winner's block; it stands on y = 0. */
const cup = ({ rect, oval, path, line, grad }: Brushes, dark: boolean): void => {
  const gold = dark ? grad(-22, 22, '#d1b871', '#c4912e', '#8a5717') : grad(-22, 22, '#ffe88f', '#ffc42e', '#c9801a'), white = dark ? '#b9c0da' : '#ffffff';
  oval(0, 0, 34, 4, '#2a163055');
  rect(-30, -30, 60, 30, white, 3, INK, 2.5); rect(-30, -30, 60, 8, dark ? '#4a35a0' : '#6a4bd6', 3, INK, 2.5);
  path('M-2.6 -17.5L2.6 -19V-4H-1.6V-13.6L-4.4 -12.6L-5 -15.8Z', dark ? '#4a35a0' : '#6a4bd6');
  path('M-13 -30L-10 -38H10L13 -30Z', dark ? '#5a4326' : '#8a5a2c', INK, 2.2); path('M-5 -38L-3 -52H3L5 -38Z', gold, INK, 2.2);
  for (const s of [1, -1]) { line(INK, 7, 20 * s, -86, 31 * s, -84, 29 * s, -70, 15 * s, -63); line(dark ? '#c4912e' : '#ffc42e', 3, 20 * s, -86, 31 * s, -84, 29 * s, -70, 15 * s, -63); }
  path('M-23 -93H23Q23 -62 8 -53H-8Q-23 -62 -23 -93Z', gold, INK, 2.5); rect(-25, -97, 50, 7, dark ? '#d9b65a' : '#ffe07a', 3, INK, 2.3);
  path('M0 -84L2.7 -77.6L9.6 -77L4.4 -72.4L6 -65.6L0 -69.2L-6 -65.6L-4.4 -72.4L-9.6 -77L-2.7 -77.6Z', white, INK, 1.4);
  line(white, 2.6, -17, -85, -14, -70);
};
const maskSign = ({ path }: Brushes, dark: boolean) => (): void => {
  path('M14 -4L22 -9L21 -2L23 5L14 3Z', dark ? '#c99a2c' : '#ffc62e', INK, 1.4);
  path('M0 -5Q6 -11 14 -8Q18.6 -6 17 1Q14.4 9 7.6 9Q2.4 8.6 0 4Q-2.4 8.6 -7.6 9Q-14.4 9 -17 1Q-18.6 -6 -14 -8Q-6 -11 0 -5Z', dark ? '#dca936' : '#ffd034', INK, 1.8);
  for (const s of [1, -1]) path(`M${3 * s} 1.6Q${6 * s} -5 ${13 * s} -3.8Q${13.6 * s} 4 ${7.4 * s} 5.2Q${3.6 * s} 5 ${3 * s} 1.6Z`, INK);
};
/** A striped changing cabin of the beach with a hero mask over the door; a red cape hangs out of it. It stands on y = 0. */
const cabin = (b: Brushes, dark: boolean): void => {
  const { rect, oval, path, line, local } = b;
  const white = dark ? '#b9c0da' : '#fffaf0', stripe = dark ? '#b88626' : '#ffc62e', red = dark ? '#a62a3a' : '#f0394a';
  oval(0, 0, 34, 4, '#2a163055');
  rect(-27, -78, 54, 78, white, 0, INK, 2.5);
  for (const x of [-25.7, -8, 9.7]) rect(x, -76.7, 9, 75.4, stripe);
  path('M-35 -76L0 -106L35 -76Z', dark ? '#4a35a0' : '#6a4bd6', INK, 2.6);
  rect(-16, -62, 32, 62, dark ? '#2c2f55' : '#3b3f72', [4, 4, 0, 0], INK, 2.3);
  path('M-15 -61H9L4 -1H-15Z', white, INK, 2); line(dark ? '#7f86a8' : '#c9bfa6', 1.8, -9, -57, -10, -4); line(dark ? '#7f86a8' : '#c9bfa6', 1.8, -1, -57, -3, -4);
  path('M6 -46Q15 -44 19 -30Q24 -14 27 -7Q20 -2 14 -6Q8 -1 2 -5Q8 -24 6 -46Z', red, INK, 2.2); line(dark ? '#7c1c2b' : '#b31f33', 1.8, 12, -36, 15, -10);
  oval(0, -28, 2.4, 2.4, dark ? '#dca936' : '#ffd034', 0, INK, 1.4);
  local(0, -86, 0.62, maskSign(b, dark));
};
const watchSign = ({ oval, path, line }: Brushes, dark: boolean) => (): void => {
  const gold = dark ? '#dca936' : '#ffd034';
  oval(0, -15.5, 3, 3, null, 0, INK, 4.4); oval(0, -15.5, 3, 3, null, 0, gold, 2); path('M-3 -14H3V-9H-3Z', gold, INK, 1.3);
  oval(0, 2, 14, 14, gold, 0, INK, 1.8); oval(0, 2, 10.4, 10.4, dark ? '#d6cfbb' : '#fffaf0', 0, INK, 1.2);
  line('#1f4fd8', 2.6, -4, -2, 0, 2, 5, -4);
};
/** An hourglass in a wooden frame, filled with beach sand; it stands on y = 0. */
const hourglass = ({ rect, oval, path, line, grad }: Brushes, dark: boolean): void => {
  const wood = dark ? grad(-28, 28, '#a3683a', '#7c4722', '#53290f') : grad(-28, 28, '#d9924f', '#b0662c', '#7c3f14'), brass = dark ? '#c4912e' : '#ffc93c', sand = dark ? '#cfa257' : '#ffd277';
  oval(0, 2, 33, 4, '#2a163055');
  for (const x of [-22, 22]) { line(INK, 7.6, x, -86, x, -8); line(brass, 3.6, x, -86, x, -8); }
  path('M-16 -86Q-18 -62 -3.4 -49Q-3 -47 -3.4 -45Q-18 -32 -16 -8H16Q18 -32 3.4 -45Q3 -47 3.4 -49Q18 -62 16 -86Z', dark ? '#7fa9c4' : '#d8f5ff', INK, 2.4);
  path('M-14 -69Q-11 -57 -2 -49L-1.4 -44V-24Q-12 -20 -14.4 -9H14.4Q12 -20 1.4 -24V-44L2 -49Q11 -57 14 -69Q0 -65 -14 -69Z', sand);
  line(dark ? '#c6dbe8' : '#ffffff', 2.4, -11.6, -81, -10.6, -71);
  rect(-29, -95, 58, 10, wood, 3, INK, 2.5); rect(-25, -14, 50, 8, wood, 2, INK, 2.5); rect(-31, -8, 62, 10, wood, 3, INK, 2.5);
  for (const x of [-22, 22]) { oval(x, -97, 3.6, 3.6, brass, 0, INK, 1.8); }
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
const FLAG = 0.95, FLAG_BACK = 15 * FLAG, FLAG_CLOTH = 53.3 * FLAG;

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
  // Champions Week in the Stadium: the rosette flag on the left, a gold cup on a winner's block on the right. The bird and the sweeper pass in front of the flag.
  weekChampions: { arena: 'stadium', paint(ctx, dark, sceneScale) {
    const b = brushes(ctx), stand = standing(b, sceneScale);
    stand(outerPlace(-1, FLAG_BACK, FLAG_CLOTH, sceneScale), 472, FLAG, () => weekFlag(b, dark, 1, rosetteSign(b, dark)));
    stand(outerPlace(1, 34, 34, sceneScale), 478, 0.95, () => cup(b, dark));
  } },
  // Superhero Week in the City: the mask flag on the left, a changing cabin with a red cape on the right.
  weekHeroes: { arena: 'city', paint(ctx, dark, sceneScale) {
    const b = brushes(ctx), stand = standing(b, sceneScale);
    stand(outerPlace(-1, FLAG_BACK, FLAG_CLOTH, sceneScale, 76), 472, FLAG, () => weekFlag(b, dark, 1, maskSign(b, dark)));
    stand(outerPlace(1, 39, 39, sceneScale, 929), 476, 1, () => cabin(b, dark));
  } },
  // Time Travel Week at the Beach: the watch flag on the left, an hourglass with beach sand on the right. Both stay below the far islands.
  weekTime: { arena: 'beach', paint(ctx, dark, sceneScale) {
    const b = brushes(ctx), stand = standing(b, sceneScale);
    stand(outerPlace(-1, FLAG_BACK, FLAG_CLOTH, sceneScale, 117), 490, 0.92, () => weekFlag(b, dark, 1, watchSign(b, dark)));
    stand(outerPlace(1, 27, 27, sceneScale, 922), 474, 0.8, () => hourglass(b, dark));
  } },
};
