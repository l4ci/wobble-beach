import type { deReferral } from '../de/referral';
import type { Msg } from '../../types';

export const daReferral = {
  "referral.intro": "Del dit invitationslink. Når nogen opretter en konto med det og spiller et par kampe færdig, får I begge guld.",
  "referral.link": "Dit invitationslink",
  "referral.code": "Kode {code}",
  "referral.copy": "Kopiér link",
  "referral.share": "Del",
  "referral.shareTitle": "Spil Wobble Beach med mig",
  "referral.copied": "Invitationslink kopieret",
  "referral.copyFailed": "Kopiering mislykkedes. Prøv igen.",
  "referral.loading": "Indlæser invitationer …",
  "referral.error": "Invitationerne kunne ikke indlæses.",
  "referral.retry": "Prøv igen",
  "referral.list": "Inviterede spillere",
  "referral.empty": "Ingen er kommet med via dit link endnu.",
  "referral.unnamed": "Spiller uden navn",
  "referral.invited": "Inviteret {date}",
  "referral.games": "{games} af {needed} kampe",
  "referral.paid": "Guld modtaget",
  "referral.open": "I gang",
} as const satisfies Record<keyof typeof deReferral, Msg>;
