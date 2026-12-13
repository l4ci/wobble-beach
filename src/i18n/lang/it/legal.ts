// Imprint and privacy links (#1378). Type imports only: scripts/gen-legal.mjs loads the de and en files directly in Node, which strips them.
import type { deLegal } from '../de/legal';
import type { Msg } from '../../types';
export const itLegal = {
  'legal.imprint': 'Note legali',
  'legal.privacy': 'Privacy',
  'legal.notice': 'Traduzione in inglese. Fa fede la versione tedesca.',
} as const satisfies Record<keyof typeof deLegal, Msg>;
