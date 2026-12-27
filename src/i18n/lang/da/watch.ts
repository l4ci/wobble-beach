import type { deWatch } from '../de/watch';
import type { Msg } from '../../types';
export const daWatch = {
  'watch.noneText': 'Start selv en. Så kan andre se dig spille.',
  'watch.failedText': 'Kampene kunne ikke indlæses.',
  'watch.full': 'Fuld',
  'watch.fullText': 'Alle pladser til denne kamp er optaget. Vælg en anden.',
  'watch.open': 'Se',
  'watch.private': 'Privat · ven',
  'watch.live': 'Live',
  'watch.connecting': 'Forbinder til kampen …',
  'watch.waiting': 'Venter på spillerne …',
  'watch.ended': 'Kampen er slut',
  'watch.endedText': 'Kampen sluttede før tid.',
  'watch.rematchText': 'Spiller de igen, ser du også den kamp.',
  'watch.unavailable': 'Ikke længere live',
  'watch.unavailableText': 'Du kan ikke længere se denne kamp.',
  'watch.lost': 'Forbindelsen er tabt',
  'watch.lostText': 'Tjek din internetforbindelse.',
  'watch.others': 'Andre kampe',
} as const satisfies Record<keyof typeof deWatch, Msg>;
