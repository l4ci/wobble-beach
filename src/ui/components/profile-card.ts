import type { PublicProfile } from '@wobble/shared/protocol';
import { formatRating } from '../../config/display-format';
import { t } from '../../i18n';
import { esc } from '../dom';
import { flagOf } from './slot';

/**
 * What the public profile card shows (#2325). `private` is the name of a profile its owner closed (T3: the screen does not
 * reach it yet); `not-found`, `loading` and `offline` carry only their status line, `offline` with Retry.
 */
export type ProfileCardModel =
  | { state: 'public'; profile: PublicProfile }
  | { state: 'private'; name: string }
  | { state: 'not-found' }
  | { state: 'loading' }
  | { state: 'offline' };

const provMark = (): string => `<abbr class="lb-prov" title="${esc(t('screens.leaderboard.provisional'))}">?</abbr>`;
const name = (text: string, country?: string): string => `<h2 class="pcard-name">${esc(text)}${country === undefined ? '' : ` ${flagOf(country)}`}</h2>`;
const status = (text: string): string => `<p class="pcard-status" role="status" aria-live="polite">${esc(text)}</p>`;

function body(model: ProfileCardModel): string {
  switch (model.state) {
    case 'public': {
      const p = model.profile;
      const rank = p.rank === null ? t('screens.publicProfile.unranked') : t('screens.profile.rank', { rank: p.rank });
      const rating = p.rating === null ? ''
        : `<p class="pcard-rating"><span class="pcard-rating-label">${esc(t('online.rating.label'))}</span> <b class="pcard-rating-value">${formatRating(p.rating)}</b>${p.provisional ? provMark() : ''}</p>`;
      return name(p.name, p.country)
        + `<div class="rule-pills pcard-pills"><span class="pill pcard-level">${esc(t('screens.profile.level', { level: p.level }))}</span>`
        + `<span class="pill pcard-rank">${esc(rank)}</span></div>${rating}`;
    }
    case 'private': return name(model.name) + status(t('screens.publicProfile.private'));
    case 'not-found': return status(t('screens.publicProfile.notFound'));
    case 'loading': return status(t('screens.publicProfile.loading'));
    case 'offline': return status(t('screens.publicProfile.offline')) + `<button class="pcard-retry btn" type="button">${esc(t('screens.publicProfile.retry'))}</button>`;
  }
}

/**
 * The public profile card, layout A (#2325): the wobble slot on the left (a neutral placeholder until T2 draws the player),
 * name with flag, level and rank pills and the rating on the right. Every state keeps the slot, so the card does not jump
 * when the read arrives.
 */
export function profileCard(model: ProfileCardModel): string {
  return `<section class="pcard" data-state="${model.state}"${model.state === 'loading' ? ' aria-busy="true"' : ''}>`
    + `<div class="pcard-wobble" aria-hidden="true"></div><div class="pcard-meta">${body(model)}</div></section>`;
}
