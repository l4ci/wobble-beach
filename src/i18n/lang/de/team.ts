import type { Msg } from '../../types';

/** Two against two (#3000): its own part, loaded with the set-up screen of a team match. */
export const deTeam = {
  'team.title': '2 gegen 2',
  'team.lead': 'Tippe auf einen Platz, um ihn zu ändern. Zum Mitspielen: Springen drücken.',
  'team.leadPhone': 'Tippe auf einen Platz, um ihn zu ändern.',
  'team.left': 'Links',
  'team.right': 'Rechts',
  'team.bots': 'Bots',
  'team.who': 'Wer spielt hier?',
  'team.newPlayer': 'Neuer Spieler',
  'team.note': 'Noch ohne Gold, XP und Quest-Fortschritt.',
  'team.change': '{place}, {name}: ändern',
  'team.online.left': 'Die andere Person ist gegangen. Das Match endet ohne Sieger.',
  'team.online.gaveUp': 'Du hast aufgegeben. Das Match endet ohne Sieger.',
  'team.online.afk': 'Jemand war zu lange weg. Das Match endet ohne Sieger.',
} satisfies Record<string, Msg>;
