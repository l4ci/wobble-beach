import type { Msg } from '../../types';

/** Two against two (#3000): its own part, loaded with the set-up screen of a team match. */
export const daTeam = {
  'team.title': '2 mod 2',
  'team.lead': 'Tryk på en plads for at ændre den. Tryk på hop på et tastatur eller en gamepad for at være med.',
  'team.leadPhone': 'Tryk på en plads for at ændre den.',
  'team.left': 'Venstre',
  'team.right': 'Højre',
  'team.bots': 'Bots',
  'team.who': 'Hvem spiller her?',
  'team.newPlayer': 'Ny spiller',
  'team.note': 'Endnu ingen guld, XP eller questfremgang i 2 mod 2.',
  'team.change': '{place}, {name}: skift',
} satisfies Record<string, Msg>;
