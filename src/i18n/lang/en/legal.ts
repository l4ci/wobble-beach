// Imprint and privacy links (#1378). Type imports only: scripts/gen-legal.mjs loads the de and en files directly in Node, which strips them.
import type { deLegal } from '../de/legal';
import type { Msg } from '../../types';
export const enLegal = {
  'legal.imprint': 'Imprint',
  'legal.privacy': 'Privacy',
  'legal.notice': 'English translation. The German version governs.',
} as const satisfies Record<keyof typeof deLegal, Msg>;
