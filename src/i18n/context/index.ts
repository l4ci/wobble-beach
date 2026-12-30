// Translation context per key (see util.ts). Only for translation tools and tests; the game does not import it.
import { ctxAccount } from './account';
import { ctxAchievements } from './achievements';
import { ctxBoard } from './board';
import { ctxBonusRun } from './bonus-run';
import { ctxCareer } from './career';
import { ctxCosmetics } from './cosmetics';
import { ctxAdmin } from './admin';
import { ctxFeedback } from './feedback';
import { ctxLateScreens } from './late-screens';
import { ctxLegal } from './legal';
import { ctxData } from './data';
import { ctxGame } from './game';
import { ctxMenu } from './menu';
import { ctxMeta } from './meta';
import { ctxOnline } from './online';
import { ctxPlaytest } from './playtest';
import { ctxTeam } from './team';
import { ctxQuests } from './quests';
import { ctxQuestsLate } from './quests-late';
import { ctxRanked } from './ranked';
import { ctxReferral } from './referral';
import { ctxScreens } from './screens';
import { ctxWatch } from './watch';
import { ctxCup } from './cup';
import { ctxWeeklyEvent } from './weekly-event';

export const context: Readonly<Record<string, string>> = {
  ...ctxBonusRun, ...ctxPlaytest, ...ctxTeam, ...ctxQuests, ...ctxQuestsLate, ...ctxRanked, ...ctxCareer, ...ctxWeeklyEvent, ...ctxWatch, ...ctxCup, ...ctxBoard, ...ctxMeta, ...ctxMenu, ...ctxScreens, ...ctxCosmetics, ...ctxFeedback, ...ctxLateScreens, ...ctxGame, ...ctxData, ...ctxAchievements, ...ctxOnline, ...ctxAccount, ...ctxReferral, ...ctxAdmin, ...ctxLegal,
};
