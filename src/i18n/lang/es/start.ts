import { esQuests } from './quests';
import { esCareer } from './career';
import { esWeeklyEvent } from './weekly-event';
import { esMeta } from './meta';
import { esMenu } from './menu';
import { esScreens } from './screens';
import { esGame } from './game';
import { esData } from './data';
import { esOnline } from './online';
import { esAccount } from './account';
import { esLegal } from './legal';

/** The start part (#2951): everything the menu and a match can show before the late screens are there. */
export const esStart = { ...esQuests, ...esCareer, ...esWeeklyEvent, ...esMeta, ...esMenu, ...esScreens, ...esGame, ...esData, ...esOnline, ...esAccount, ...esLegal };
