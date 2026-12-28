import type { Arena } from '../../config/arenas';
import type { ThemeWeekId } from '../../config/sky';
import { brushes } from './brushes';

/** The arena that a theme week decorates (#2950), and what it paints over the finished scenery, in art units (1000 x 600). `dark`: at night. */
export interface WeekDecor { arena: Arena; paint(ctx: CanvasRenderingContext2D, dark: boolean): void }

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

export const WEEK_DECOR: Readonly<Partial<Record<ThemeWeekId, WeekDecor>>> = {
  // Fairy Tale Week in Lantern Lake: two flags hang from the blossom branches, three toadstools stand on the deck at the shore. The lake dragon swims at x 834 to 930.
  weekFairy: { arena: 'lake', paint(ctx, dark) {
    const b = brushes(ctx);
    for (const x of [112, 888]) b.local(x, 118, 1, () => crownFlag(b, dark));
    for (const [x, y, s] of [[24, 478, 1.15], [58, 483, 0.8], [973, 480, 1]]) b.local(x, y, s, () => toadstool(b, dark));
  } },
};
