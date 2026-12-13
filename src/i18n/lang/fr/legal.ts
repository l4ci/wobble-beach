// Imprint and privacy links (#1378). Type imports only: scripts/gen-legal.mjs loads the de and en files directly in Node, which strips them.
import type { deLegal } from '../de/legal';
import type { Msg } from '../../types';
export const frLegal = {
  'legal.imprint': 'Mentions légales',
  'legal.privacy': 'Confidentialité',
  'legal.notice': 'Traduction anglaise. Seule la version allemande fait foi.',
} as const satisfies Record<keyof typeof deLegal, Msg>;
