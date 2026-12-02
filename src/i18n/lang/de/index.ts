import { deQuests } from './quests';
import { deCareer } from './career';
import { deWeeklyEvent } from './weekly-event';
import { deAdmin } from './admin';
import { deLegal } from './legal';
import { deAccount } from './account';
import { deMenu } from './menu';
import { deScreens } from './screens';
import { deGame } from './game';
import { deData } from './data';
import { deMeta } from './meta';
import { deOnline } from './online';

/** Deutsch ist die Quellsprache: seine Schlüssel definieren `MsgKey`, jede weitere Sprache muss sie vollständig abdecken. */
export const de = { ...deQuests, ...deCareer, ...deWeeklyEvent, ...deMeta, ...deMenu, ...deScreens, ...deGame, ...deData, ...deOnline, ...deAccount, ...deAdmin, ...deLegal } as const;
