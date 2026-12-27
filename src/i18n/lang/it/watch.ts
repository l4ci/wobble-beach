import type { deWatch } from '../de/watch';
import type { Msg } from '../../types';
export const itWatch = {
  'watch.noneText': 'Iniziane una tu. Così gli altri potranno guardarti.',
  'watch.failedText': 'Impossibile caricare le partite in corso.',
  'watch.full': 'Pieno',
  'watch.fullText': 'Tutti i posti di questa partita sono occupati. Scegline un’altra.',
  'watch.open': 'Guarda',
  'watch.private': 'Privata · amico',
  'watch.live': 'Live',
  'watch.connecting': 'Connessione alla partita …',
  'watch.waiting': 'In attesa dei giocatori …',
  'watch.ended': 'Partita finita',
  'watch.endedText': 'La partita è finita in anticipo.',
  'watch.rematchText': 'Se giocano di nuovo, vedrai anche quella partita.',
  'watch.unavailable': 'Non più dal vivo',
  'watch.unavailableText': 'Non puoi più guardare questa partita.',
  'watch.lost': 'Connessione persa',
  'watch.lostText': 'Controlla la connessione a internet.',
  'watch.others': 'Altre partite',
} as const satisfies Record<keyof typeof deWatch, Msg>;
