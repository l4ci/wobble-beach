import type { Msg } from '../../types';

/** The board that asks for the ranked mode (#2926); part of the late texts (`late.ts`). */
export const deRanked = {
  'screens.ranked.lead': 'Jede Art hat ihre eigene Bestenliste.',
  'screens.ranked.normal': 'Normales Tempo',
  'screens.ranked.faster': '{percent} % schneller',
  'screens.ranked.points': 'bis {points} Punkte',
  'screens.ranked.last': 'Zuletzt gespielt',
} satisfies Record<string, Msg>;
