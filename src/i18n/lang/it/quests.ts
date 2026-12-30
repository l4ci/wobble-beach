import type { deQuests } from '../de/quests';
export const itQuests = {
  'quests.title': 'Traguardi',
  'quests.claimCount': "{n} {n|ricompensa|ricompense} da riscuotere",
  'quests.refused.unfinished': "Missione non ancora completata",
  'quests.refused.ended': "Questa missione è scaduta",
  'quests.refused.profile': "Profilo non in questo account",
  'quests.refused.other': "Non accettato. Riprova.",
} as const satisfies Record<keyof typeof deQuests, string>;
