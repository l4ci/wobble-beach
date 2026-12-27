import { daRanked } from './ranked';
import { daQuests } from './quests';
import { daCareer } from './career';
import { daWeeklyEvent } from './weekly-event';
import { daWatch } from './watch';
import { daCup } from './cup';
import { daAdmin } from './admin';
import { daLegal } from './legal';
import { daAccount } from './account';
import type { StartKey } from '../../keys';
import type { Msg } from '../../types';
import { daMenu } from './menu';
import { daScreens } from './screens';
import { daGame } from './game';
import { daData } from './data';
import { daMeta } from './meta';
import { daOnline } from './online';

export const da = { ...daQuests, ...daRanked, ...daCareer, ...daWeeklyEvent, ...daWatch, ...daCup, ...daMeta, ...daMenu, ...daScreens, ...daGame, ...daData, ...daOnline, ...daAccount, ...daAdmin, ...daLegal } satisfies Record<StartKey, Msg>;
