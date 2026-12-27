import { plRanked } from './ranked';
import { plQuests } from './quests';
import { plCareer } from './career';
import { plWeeklyEvent } from './weekly-event';
import { plWatch } from './watch';
import { plCup } from './cup';
import { plAdmin } from './admin';
import { plLegal } from './legal';
import { plAccount } from './account';
import type { StartKey } from '../../keys';
import type { Msg } from '../../types';
import { plMenu } from './menu';
import { plScreens } from './screens';
import { plGame } from './game';
import { plData } from './data';
import { plMeta } from './meta';
import { plOnline } from './online';

export const pl = { ...plQuests, ...plRanked, ...plCareer, ...plWeeklyEvent, ...plWatch, ...plCup, ...plMeta, ...plMenu, ...plScreens, ...plGame, ...plData, ...plOnline, ...plAccount, ...plAdmin, ...plLegal } satisfies Record<StartKey, Msg>;
