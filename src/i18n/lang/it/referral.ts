import type { deReferral } from '../de/referral';
import type { Msg } from '../../types';

export const itReferral = {
  "referral.intro": "Condividi il tuo link di invito. Se qualcuno apre un account con il link e finisce qualche partita, ricevete oro entrambi.",
  "referral.link": "Il tuo link di invito",
  "referral.code": "Codice {code}",
  "referral.copy": "Copia link",
  "referral.share": "Condividi",
  "referral.shareTitle": "Gioca con me a Wobble Beach",
  "referral.copied": "Link di invito copiato",
  "referral.copyFailed": "Copia non riuscita. Riprova.",
  "referral.loading": "Caricamento inviti…",
  "referral.error": "Impossibile caricare gli inviti.",
  "referral.retry": "Riprova",
  "referral.list": "Giocatori invitati",
  "referral.empty": "Nessuno si è ancora unito con il tuo link.",
  "referral.unnamed": "Giocatore senza nome",
  "referral.invited": "Invitato il {date}",
  "referral.games": "{games} di {needed} partite",
  "referral.paid": "Oro ricevuto",
  "referral.open": "In corso",
} as const satisfies Record<keyof typeof deReferral, Msg>;
