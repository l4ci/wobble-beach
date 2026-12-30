import type { deQuests } from '../de/quests';
import type { Msg } from '../../types';

export const frQuests = {
  "quests.title": 'Objectifs',
  "quests.claimCount": "{n} {n|récompense|récompenses} à prendre",
  "quests.openCount": "{n} {n|quête restante|quêtes restantes}",
  "quests.allDone": "Toutes les quêtes terminées",
  "quests.pending": "Terminée · sauvegarde en cours",
  "quests.refused.unfinished": "Quête pas encore terminée",
  "quests.refused.ended": "Cette quête est terminée",
  "quests.refused.profile": "Profil absent de ce compte",
  "quests.refused.other": "Pas accepté. Réessaie.",
} as const satisfies Record<keyof typeof deQuests, Msg>;
