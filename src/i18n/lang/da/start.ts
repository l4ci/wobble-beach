import { daQuests } from './quests';
import { daCareer } from './career';
import { daWeeklyEvent } from './weekly-event';
import { daMeta } from './meta';
import { daMenu } from './menu';
import { daScreens } from './screens';
import { daGame } from './game';
import { daData } from './data';
import { daOnline } from './online';
import { daAccount } from './account';
import { daLegal } from './legal';

/** The start part (#2951): everything the menu and a match can show before the late screens are there. */
export const daStart = { ...daQuests, ...daCareer, ...daWeeklyEvent, ...daMeta, ...daMenu, ...daScreens, ...daGame, ...daData, ...daOnline, ...daAccount, ...daLegal };
