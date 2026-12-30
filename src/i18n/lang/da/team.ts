import type { Msg } from '../../types';

/** Two against two (#3000): its own part, loaded with the set-up screen of a team match. */
export const daTeam = {
  'team.title': '2 mod 2',
  'team.lead': 'Tryk på en plads for at ændre den. Tryk på hop på tastatur eller gamepad for at være med.',
  'team.leadPhone': 'Tryk på en plads for at ændre den.',
  'team.left': 'Venstre',
  'team.right': 'Højre',
  'team.note': 'Endnu ingen guld, XP eller questfremgang i 2 mod 2.',
  'team.change': '{place}, {name}: skift',
  'team.online.waiting': 'Venter på den anden spiller',
  'team.online.here': '{name} er her',
  'team.online.lead': 'Tryk på en plads for at spille der.',
  'team.online.gone': 'Den anden spiller har forladt rummet.',
  'team.online.qr': 'QR-kode',
  'team.online.left': 'Den anden spiller er gået. Kampen slutter uden vinder.',
  'team.online.gaveUp': 'Du gav op. Kampen slutter uden vinder.',
  'team.online.afk': 'En spiller var væk for længe. Kampen slutter uden vinder.',
} satisfies Record<string, Msg>;
