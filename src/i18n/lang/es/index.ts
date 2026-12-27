import { esRanked } from './ranked';
import { esQuests } from './quests';
import { esCareer } from './career';
import { esWeeklyEvent } from './weekly-event';
import { esWatch } from './watch';
import { esCup } from './cup';
import { esAdmin } from './admin';
import { esLegal } from './legal';
import { esAccount } from './account';
import type { StartKey } from '../../keys';
import type { Msg } from '../../types';
import { esMenu } from './menu';
import { esScreens } from './screens';
import { esGame } from './game';
import { esData } from './data';
import { esMeta } from './meta';
import { esOnline } from './online';

export const es = { ...esQuests, ...esRanked, ...esCareer, ...esWeeklyEvent, ...esWatch, ...esCup, ...esMeta, ...esMenu, ...esScreens, ...esGame, ...esData, ...esOnline, ...esAccount, ...esAdmin, ...esLegal } satisfies Record<StartKey, Msg>;
