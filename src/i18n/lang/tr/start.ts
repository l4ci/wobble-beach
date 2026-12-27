import { trQuests } from './quests';
import { trCareer } from './career';
import { trWeeklyEvent } from './weekly-event';
import { trMeta } from './meta';
import { trMenu } from './menu';
import { trScreens } from './screens';
import { trGame } from './game';
import { trData } from './data';
import { trOnline } from './online';
import { trAccount } from './account';
import { trLegal } from './legal';

/** The start part (#2951): everything the menu and a match can show before the late screens are there. */
export const trStart = { ...trQuests, ...trCareer, ...trWeeklyEvent, ...trMeta, ...trMenu, ...trScreens, ...trGame, ...trData, ...trOnline, ...trAccount, ...trLegal };
