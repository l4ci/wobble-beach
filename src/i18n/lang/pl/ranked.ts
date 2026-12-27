import type { Msg } from '../../types';

/** The board that asks for the ranked mode (#2926); part of the late texts (`late.ts`). */
export const plRanked = {
  'screens.ranked.lead': 'Każdy tryb ma własny ranking.',
  'screens.ranked.normal': 'Normalne tempo',
  'screens.ranked.faster': '{percent}% szybciej',
  'screens.ranked.points': 'do {points} punktów',
  'screens.ranked.last': 'Ostatnio grany',
} satisfies Record<string, Msg>;
