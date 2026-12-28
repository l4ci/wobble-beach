import type { Msg } from '../../types';

/** Two against two (#3000): its own part, loaded with the set-up screen of a team match. */
export const itTeam = {
  'team.title': '2 contro 2',
  'team.lead': 'Tocca un posto per cambiarlo. Per unirti, premi salto su una tastiera o un gamepad.',
  'team.leadPhone': 'Tocca un posto per cambiarlo.',
  'team.left': 'Sinistra',
  'team.right': 'Destra',
  'team.bots': 'Bot',
  'team.who': 'Chi gioca qui?',
  'team.newPlayer': 'Nuovo giocatore',
  'team.note': 'Per ora niente oro, XP o progressi delle missioni nel 2 contro 2.',
  'team.change': '{place}, {name}: cambia',
} satisfies Record<string, Msg>;
