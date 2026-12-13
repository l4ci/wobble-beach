// Imprint and privacy links (#1378). Type imports only: scripts/gen-legal.mjs loads the de and en files directly in Node, which strips them.
import type { deLegal } from '../de/legal';
import type { Msg } from '../../types';
export const esLegal = {
  'legal.imprint': 'Aviso legal',
  'legal.privacy': 'Privacidad',
  'legal.notice': 'Traducción al inglés. Prevalece la versión alemana.',
} as const satisfies Record<keyof typeof deLegal, Msg>;
