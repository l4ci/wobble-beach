import type { deMeta } from '../lang/de/meta';

export const ctxMeta = {
  'meta.title': 'Browser tab title and link-preview title of the game. Plain text, no markup. Keep under 60 characters; the brand name "Wobble Beach" stays untranslated.',
  'meta.description': 'Search-engine and link-preview description of the whole game (HTML meta description). One or two sentences, keep under 160 characters. Say: local two-player, tournament, bots, free, no install.',
  'meta.shortDescription': 'Short link-preview description (social share card). One sentence fragment, keep under 100 characters. Same promise as meta.description, shorter.',
  'meta.ogLocale': 'Technical Open Graph locale code such as de_DE or en_US, not shown to players. Use the language_REGION tag of the target language.',
  'meta.about': 'Short game description pre-rendered into the page HTML (noscript block): seen by visitors without JavaScript and by search engines. Two or three plain sentences, about 250 characters, no markup. Name the modes: bots at three levels, two players on one device, tournament, career, online (quick match, invited friends, ranked). End with: free, nothing to install.',
} as const satisfies Record<keyof typeof deMeta, string>;
