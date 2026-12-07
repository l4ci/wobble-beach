import type { deMeta } from '../de/meta';
import type { Msg } from '../../types';

export const plMeta = {
  'meta.title': "Wobble Beach – siatkówka plażowa w przeglądarce",
  'meta.description': "Wobble Beach to siatkówka plażowa w przeglądarce: graj we dwoje na jednym urządzeniu, w turnieju lub przeciw botom. Za darmo, bez instalacji.",
  'meta.shortDescription': "Graj we dwoje na jednym urządzeniu, w turnieju lub przeciw botom. Za darmo, bez instalacji.",
  'meta.ogLocale': "pl_PL",
} as const satisfies Record<keyof typeof deMeta, Msg>;
