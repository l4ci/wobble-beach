import { FEEDBACK_RATINGS, type FeedbackRating } from '@wobble/shared/protocol';
import { applyI18n } from '../i18n-dom';
import { ratingButton } from './rating-faces';

/** The game asks for a rating by itself (#3096): a card on the home screen above the event and Again. PLAY and the buttons stay free, and nothing waits for an answer. */
export function mountRatingAsk(home: HTMLElement, answer: { rate(rating: FeedbackRating): void; later(): void }): { remove(): void } {
  const line = document.createElement('div');
  line.className = 'ra-line';
  line.innerHTML = `<div class="ra-card" role="group" aria-labelledby="ra-ask">
      <h2 class="section-head" id="ra-ask" data-i18n="feedback.ask"></h2>
      <div class="fb-faces">${FEEDBACK_RATINGS.map(n => ratingButton(n, `ra-rate-${n}`)).join('')}</div>
      <button type="button" id="ra-later" data-i18n="feedback.notNow"></button>
    </div>`;
  home.querySelector('.home-quick')!.prepend(line);
  applyI18n(line);
  for (const n of FEEDBACK_RATINGS) line.querySelector(`#ra-rate-${n}`)!.addEventListener('click', () => answer.rate(n));
  line.querySelector('#ra-later')!.addEventListener('click', () => answer.later());
  return {
    remove() {
      const focused = line.contains(document.activeElement);
      line.remove();
      if (focused) home.querySelector<HTMLElement>('#m-playbig')!.focus();   // the keyboard and the gamepad go on from there
    },
  };
}
