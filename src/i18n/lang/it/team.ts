import type { Msg } from '../../types';

/** Two against two (#3000): its own part, loaded with the set-up screen of a team match. */
export const itTeam = {
  'team.title': '2 contro 2',
  'team.lead': 'Tocca un posto per cambiarlo. Per unirti, premi salto su una tastiera o un gamepad.',
  'team.leadPhone': 'Tocca un posto per cambiarlo.',
  'team.left': 'Sinistra',
  'team.right': 'Destra',
  'team.note': 'Per ora niente oro, XP o progressi missioni nel 2 contro 2.',
  'team.change': '{place}, {name}: cambia',
  'team.online.waiting': 'In attesa dell’altra persona',
  'team.online.here': '{name} è qui',
  'team.online.lead': 'Tocca un posto per giocare lì.',
  'team.online.gone': 'L’altra persona ha lasciato la stanza.',
  'team.online.qr': 'Codice QR',
  'team.online.left': "L'altra persona è uscita. La partita finisce senza vincitore.",
  'team.online.gaveUp': 'Ti sei arreso. La partita finisce senza vincitore.',
  'team.online.afk': 'Qualcuno è stato assente troppo a lungo. La partita finisce senza vincitore.',
} satisfies Record<string, Msg>;
