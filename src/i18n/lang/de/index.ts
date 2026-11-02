import { deMenu } from './menu';
import { deScreens } from './screens';
import { deGame } from './game';
import { deData } from './data';
import { deMeta } from './meta';

/** Deutsch ist die Quellsprache: seine Schlüssel definieren `MsgKey`, jede weitere Sprache muss sie vollständig abdecken. */
export const de = { ...deMeta, ...deMenu, ...deScreens, ...deGame, ...deData } as const;
