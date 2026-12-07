import type { deMeta } from '../de/meta';
import type { Msg } from '../../types';

export const trMeta = {
  "meta.title": "Wobble Beach – Tarayıcıda plaj voleybolu",
  "meta.description": "Wobble Beach tarayıcıda oynanan plaj voleybolu: aynı cihazda ikili, turnuvada ya da botlara karşı. Ücretsiz, kurulum yok.",
  "meta.shortDescription": "Aynı cihazda ikili, turnuvada ya da botlara karşı. Ücretsiz, kurulum yok.",
  "meta.ogLocale": "tr_TR",
} as const satisfies Record<keyof typeof deMeta, Msg>;
