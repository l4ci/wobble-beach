import { frQuests } from './quests';
import { frCareer } from './career';
import { frWeeklyEvent } from './weekly-event';
import { frMeta } from './meta';
import { frMenu } from './menu';
import { frScreens } from './screens';
import { frGame } from './game';
import { frData } from './data';
import { frOnline } from './online';
import { frAccount } from './account';
import { frLegal } from './legal';

/** The start part (#2951): everything the menu and a match can show before the late screens are there. */
export const frStart = { ...frQuests, ...frCareer, ...frWeeklyEvent, ...frMeta, ...frMenu, ...frScreens, ...frGame, ...frData, ...frOnline, ...frAccount, ...frLegal };
