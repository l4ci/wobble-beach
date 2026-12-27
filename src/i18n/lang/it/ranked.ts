import type { Msg } from '../../types';

/** The board that asks for the ranked mode (#2926); part of the late texts (`late.ts`). */
export const itRanked = {
  'screens.ranked.lead': 'Ogni modalità ha la sua classifica.',
  'screens.ranked.normal': 'Velocità normale',
  'screens.ranked.faster': '{percent}% più veloce',
  'screens.ranked.points': 'a {points} punti',
  'screens.ranked.last': 'Ultima giocata',
} satisfies Record<string, Msg>;
