import type { Msg } from '../../types';
import type { deSpectators } from '../de/spectators';

/** Who may watch a custom match (#2895). `FRIENDS_CAN_WATCH` adds them (`lang/spectators.ts`), so the first load does not carry them before. */
export const daSpectators = {
  'online.spectators': 'Tilskuere',
  'online.spectators.friends': 'Venner',
  'online.spectators.none': 'Ingen',
  'online.rule.spectators': 'Tilskuere: {who}',
} satisfies Record<keyof typeof deSpectators, Msg>;
