import { trRanked } from './ranked';
import { trQuests } from './quests';
import { trCareer } from './career';
import { trWeeklyEvent } from './weekly-event';
import { trWatch } from './watch';
import { trCup } from './cup';
import { trAdmin } from './admin';
import { trLegal } from './legal';
import { trAccount } from './account';
import type { StartKey } from '../../keys';
import type { Msg } from '../../types';
import { trMenu } from './menu';
import { trScreens } from './screens';
import { trGame } from './game';
import { trData } from './data';
import { trMeta } from './meta';
import { trOnline } from './online';

export const tr = { ...trQuests, ...trRanked, ...trCareer, ...trWeeklyEvent, ...trWatch, ...trCup, ...trMeta, ...trMenu, ...trScreens, ...trGame, ...trData, ...trOnline, ...trAccount, ...trAdmin, ...trLegal } satisfies Record<StartKey, Msg>;
