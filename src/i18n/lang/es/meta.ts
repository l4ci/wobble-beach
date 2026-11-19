import type { deMeta } from '../de/meta';
import type { Msg } from '../../types';

export const esMeta = {
  'meta.title': 'Wobble Beach – Vóley playa en tu navegador',
  'meta.description': 'Wobble Beach es vóley playa en tu navegador: dos jugadores en un dispositivo, torneos o contra bots. Gratis, sin instalar nada.',
  'meta.shortDescription': 'Dos jugadores en una pantalla, torneos o bots. Gratis, sin instalar nada.',
  'meta.ogLocale': 'es_ES',
} as const satisfies Record<keyof typeof deMeta, Msg>;
