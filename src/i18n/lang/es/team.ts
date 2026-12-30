import type { Msg } from '../../types';

/** Two against two (#3000): its own part, loaded with the set-up screen of a team match. */
export const esTeam = {
  'team.title': '2 contra 2',
  'team.lead': 'Toca un puesto para cambiarlo. Para unirte, pulsa saltar en un teclado o mando.',
  'team.leadPhone': 'Toca un puesto para cambiarlo.',
  'team.left': 'Izquierda',
  'team.right': 'Derecha',
  'team.note': 'Aún sin oro, XP ni progreso de misiones en 2 contra 2.',
  'team.change': '{place}, {name}: cambiar',
  'team.online.waiting': 'Esperando a la otra persona',
  'team.online.here': '{name} está aquí',
  'team.online.lead': 'Toca un puesto para jugar ahí.',
  'team.online.gone': 'La otra persona ha salido de la sala.',
  'team.online.qr': 'Código QR',
  'team.online.left': 'La otra persona se ha ido. El partido termina sin ganador.',
  'team.online.gaveUp': 'Te has rendido. El partido termina sin ganador.',
  'team.online.afk': 'Alguien ha estado ausente demasiado tiempo. El partido termina sin ganador.',
} satisfies Record<string, Msg>;
