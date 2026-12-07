import type { deMeta } from '../de/meta';
import type { Msg } from '../../types';

export const trMeta = {
  "meta.title": "Wobble Beach – Tarayıcıda plaj voleybolu",
  "meta.description": "Wobble Beach tarayıcıda oynanan plaj voleybolu: aynı cihazda ikili, turnuvada ya da botlara karşı. Ücretsiz, kurulum yok.",
  "meta.shortDescription": "Aynı cihazda ikili, turnuvada ya da botlara karşı. Ücretsiz, kurulum yok.",
  "meta.ogLocale": "tr_TR",
  "meta.about": "Wobble Beach, tarayıcında oynanan ücretsiz plaj voleybolu. Üç zorluk seviyesinde botlara karşı, aynı cihazda ikili, turnuvada, kariyer modunda ya da online oyna: hızlı maçlar, davet ettiğin arkadaşlar ve dereceli düellolar. Kurulum yok.",
} as const satisfies Record<keyof typeof deMeta, Msg>;
