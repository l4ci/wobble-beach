import type { FeedbackRating } from '@wobble/shared/protocol';
import type { Session } from '../game/state';
import { loadLateTexts } from '../i18n';
import { visibleFeatures } from '../profile/features';
import { localStorageKv } from '../storage/local-storage-repository';
import { mountRatingAsk } from '../ui/components/rating-ask';
import { mayCome } from '../ui/home-arrangement';
import type { ScreenRouter } from '../ui/router';
import { accountApiOrigin } from './account-service';
import { feedbackOpen } from './feedback-service';
import { loadLateStyles } from './late-styles';
import { createRatingAsk, type RatingAsk } from './rating-ask';

export interface RatingAskHost {
  session: Pick<Session, 'match' | 'purist'>;
  router: Pick<ScreenRouter, 'visible' | 'onShown'>;
  /** Opens the form with this rating. */
  rate(rating: FeedbackRating): void;
}

/** The question for a rating (#3096) on the real home screen. Loads with the first finished match (`rating-ask-load.ts`). */
export function wireRatingAsk({ session, router, rate }: RatingAskHost): RatingAsk {
  const home = document.getElementById('m-step1')!, origin = accountApiOrigin(import.meta.env.VITE_API_ORIGIN, location.origin);
  const ask = createRatingAsk({
    kv: localStorageKv(), now: () => new Date(), rate,
    open: () => feedbackOpen({ origin, fetch: (url, init) => fetch(url, { referrerPolicy: 'no-referrer', ...init }) }),
    wanted: () => visibleFeatures(session).accountNudges,
    // Every dialog goes first.
    free: () => session.match.phase === 'menu' && router.visible() === 'm-step1' && mayCome('ratingCard') && !document.querySelector('dialog[open]'),
    load: async () => { await Promise.all([loadLateTexts(), loadLateStyles()]); return answer => mountRatingAsk(home, answer); },
  });
  // The menu draws its notices, and the playtest or the run goes on to its own screen, in the same turn after the home shows.
  router.onShown(id => { if (id === 'm-step1') queueMicrotask(ask.homeShown); });
  return ask;
}
