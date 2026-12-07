import type { PublicLang } from '../registry';

/**
 * Alt text of the link-preview image (`og:image:alt`), which `build/language-entries.ts` writes into each
 * delivered page in the page's own language. Social cards and their screen readers read the served HTML.
 * Build-only: the game never imports this module, so the texts cost no first-load bytes.
 * Translation context: describe the picture (game logo, a blue and an orange player at a volleyball net on
 * a sunny beach). Plain text, under 120 characters; "Wobble Beach" stays untranslated.
 */
export const IMAGE_ALT = {
  de: 'Wobble-Beach-Logo über einer blauen und einer orangen Wackelfigur an einem Volleyballnetz am sonnigen Strand',
  en: 'Wobble Beach logo above a blue and an orange wobbly player at a volleyball net on a sunny beach',
  es: 'Logotipo de Wobble Beach sobre un jugador azul y otro naranja junto a una red de vóley en una playa soleada',
  it: 'Logo di Wobble Beach sopra un giocatore blu e uno arancione accanto a una rete da pallavolo su una spiaggia soleggiata',
  pl: 'Logo Wobble Beach nad niebieskim i pomarańczowym graczem przy siatce do siatkówki na słonecznej plaży',
  fr: 'Logo de Wobble Beach, un joueur bleu et un joueur orange près d’un filet de volley sur une plage ensoleillée',
  tr: 'Güneşli bir plajda voleybol filesinin yanında mavi ve turuncu bir oyuncunun üzerinde Wobble Beach logosu',
  da: 'Wobble Beach-logo over en blå og en orange spiller ved et volleybolnet på en solrig strand',
} as const satisfies Record<PublicLang, string>;
