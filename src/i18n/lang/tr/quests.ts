import type { deQuests } from '../de/quests';
import type { Msg } from '../../types';

export const trQuests = {
  "quests.title": 'Hedefler',
  "quests.claimCount": "Alınacak ödül: {n}{n||}",
  "quests.refused.unfinished": "Görev henüz bitmedi",
  "quests.refused.ended": "Bu görevin süresi doldu",
  "quests.refused.profile": "Profil bu hesapta değil",
  "quests.refused.other": "Kabul edilmedi. Tekrar dene.",
} as const satisfies Record<keyof typeof deQuests, Msg>;
