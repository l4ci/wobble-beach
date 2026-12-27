import type { Msg } from '../../types';

/** The board that asks for the ranked mode (#2926); part of the late texts (`late.ts`). */
export const enRanked = {
  'screens.ranked.lead': 'Each mode has its own leaderboard.',
  'screens.ranked.normal': 'Normal speed',
  'screens.ranked.faster': '{percent}% faster',
  'screens.ranked.points': 'to {points} points',
  'screens.ranked.last': 'Last played',
} satisfies Record<string, Msg>;
