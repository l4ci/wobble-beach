import type { deMeta } from '../de/meta';
import type { Msg } from '../../types';
export const itMeta = {
  'meta.title': 'Wobble Beach – Beach volley nel browser',
  'meta.description': 'Wobble Beach è beach volley nel browser: in due sullo stesso dispositivo, in torneo o contro i bot. Gratis e senza installare nulla.',
  'meta.shortDescription': 'In due su uno schermo, in torneo o contro i bot. Gratis e senza installare nulla.',
  'meta.ogLocale': 'it_IT',
  'meta.about': 'Wobble Beach è beach volley gratuito nel browser. Gioca contro i bot su tre livelli, in due sullo stesso dispositivo, in torneo, in carriera oppure online con partite rapide, contro amici invitati e in sfide ranked. Senza installare nulla.',
} as const satisfies Record<keyof typeof deMeta, Msg>;
