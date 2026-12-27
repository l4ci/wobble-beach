import type { deWatch } from '../de/watch';
import type { Msg } from '../../types';
export const esWatch = {
  'watch.noneText': 'Empieza uno. Así otros podrán verte jugar.',
  'watch.failedText': 'No se han podido cargar los partidos.',
  'watch.full': 'Lleno',
  'watch.fullText': 'Todas las plazas de este partido están ocupadas. Elige otro.',
  'watch.open': 'Ver',
  'watch.private': 'Privado · amigo',
  'watch.live': 'En vivo',
  'watch.connecting': 'Conectando con el partido …',
  'watch.waiting': 'Esperando a los jugadores …',
  'watch.ended': 'Partido terminado',
  'watch.endedText': 'El partido terminó antes de tiempo.',
  'watch.rematchText': 'Si vuelven a jugar, también lo verás.',
  'watch.unavailable': 'Ya no está en directo',
  'watch.unavailableText': 'Ya no puedes ver este partido.',
  'watch.lost': 'Conexión perdida',
  'watch.lostText': 'Comprueba tu conexión a internet.',
  'watch.others': 'Otros partidos',
} as const satisfies Record<keyof typeof deWatch, Msg>;
