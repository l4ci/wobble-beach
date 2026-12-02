// Übersetzungskontext je Schlüssel (siehe util.ts). Nur für Übersetzungs-Werkzeuge und Tests; das Spiel importiert das nicht.
import { ctxAccount } from './account';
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
import { ctxWeeklyEvent } from './weekly-event';

export const context: Readonly<Record<string, string>> = {
  ...ctxQuests, ...ctxCareer, ...ctxWeeklyEvent, ...ctxMeta, ...ctxMenu, ...ctxScreens, ...ctxGame, ...ctxData, ...ctxOnline, ...ctxAccount, ...ctxAdmin, ...ctxLegal,
};
