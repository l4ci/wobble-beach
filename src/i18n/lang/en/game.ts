import type { deGame } from '../de/game';
import type { Msg } from '../../types';

export const enGame = {} as const satisfies Record<keyof typeof deGame, Msg>;
