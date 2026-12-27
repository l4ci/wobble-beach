import type { Msg } from '../../types';

/** The board that asks for the ranked mode (#2926); part of the late texts (`late.ts`). */
export const daRanked = {
  'screens.ranked.lead': 'Hver type har sin egen rangliste.',
  'screens.ranked.normal': 'Normalt tempo',
  'screens.ranked.faster': '{percent} % hurtigere',
  'screens.ranked.points': 'til {points} point',
  'screens.ranked.last': 'Sidst spillet',
} satisfies Record<string, Msg>;
