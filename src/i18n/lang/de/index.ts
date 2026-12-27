import { deRanked } from './ranked';
import { deQuests } from './quests';
import { deCareer } from './career';
import { deWeeklyEvent } from './weekly-event';
import { deWatch } from './watch';
import { deCup } from './cup';
import { deAdmin } from './admin';
import { deLegal } from './legal';
import { deAccount } from './account';
import { deMenu } from './menu';
import { deScreens } from './screens';
import { deGame } from './game';
import { deData } from './data';
import { deMeta } from './meta';
import { deOnline } from './online';
import type { Msg } from '../../types';

/** German is the source language: its keys define `MsgKey`; every other language must cover them fully. */
export const de = { ...deQuests, ...deRanked, ...deCareer, ...deWeeklyEvent, ...deWatch, ...deCup, ...deMeta, ...deMenu, ...deScreens, ...deGame, ...deData, ...deOnline, ...deAccount, ...deAdmin, ...deLegal } as const satisfies Record<string, Msg>;
