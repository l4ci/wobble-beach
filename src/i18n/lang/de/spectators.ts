import type { Msg } from '../../types';

/** Who may watch a custom match (#2895). `FRIENDS_CAN_WATCH` adds them (`lang/spectators.ts`), so the first load does not carry them before. */
export const deSpectators = {
  'online.spectators': 'Zuschauer',
  'online.spectators.friends': 'Freunde',
  'online.spectators.none': 'Keine',
  'online.rule.spectators': 'Zuschauer: {who}',
} satisfies Record<string, Msg>;
