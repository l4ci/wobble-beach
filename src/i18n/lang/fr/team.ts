import type { Msg } from '../../types';

/** Two against two (#3000): its own part, loaded with the set-up screen of a team match. */
export const frTeam = {
  'team.title': '2 contre 2',
  'team.lead': 'Touche une place pour la changer. Pour participer, appuie sur saut au clavier ou à la manette.',
  'team.leadPhone': 'Touche une place pour la changer.',
  'team.left': 'Gauche',
  'team.right': 'Droite',
  'team.note': 'Pas encore d’or, d’XP ni de progression de quêtes en 2 contre 2.',
  'team.change': '{place}, {name} : changer',
  'team.online.waiting': 'En attente de l’autre personne',
  'team.online.here': '{name} est là',
  'team.online.lead': 'Touche une place pour y jouer.',
  'team.online.gone': 'L’autre personne a quitté la salle.',
  'team.online.qr': 'Code QR',
  'team.online.left': 'L’autre personne est partie. Le match se termine sans vainqueur.',
  'team.online.gaveUp': 'Tu as abandonné. Le match se termine sans vainqueur.',
  'team.online.afk': 'Quelqu’un s’est absenté trop longtemps. Le match se termine sans vainqueur.',
} satisfies Record<string, Msg>;
