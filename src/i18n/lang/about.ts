import type { PublicLang } from '../registry';

/**
 * Short game description that `build/language-entries.ts` pre-renders into the noscript block of each
 * delivered page, in the page's own language: visitors without JavaScript and crawlers read it.
 * Build-only: the game never imports this module, so the texts cost no first-load bytes.
 * Translation context: two or three plain sentences, about 250 characters, no markup. Name the modes
 * (bots at three levels, two players on one device, tournament, career, online: quick match, invited
 * friends, ranked) and end with free, nothing to install.
 */
export const ABOUT = {
  de: 'Wobble Beach ist kostenloser Beach-Volleyball für deinen Browser. Spiel gegen Bots in drei Stufen, zu zweit an einem Gerät, im Turnier, in der Karriere oder online im Quick-Match, gegen eingeladene Freunde und in Ranked-Duellen. Ohne Installation.',
  en: 'Wobble Beach is free beach volleyball for your browser. Play against bots at three levels, with a friend on one device, in tournaments, in a career or online in quick matches, against invited friends and in ranked duels. Nothing to install.',
  es: 'Wobble Beach es vóley playa gratis en tu navegador. Juega contra bots en tres niveles, con un amigo en un mismo dispositivo, en torneos, en el modo carrera o en línea en partidos rápidos, contra amigos invitados y en duelos ranked. Sin instalar nada.',
  it: 'Wobble Beach è beach volley gratuito nel browser. Gioca contro i bot su tre livelli, in due sullo stesso dispositivo, in torneo, in carriera oppure online con partite rapide, contro amici invitati e in sfide ranked. Senza installare nulla.',
  pl: 'Wobble Beach to darmowa siatkówka plażowa w przeglądarce. Graj przeciw botom na trzech poziomach, we dwoje na jednym urządzeniu, w turnieju, w trybie kariery albo online: szybkie mecze, mecze z zaproszonymi znajomymi i pojedynki rankingowe. Bez instalacji.',
  fr: 'Wobble Beach, c’est du beach-volley gratuit dans ton navigateur. Joue contre des bots sur trois niveaux, à deux sur un même appareil, en tournoi, en carrière ou en ligne : matchs rapides, amis invités et duels classés. Sans installation.',
  tr: 'Wobble Beach, tarayıcında oynanan ücretsiz plaj voleybolu. Üç zorluk seviyesinde botlara karşı, aynı cihazda ikili, turnuvada, kariyer modunda ya da online oyna: hızlı maçlar, davet ettiğin arkadaşlar ve dereceli düellolar. Kurulum yok.',
  da: 'Wobble Beach er gratis beachvolley i din browser. Spil mod bots på tre niveauer, to spillere på én enhed, i turnering, i karrieren eller online: hurtigkampe, inviterede venner og ranglistedueller. Ingen installation.',
} as const satisfies Record<PublicLang, string>;
