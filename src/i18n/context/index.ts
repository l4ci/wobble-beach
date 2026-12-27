// Translation context per key (see util.ts). Only for translation tools and tests; the game does not import it.
import { ctxAccount } from './account';
import { ctxBoard } from './board';
import { ctxCareer } from './career';
import { ctxAdmin } from './admin';
import { ctxLegal } from './legal';
import { ctxData } from './data';
import { ctxGame } from './game';
import { ctxMenu } from './menu';
import { ctxMeta } from './meta';
import { ctxOnline } from './online';
import { ctxQuests } from './quests';
import { ctxScreens } from './screens';
import { ctxSpectators } from './spectators';
import { ctxWatch } from './watch';
import { ctxCup } from './cup';
import { ctxWeeklyEvent } from './weekly-event';

export const context: Readonly<Record<string, string>> = {
  ...ctxQuests, ...ctxCareer, ...ctxWeeklyEvent, ...ctxWatch, ...ctxCup, ...ctxBoard, ...ctxSpectators, ...ctxMeta, ...ctxMenu, ...ctxScreens, ...ctxGame, ...ctxData, ...ctxOnline, ...ctxAccount, ...ctxAdmin, ...ctxLegal,
};
