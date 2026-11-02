import type { deData } from '../de/data';
import type { Msg } from '../../types';

export const enData = {} as const satisfies Record<keyof typeof deData, Msg>;
