import type { Msg } from '../../types';
import type { deSpectators } from '../de/spectators';

/** Who may watch a custom match (#2895). `FRIENDS_CAN_WATCH` adds them (`lang/spectators.ts`), so the first load does not carry them before. */
export const plSpectators = {
  'online.spectators': 'Widzowie',
  'online.spectators.friends': 'Znajomi',
  'online.spectators.none': 'Brak',
  'online.rule.spectators': 'Widzowie: {who}',
} satisfies Record<keyof typeof deSpectators, Msg>;
