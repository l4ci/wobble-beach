import type { deQuests } from '../de/quests';
import type { Msg } from '../../types';
export const plQuests = {
  "quests.title": 'Cele',
  "quests.claimCount": "{n} {n|nagroda|nagrody|nagród} do odebrania",
  "quests.openCount": "{n} {n|otwarte zadanie|otwarte zadania|otwartych zadań}",
  "quests.allDone": "Wszystkie zadania wykonane",
  "quests.pending": "Wykonane · zapisywanie",
  "quests.refused.unfinished": "Zadanie jeszcze nieukończone",
  "quests.refused.ended": "To zadanie wygasło",
  "quests.refused.profile": "Profil spoza tego konta",
  "quests.refused.other": "Nie przyjęto. Spróbuj ponownie.",
} as const satisfies Record<keyof typeof deQuests, Msg>;
