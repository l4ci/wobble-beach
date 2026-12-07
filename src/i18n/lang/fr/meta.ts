import type { deMeta } from '../de/meta';
import type { Msg } from '../../types';

export const frMeta = {
  "meta.title": "Wobble Beach – Le beach-volley dans ton navigateur",
  "meta.description": "Wobble Beach, c’est du beach-volley dans ton navigateur : à deux en local, en tournoi ou contre des bots. Gratuit, sans installation.",
  "meta.shortDescription": "À deux sur un écran, en tournoi ou contre des bots. Gratuit, sans installation.",
  "meta.ogLocale": "fr_FR",
  "meta.imageAlt": "Logo de Wobble Beach, un joueur bleu et un joueur orange près d’un filet de volley sur une plage ensoleillée",
} as const satisfies Record<keyof typeof deMeta, Msg>;
