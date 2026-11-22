import { esQuests } from './quests';
import { esWeeklyEvent } from './weekly-event';
import { esAdmin } from './admin';
import { esLegal } from './legal';
import { esAccount } from './account';
import type { MsgKey } from '../../keys';
import type { Msg } from '../../types';
import { esMenu } from './menu';
import { esScreens } from './screens';
import { esGame } from './game';
import { esData } from './data';
import { esMeta } from './meta';
import { esOnline } from './online';

export const es: Record<MsgKey, Msg> = { ...esQuests, ...esWeeklyEvent, ...esMeta, ...esMenu, ...esScreens, ...esGame, ...esData, ...esOnline, ...esAccount, ...esAdmin, ...esLegal };
