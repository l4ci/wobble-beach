import type { deWatch } from '../de/watch';
import type { Msg } from '../../types';
export const frWatch = {
  'watch.noneText': 'Lancez-en un. D’autres pourront alors vous regarder.',
  'watch.failedText': 'Impossible de charger les matchs en cours.',
  'watch.full': 'Complet',
  'watch.fullText': 'Toutes les places de ce match sont prises. Choisissez-en un autre.',
  'watch.open': 'Regarder',
  'watch.private': 'Privé · ami',
  'watch.live': 'En direct',
  'watch.connecting': 'Connexion au match …',
  'watch.waiting': 'En attente des joueurs …',
  'watch.ended': 'Match terminé',
  'watch.endedText': 'Le match s’est terminé plus tôt que prévu.',
  'watch.rematchText': 'S’ils rejouent, tu verras aussi ce match.',
  'watch.unavailable': 'Plus en direct',
  'watch.unavailableText': 'Vous ne pouvez plus regarder ce match.',
  'watch.lost': 'Connexion perdue',
  'watch.lostText': 'Vérifiez votre connexion internet.',
  'watch.others': 'Autres matchs',
} as const satisfies Record<keyof typeof deWatch, Msg>;
