import type { deMeta } from '../de/meta';
import type { Msg } from '../../types';

export const frMeta = {
  "meta.title": "Wobble Beach – Le beach-volley dans ton navigateur",
  "meta.description": "Wobble Beach, c’est du beach-volley dans ton navigateur : à deux en local, en tournoi ou contre des bots. Gratuit, sans installation.",
  "meta.shortDescription": "À deux sur un écran, en tournoi ou contre des bots. Gratuit, sans installation.",
  "meta.ogLocale": "fr_FR",
  "meta.about": "Wobble Beach, c’est du beach-volley gratuit dans ton navigateur. Joue contre des bots sur trois niveaux, à deux sur un même appareil, en tournoi, en carrière ou en ligne : matchs rapides, amis invités et duels classés. Sans installation."
} as const satisfies Record<keyof typeof deMeta, Msg>;
