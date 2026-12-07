import type { deMeta } from '../de/meta';
import type { Msg } from '../../types';

export const esMeta = {
  'meta.title': 'Wobble Beach – Vóley playa en tu navegador',
  'meta.description': 'Wobble Beach es vóley playa en tu navegador: dos jugadores en un dispositivo, torneos o contra bots. Gratis, sin instalar nada.',
  'meta.shortDescription': 'Dos jugadores en una pantalla, torneos o bots. Gratis, sin instalar nada.',
  'meta.ogLocale': 'es_ES',
  'meta.about': 'Wobble Beach es vóley playa gratis en tu navegador. Juega contra bots en tres niveles, con un amigo en un mismo dispositivo, en torneos, en el modo carrera o en línea en partidos rápidos, contra amigos invitados y en duelos ranked. Sin instalar nada.',
} as const satisfies Record<keyof typeof deMeta, Msg>;
