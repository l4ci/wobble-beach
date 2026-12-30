import type { deReferral } from '../de/referral';
import type { Msg } from '../../types';

export const plReferral = {
  "referral.intro": "Udostępnij swój link z zaproszeniem. Gdy ktoś założy z nim konto i skończy kilka meczów, oboje dostaniecie złoto.",
  "referral.link": "Twój link z zaproszeniem",
  "referral.code": "Kod {code}",
  "referral.copy": "Kopiuj link",
  "referral.share": "Udostępnij",
  "referral.shareTitle": "Zagraj ze mną w Wobble Beach",
  "referral.copied": "Skopiowano link z zaproszeniem",
  "referral.copyFailed": "Nie udało się skopiować. Spróbuj ponownie.",
  "referral.loading": "Wczytywanie zaproszeń…",
  "referral.error": "Nie udało się wczytać zaproszeń.",
  "referral.retry": "Spróbuj ponownie",
  "referral.list": "Zaproszeni gracze",
  "referral.empty": "Nikt jeszcze nie dołączył przez twój link.",
  "referral.unnamed": "Gracz bez nazwy",
  "referral.invited": "Zaproszono {date}",
  "referral.games": "Mecze: {games} z {needed}",
  "referral.paid": "Złoto otrzymane",
  "referral.open": "W toku",
} as const satisfies Record<keyof typeof deReferral, Msg>;
