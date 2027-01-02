import { createCodeLoader } from '../ui/late-code';
import type { RatingAsk } from './rating-ask';
import type { RatingAskHost } from './rating-ask-card';

/** The question for a rating (#3096) in the first load: its code comes with the first finished match, after a failed load with the next one. */
export function ratingAskLoader(host: () => RatingAskHost): Pick<RatingAsk, 'started'> & { finished(): void } {
  const ask = createCodeLoader(() => import('./rating-ask-card').then(m => m.wireRatingAsk(host())));
  /** A start alone never fetches the code: only once a finished match asked for it. */
  let asked = false;
  return {
    finished() { asked = true; void ask.use(a => a.finished(), () => { asked = false; }).catch(() => {}); },
    started() { if (asked) void ask.use(a => { a.started(); }); },
  };
}
