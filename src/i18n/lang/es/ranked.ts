import type { Msg } from '../../types';

/** The board that asks for the ranked mode (#2926); part of the late texts (`late.ts`). */
export const esRanked = {
  'screens.ranked.lead': 'Cada modo tiene su propia clasificación.',
  'screens.ranked.normal': 'Velocidad normal',
  'screens.ranked.faster': '{percent} % más rápido',
  'screens.ranked.points': 'a {points} puntos',
  'screens.ranked.last': 'Último jugado',
} satisfies Record<string, Msg>;
