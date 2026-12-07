import type { deMeta } from '../de/meta';
import type { Msg } from '../../types';

export const plMeta = {
  'meta.title': "Wobble Beach – siatkówka plażowa w przeglądarce",
  'meta.description': "Wobble Beach to siatkówka plażowa w przeglądarce: graj we dwoje na jednym urządzeniu, w turnieju lub przeciw botom. Za darmo, bez instalacji.",
  'meta.shortDescription': "Graj we dwoje na jednym urządzeniu, w turnieju lub przeciw botom. Za darmo, bez instalacji.",
  'meta.ogLocale': "pl_PL",
  'meta.about': "Wobble Beach to darmowa siatkówka plażowa w przeglądarce. Graj przeciw botom na trzech poziomach, we dwoje na jednym urządzeniu, w turnieju, w trybie kariery albo online: szybkie mecze, mecze z zaproszonymi znajomymi i pojedynki rankingowe. Bez instalacji.",
} as const satisfies Record<keyof typeof deMeta, Msg>;
