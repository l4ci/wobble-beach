// Imprint and privacy links (#1378). Type imports only: scripts/gen-legal.mjs loads the de and en files directly in Node, which strips them.
import type { Msg } from '../../types';
export const deLegal = {
  'legal.imprint': 'Impressum',
  'legal.privacy': 'Datenschutz',
  'legal.notice': 'Englische Übersetzung. Maßgeblich ist die deutsche Fassung.',
} as const satisfies Record<string, Msg>;
