import type { Msg } from '../../types';

/** Two against two (#3000): its own part, loaded with the set-up screen of a team match. */
export const enTeam = {
  'team.title': '2 v 2',
  'team.lead': 'Tap a place to change it. To join, press jump on a keyboard or gamepad.',
  'team.leadPhone': 'Tap a place to change it.',
  'team.left': 'Left',
  'team.right': 'Right',
  'team.bots': 'Bots',
  'team.who': 'Who plays here?',
  'team.newPlayer': 'New player',
  'team.note': 'No gold, XP or quest progress in 2v2 yet.',
  'team.change': '{place}, {name}: change',
} satisfies Record<string, Msg>;
