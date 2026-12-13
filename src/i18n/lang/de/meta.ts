import type { Msg } from '../../types';
/** Page head data (title, description, locale); `build/language-entries.ts` writes them into each delivered page, `app/language.ts` sets the active language. */
export const deMeta = {
  'meta.title': 'Wobble Beach – Beach-Volleyball im Browser',
  'meta.description': 'Wobble Beach ist Beach-Volleyball im Browser: lokal zu zweit, im Turnier oder gegen Bots. Kostenlos und ohne Installation.',
  'meta.shortDescription': 'Lokal zu zweit, im Turnier oder gegen Bots. Kostenlos und ohne Installation.',
  'meta.ogLocale': 'de_DE',
} as const satisfies Record<string, Msg>;
