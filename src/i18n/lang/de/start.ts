import { deQuests } from './quests';
import { deCareer } from './career';
import { deWeeklyEvent } from './weekly-event';
import { deMeta } from './meta';
import { deMenu } from './menu';
import { deScreens } from './screens';
import { deGame } from './game';
import { deData } from './data';
import { deOnline } from './online';
import { deAccount } from './account';
import { deLegal } from './legal';

/** The start part (#2951): everything the menu and a match can show before the late screens are there. */
export const deStart = { ...deQuests, ...deCareer, ...deWeeklyEvent, ...deMeta, ...deMenu, ...deScreens, ...deGame, ...deData, ...deOnline, ...deAccount, ...deLegal };
