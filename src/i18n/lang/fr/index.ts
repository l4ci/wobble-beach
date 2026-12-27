import { frRanked } from './ranked';
import { frQuests } from './quests';
import { frCareer } from './career';
import { frWeeklyEvent } from './weekly-event';
import { frWatch } from './watch';
import { frCup } from './cup';
import { frAdmin } from './admin';
import { frLegal } from './legal';
import { frAccount } from './account';
import type { StartKey } from '../../keys';
import type { Msg } from '../../types';
import { frMenu } from './menu';
import { frScreens } from './screens';
import { frGame } from './game';
import { frData } from './data';
import { frMeta } from './meta';
import { frOnline } from './online';

export const fr = { ...frQuests, ...frRanked, ...frCareer, ...frWeeklyEvent, ...frWatch, ...frCup, ...frMeta, ...frMenu, ...frScreens, ...frGame, ...frData, ...frOnline, ...frAccount, ...frAdmin, ...frLegal } satisfies Record<StartKey, Msg>;
