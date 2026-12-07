import type { deMeta } from '../de/meta';
import type { Msg } from '../../types';

export const enMeta = {
  'meta.title': 'Wobble Beach – Beach Volleyball in Your Browser',
  'meta.description': 'Wobble Beach is beach volleyball in your browser: local two-player, tournaments or against bots. Free, no install needed.',
  'meta.shortDescription': 'Two players on one screen, tournaments or bots. Free, no install needed.',
  'meta.ogLocale': 'en_US',
} as const satisfies Record<keyof typeof deMeta, Msg>;
