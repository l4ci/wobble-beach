import type { deQuests } from '../de/quests';
import type { Msg } from '../../types';

export const daQuests = {
  'quests.title': 'Mål',
  'quests.claimCount': "{n} {n|belønning|belønninger} at hente",
  'quests.openCount': "{n} {n|åben quest|åbne quests}",
  'quests.allDone': "Alle quests klaret",
  'quests.pending': "Klaret · gemmes",
  'quests.refused.unfinished': "Opgaven er ikke klaret endnu",
  'quests.refused.ended': "Denne opgave er udløbet",
  'quests.refused.profile': "Profilen er ikke på kontoen",
  'quests.refused.other': "Ikke godkendt. Prøv igen.",
} as const satisfies Record<keyof typeof deQuests, Msg>;
