import type { Msg } from '../../types';

/** The invite list of the Friends screen (#3122). Late texts: see `late.ts`. */
export const deReferral = {
  "referral.intro": "Teile deinen Einladungslink. Eröffnet jemand damit ein Konto und beendet ein paar Matches, bekommt ihr beide Gold.",
  "referral.link": "Dein Einladungslink",
  "referral.code": "Code {code}",
  "referral.copy": "Link kopieren",
  "referral.share": "Teilen",
  "referral.shareTitle": "Spiel mit mir Wobble Beach",
  "referral.copied": "Einladungslink kopiert",
  "referral.copyFailed": "Kopieren fehlgeschlagen. Versuche es erneut.",
  "referral.loading": "Einladungen werden geladen …",
  "referral.error": "Einladungen konnten nicht geladen werden.",
  "referral.retry": "Erneut versuchen",
  "referral.list": "Eingeladene Spieler",
  "referral.empty": "Über deinen Link ist noch niemand dazugekommen.",
  "referral.unnamed": "Spieler ohne Namen",
  "referral.invited": "Eingeladen am {date}",
  "referral.games": "{games} von {needed} Matches",
  "referral.paid": "Gold erhalten",
  "referral.open": "Läuft",
} as const satisfies Record<string, Msg>;
