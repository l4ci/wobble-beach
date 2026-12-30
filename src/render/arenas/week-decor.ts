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

/** A violet flag with a gold comet on a light mast; it stands on y = 0, and the cloth flies to the right. */
const cometFlag = ({ oval, path, line }: Brushes, dark: boolean): void => {
  const ink = '#1d2340', gold = dark ? '#dca936' : '#ffd034';
  oval(0, 0, 15, 3, '#2a163055');
  path('M-8 1Q0 -7 8 1Z', dark ? '#6f6aa3' : '#8f8abb', ink, 2);
  line(ink, 6.5, 0, -1, 0, -104); line(dark ? '#b3bad0' : '#dfe6f5', 3, 0, -1, 0, -104);
  path('M0 -102L52 -102L52 -60Q39 -55 26 -60Q13 -65 0 -60Z', dark ? '#4a35a0' : '#6a4bd6', ink, 2.5);
  path('M8 -93Q22 -91 32 -80L27 -71Q17 -83 8 -84Q14 -87 8 -93Z', dark ? '#7fc3dd' : '#8fe9ff');
  oval(34, -74, 7.5, 7.5, gold, 0, ink, 1.6); oval(32.5, -75.5, 3, 3, dark ? '#e6dcae' : '#fff6c8');
  oval(0, -106, 4, 4, gold, 0, ink, 2);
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

export const WEEK_DECOR: Readonly<Partial<Record<ThemeWeekId, WeekDecor>>> = {
  // Fairy Tale Week in Lantern Lake: two flags hang from the blossom branches, three toadstools stand on the deck at the shore. The lake dragon swims at x 834 to 930.
  weekFairy: { arena: 'lake', paint(ctx, dark) {
    const b = brushes(ctx);
    for (const x of [112, 888]) b.local(x, 118, 1, () => crownFlag(b, dark));
    for (const [x, y, s] of [[24, 478, 1.15], [58, 483, 0.8], [973, 480, 1]]) b.local(x, y, s, () => toadstool(b, dark));
  } },
  // Space Week in Moon Base: a comet flag beside the glass flower, a telescope at the right edge. No rocket and no comet in the sky: both fly past as visitors.
  weekSpace: { arena: 'moon', paint(ctx, dark, sceneScale) {
    const b = brushes(ctx), places = moonPlaces(sceneScale);
    const stand = (x: number, y: number, s: number, draw: () => void): void => b.local((x - 400) / sceneScale + 500, y, s / sceneScale, draw, 0, s);
    stand(places.flag, 463, 0.95, () => cometFlag(b, dark));
    if (places.telescope !== undefined) stand(places.telescope, 464, 0.75, () => telescope(b, dark));
  } },
};
