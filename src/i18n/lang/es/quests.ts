import type { deQuests } from '../de/quests';
import type { Msg } from '../../types';

export const esQuests = {
  'quests.title': 'Objetivos',
  'quests.claimCount': "{n} {n|recompensa|recompensas} por cobrar",
  'quests.refused.unfinished': "Misión aún no completada",
  'quests.refused.ended': "Esta misión ha terminado",
  'quests.refused.profile': "Perfil fuera de esta cuenta",
  'quests.refused.other': "No aceptado. Inténtalo otra vez.",
} as const satisfies Record<keyof typeof deQuests, Msg>;
