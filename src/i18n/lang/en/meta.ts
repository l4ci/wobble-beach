import type { deMeta } from '../de/meta';
import type { Msg } from '../../types';

export const enMeta = {
  'meta.title': 'Wobble Beach – Beach Volleyball in Your Browser',
  'meta.description': 'Wobble Beach is beach volleyball in your browser: local two-player, tournaments or against bots. Free, no install needed.',
  'meta.shortDescription': 'Two players on one screen, tournaments or bots. Free, no install needed.',
  'meta.ogLocale': 'en_US',
  'meta.about': 'Wobble Beach is free beach volleyball for your browser. Play against bots at three levels, with a friend on one device, in tournaments, in a career or online in quick matches, against invited friends and in ranked duels. Nothing to install.',
} as const satisfies Record<keyof typeof deMeta, Msg>;
