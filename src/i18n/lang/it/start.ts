import { itQuests } from './quests';
import { itCareer } from './career';
import { itWeeklyEvent } from './weekly-event';
import { itMeta } from './meta';
import { itMenu } from './menu';
import { itScreens } from './screens';
import { itGame } from './game';
import { itData } from './data';
import { itOnline } from './online';
import { itAccount } from './account';
import { itLegal } from './legal';

/** The start part (#2951): everything the menu and a match can show before the late screens are there. */
export const itStart = { ...itQuests, ...itCareer, ...itWeeklyEvent, ...itMeta, ...itMenu, ...itScreens, ...itGame, ...itData, ...itOnline, ...itAccount, ...itLegal };
