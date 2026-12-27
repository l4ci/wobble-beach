import type { Msg } from '../../types';

/** The board that asks for the ranked mode (#2926); part of the late texts (`late.ts`). */
export const frRanked = {
  'screens.ranked.lead': 'Chaque mode a son propre classement.',
  'screens.ranked.normal': 'Vitesse normale',
  'screens.ranked.faster': '{percent} % plus rapide',
  'screens.ranked.points': 'en {points} points',
  'screens.ranked.last': 'Dernier joué',
} satisfies Record<string, Msg>;
