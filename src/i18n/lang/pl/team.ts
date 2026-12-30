import type { Msg } from '../../types';

/** Two against two (#3000): its own part, loaded with the set-up screen of a team match. */
export const plTeam = {
  'team.title': '2 na 2',
  'team.lead': 'Dotknij miejsca, aby je zmienić. Aby dołączyć, naciśnij skok na klawiaturze lub padzie.',
  'team.leadPhone': 'Dotknij miejsca, aby je zmienić.',
  'team.left': 'Lewa',
  'team.right': 'Prawa',
  'team.bots': 'Boty',
  'team.who': 'Kto tu gra?',
  'team.newPlayer': 'Nowy gracz',
  'team.note': 'W 2 na 2 nie ma jeszcze złota, XP ani postępu zadań.',
  'team.change': '{place}, {name}: zmień',
  'team.online.left': 'Druga osoba wyszła. Mecz kończy się bez zwycięzcy.',
  'team.online.gaveUp': 'Mecz poddany. Kończy się bez zwycięzcy.',
  'team.online.afk': 'Ktoś był zbyt długo nieobecny. Mecz kończy się bez zwycięzcy.',
} satisfies Record<string, Msg>;
