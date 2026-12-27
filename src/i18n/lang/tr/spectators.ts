import type { Msg } from '../../types';
import type { deSpectators } from '../de/spectators';

/** Who may watch a custom match (#2895). `FRIENDS_CAN_WATCH` adds them (`lang/spectators.ts`), so the first load does not carry them before. */
export const trSpectators = {
  'online.spectators': 'İzleyiciler',
  'online.spectators.friends': 'Arkadaşlar',
  'online.spectators.none': 'Yok',
  'online.rule.spectators': 'İzleyiciler: {who}',
} satisfies Record<keyof typeof deSpectators, Msg>;
