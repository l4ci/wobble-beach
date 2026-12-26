import { enQuests } from './quests';
import { enCareer } from './career';
import { enWeeklyEvent } from './weekly-event';
import { enMeta } from './meta';
import { enMenu } from './menu';
import { enScreens } from './screens';
import { enGame } from './game';
import { enData } from './data';
import { enOnline } from './online';
import { enAccount } from './account';
import { enLegal } from './legal';

/** The start part (#2951): everything the menu and a match can show before the late screens are there. */
export const enStart = { ...enQuests, ...enCareer, ...enWeeklyEvent, ...enMeta, ...enMenu, ...enScreens, ...enGame, ...enData, ...enOnline, ...enAccount, ...enLegal };
