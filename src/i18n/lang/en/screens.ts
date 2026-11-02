import type { deScreens } from '../de/screens';
import type { Msg } from '../../types';

export const enScreens = {} as const satisfies Record<keyof typeof deScreens, Msg>;
