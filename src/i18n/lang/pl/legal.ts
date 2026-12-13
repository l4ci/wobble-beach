// Imprint and privacy links (#1378). Type imports only: scripts/gen-legal.mjs loads the de and en files directly in Node, which strips them.
import type { deLegal } from '../de/legal';
import type { Msg } from '../../types';
export const plLegal = {
  'legal.imprint': 'Nota prawna',
  'legal.privacy': 'Prywatność',
  'legal.notice': 'Tłumaczenie na angielski. Wiążąca jest wersja niemiecka.',
} as const satisfies Record<keyof typeof deLegal, Msg>;
