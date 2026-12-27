import type { Msg } from '../../types';

/** The board that asks for the ranked mode (#2926); part of the late texts (`late.ts`). */
export const trRanked = {
  'screens.ranked.lead': 'Her modun kendi sıralaması var.',
  'screens.ranked.normal': 'Normal hız',
  'screens.ranked.faster': '%{percent} daha hızlı',
  'screens.ranked.points': '{points} sayıya kadar',
  'screens.ranked.last': 'Son oynanan',
} satisfies Record<string, Msg>;
