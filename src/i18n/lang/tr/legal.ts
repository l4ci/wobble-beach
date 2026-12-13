// Imprint and privacy links (#1378). Type imports only: scripts/gen-legal.mjs loads the de and en files directly in Node, which strips them.
import type { deLegal } from '../de/legal';
import type { Msg } from '../../types';
export const trLegal = {
  'legal.imprint': 'Künye',
  'legal.privacy': 'Gizlilik',
  'legal.notice': 'İngilizce çeviri. Bağlayıcı olan Almanca metindir.',
} as const satisfies Record<keyof typeof deLegal, Msg>;
