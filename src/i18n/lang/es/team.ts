import type { Msg } from '../../types';

/** Two against two (#3000): its own part, loaded with the set-up screen of a team match. */
export const esTeam = {
  'team.title': '2 contra 2',
  'team.lead': 'Toca un puesto para cambiarlo. Para unirte, pulsa saltar en un teclado o mando.',
  'team.leadPhone': 'Toca un puesto para cambiarlo.',
  'team.left': 'Izquierda',
  'team.right': 'Derecha',
  'team.bots': 'Bots',
  'team.who': '¿Quién juega aquí?',
  'team.newPlayer': 'Nuevo jugador',
  'team.note': 'Aún sin oro, XP ni progreso de misiones en 2 contra 2.',
  'team.change': '{place}, {name}: cambiar',
} satisfies Record<string, Msg>;
