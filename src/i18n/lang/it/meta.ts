import type { deMeta } from '../de/meta';
import type { Msg } from '../../types';
export const itMeta = {
  'meta.title': 'Wobble Beach – Beach volley nel browser',
  'meta.description': 'Wobble Beach è beach volley nel browser: in due sullo stesso dispositivo, in torneo o contro i bot. Gratis e senza installare nulla.',
  'meta.shortDescription': 'In due su uno schermo, in torneo o contro i bot. Gratis e senza installare nulla.',
  'meta.ogLocale': 'it_IT',
  'meta.imageAlt': 'Logo di Wobble Beach sopra un giocatore blu e uno arancione accanto a una rete da pallavolo su una spiaggia soleggiata',
} as const satisfies Record<keyof typeof deMeta, Msg>;
