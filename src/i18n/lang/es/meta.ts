import type { deMeta } from '../de/meta';
import type { Msg } from '../../types';

export const esMeta = {
  'meta.title': 'Wobble Beach – Vóley playa en tu navegador',
  'meta.description': 'Wobble Beach es vóley playa en tu navegador: dos jugadores en un dispositivo, torneos o contra bots. Gratis, sin instalar nada.',
  'meta.shortDescription': 'Dos jugadores en una pantalla, torneos o bots. Gratis, sin instalar nada.',
  'meta.ogLocale': 'es_ES',
  'meta.imageAlt': 'Logotipo de Wobble Beach sobre un jugador azul y otro naranja junto a una red de vóley en una playa soleada',
} as const satisfies Record<keyof typeof deMeta, Msg>;
