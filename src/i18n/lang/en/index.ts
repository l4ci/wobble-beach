import { enRanked } from './ranked';
import { enQuests } from './quests';
import { enCareer } from './career';
import { enWeeklyEvent } from './weekly-event';
import { enWatch } from './watch';
import { enCup } from './cup';
import { enAdmin } from './admin';
import { enLegal } from './legal';
import { enAccount } from './account';
import type { StartKey } from '../../keys';
import type { Msg } from '../../types';
import { enMenu } from './menu';
import { enScreens } from './screens';
import { enGame } from './game';
import { enData } from './data';
import { enMeta } from './meta';
import { enOnline } from './online';

export const en = { ...enQuests, ...enRanked, ...enCareer, ...enWeeklyEvent, ...enWatch, ...enCup, ...enMeta, ...enMenu, ...enScreens, ...enGame, ...enData, ...enOnline, ...enAccount, ...enAdmin, ...enLegal } satisfies Record<StartKey, Msg>;
