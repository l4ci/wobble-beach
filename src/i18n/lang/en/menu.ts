import type { deMenu } from '../de/menu';
import type { Msg } from '../../types';

export const enMenu = {} as const satisfies Record<keyof typeof deMenu, Msg>;
