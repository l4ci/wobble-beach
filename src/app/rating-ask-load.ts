import type { RatingAsk } from './rating-ask';
import type { RatingAskHost } from './rating-ask-card';

/** The question for a rating (#3096) in the first load: its code comes with the first finished match, after a failed load with the next one. */
export function ratingAskLoader(host: () => RatingAskHost): Pick<RatingAsk, 'started'> & { finished(): void } {
  let ask: Promise<RatingAsk> | null = null;
  return {
    finished() { (ask ??= import('./rating-ask-card').then(m => m.wireRatingAsk(host()))).then(a => a.finished(), () => { ask = null; }).catch(() => {}); },
    started() { ask?.then(a => { a.started(); }, () => {}); },
  };
}
