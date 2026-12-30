import type { Msg } from '../../types';
export const deQuests = {
  "quests.title": 'Ziele',
  "quests.claimCount": "{n} {n|Belohnung|Belohnungen} abzuholen",
  "quests.refused.unfinished": "Quest noch nicht geschafft",
  "quests.refused.ended": "Diese Quest ist abgelaufen",
  "quests.refused.profile": "Profil nicht in diesem Konto",
  "quests.refused.other": "Nicht angenommen. Versuch es noch mal.",
} as const satisfies Record<string, Msg>;
