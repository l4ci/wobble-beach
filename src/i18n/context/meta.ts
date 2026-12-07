import type { deMeta } from '../lang/de/meta';

export const ctxMeta = {
  'meta.title': 'Browser tab title and link-preview title of the game. Plain text, no markup. Keep under 60 characters; the brand name "Wobble Beach" stays untranslated.',
  'meta.description': 'Search-engine and link-preview description of the whole game (HTML meta description). One or two sentences, keep under 160 characters. Say: local two-player, tournament, bots, free, no install.',
  'meta.shortDescription': 'Short link-preview description (social share card). One sentence fragment, keep under 100 characters. Same promise as meta.description, shorter.',
  'meta.ogLocale': 'Technical Open Graph locale code such as de_DE or en_US, not shown to players. Use the language_REGION tag of the target language.',
  'meta.imageAlt': 'Alt text of the link-preview image (og:image:alt), read by screen readers on social cards. Describes the picture: game logo, a blue and an orange player at a volleyball net on a sunny beach. Plain text, keep under 120 characters; "Wobble Beach" stays untranslated.',
} as const satisfies Record<keyof typeof deMeta, string>;
