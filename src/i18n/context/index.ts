// Übersetzungskontext je Schlüssel (siehe util.ts). Nur für Übersetzungs-Werkzeuge und Tests; das Spiel importiert das nicht.
import type { MsgKey } from '../keys';
import { ctxAccount } from './account';
import { ctxAdmin } from './admin';
import { ctxData } from './data';
import { ctxGame } from './game';
import { ctxMenu } from './menu';
import { ctxMeta } from './meta';
import { ctxOnline } from './online';
import { ctxQuests } from './quests';
import { ctxScreens } from './screens';
import { ctxWeeklyEvent } from './weekly-event';

export const context: Readonly<Record<string, string>> = {
  ...ctxQuests, ...ctxWeeklyEvent, ...ctxMeta, ...ctxMenu, ...ctxScreens, ...ctxGame, ...ctxData, ...ctxOnline, ...ctxAccount, ...ctxAdmin,
};

/** Kontext zu einem Schlüssel. */
export const contextOf = (key: MsgKey): string | undefined => context[key];
