import type { Msg } from '../../types';

/** Two against two (#3000): its own part, loaded with the set-up screen of a team match. */
export const enTeam = {
  'team.title': '2 v 2',
  'team.lead': 'Tap a place to change it. To join, press jump on a keyboard or gamepad.',
  'team.leadPhone': 'Tap a place to change it.',
  'team.left': 'Left',
  'team.right': 'Right',
  'team.note': 'No gold, XP or quest progress in 2v2 yet.',
  'team.change': '{place}, {name}: change',
  'team.online.waiting': 'Waiting for the other player',
  'team.online.here': '{name} is here',
  'team.online.lead': 'Tap a place to play there.',
  'team.online.gone': 'The other player left the room.',
  'team.online.qr': 'QR code',
  'team.online.left': 'The other player left. The match ends without a winner.',
  'team.online.gaveUp': 'You gave up. The match ends without a winner.',
  'team.online.afk': 'A player was away too long. The match ends without a winner.',
} satisfies Record<string, Msg>;
