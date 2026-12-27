import { plQuests } from './quests';
import { plCareer } from './career';
import { plWeeklyEvent } from './weekly-event';
import { plMeta } from './meta';
import { plMenu } from './menu';
import { plScreens } from './screens';
import { plGame } from './game';
import { plData } from './data';
import { plOnline } from './online';
import { plAccount } from './account';
import { plLegal } from './legal';

/** The start part (#2951): everything the menu and a match can show before the late screens are there. */
export const plStart = { ...plQuests, ...plCareer, ...plWeeklyEvent, ...plMeta, ...plMenu, ...plScreens, ...plGame, ...plData, ...plOnline, ...plAccount, ...plLegal };
