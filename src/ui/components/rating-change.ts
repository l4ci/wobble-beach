import type { RankedMode } from '@wobble/shared/protocol';
import type { OnlineRating } from '../../config/online-view';
import { formatRating } from '../../config/display-format';
import { t } from '../../i18n';
import { esc } from '../dom';
import { modeName } from './profile-rank';

/**
 * The rating change at the end of a ranked online match (#1424): ONE element, so a restyle of the end screen only restyles this.
 * The numbers are the server's; the delta is `after - before`, for display only.
 */
export type RatingDelta = { text: string; tone: 'gain' | 'loss' | 'even' };
export type RatingRowModel =
  | { kind: 'none' }
  | { kind: 'pending' | 'unrated' | 'unknown'; text: string }
  | { kind: 'rated' | 'first'; text: string; label: string; before: string | null; after: string; delta: RatingDelta | null; provisional: boolean };

/** Plain digits, no grouping (as the leaderboard prints them); U+2212 for a loss, ±0 for none. */
const deltaOf = (before: number, after: number): RatingDelta => {
  const d = Math.round(after) - Math.round(before);
  return d > 0 ? { text: `+${formatRating(d)}`, tone: 'gain' } : d < 0 ? { text: `−${formatRating(-d)}`, tone: 'loss' } : { text: '±0', tone: 'even' };
};

/** `none` in an unrated match (`MatchPolicy.rated`); `pending` until the seat reports; the digits only appear in `rated` and `first`. `mode` (#2926): the ranked mode the label names, on a server with two. */
export function ratingRowModel(rated: boolean, rating: OnlineRating | null | undefined, mode: RankedMode | null = null): RatingRowModel {
  if (!rated) return { kind: 'none' };
  switch (rating?.kind) {
    case undefined: case 'pending': return { kind: 'pending', text: t('online.rating.pending') };
    case 'unrated': return { kind: 'unrated', text: t('online.rating.noChange') };
    case 'unknown': return { kind: 'unknown', text: t('online.rating.unknown') };
    case 'rated': {
      const first = rating.before === null;
      const label = mode ? t(first ? 'online.rating.firstIn' : 'online.rating.labelIn', { mode: modeName(mode) }) : t(first ? 'online.rating.first' : 'online.rating.label');
      const before = first ? null : formatRating(rating.before!), after = formatRating(rating.after);
      const delta = first ? null : deltaOf(rating.before!, rating.after);
      const text = [label, ...(before === null ? [after] : [before, '→', after]), ...(rating.provisional ? ['?'] : [])].join(' ') + (delta ? ` ${delta.text}` : '');
      return { kind: first ? 'first' : 'rated', text, label, before, after, delta, provisional: rating.provisional };
    }
  }
}

const provMark = (): string => `<abbr class="lb-prov" title="${esc(t('screens.leaderboard.provisional'))}">?</abbr>`;

/** The inner markup of the row: the numbers in `.rv`, the change in the `.delta` pill. */
export function ratingRowHtml(m: RatingRowModel): string {
  if (m.kind === 'none') return '';
  if (m.kind !== 'rated' && m.kind !== 'first') return `<span class="rl">${esc(m.text)}</span>`;
  const prov = m.provisional ? provMark() : '';
  const nums = m.before === null ? `<span class="rv" data-n="after">${esc(m.after)}</span>${prov}`
    : `<span class="rv" data-n="before">${esc(m.before)}</span><span class="arrow" aria-hidden="true"> → </span><span class="rv" data-n="after">${esc(m.after)}</span>${prov}`;
  const delta = m.delta ? ` <span class="delta${m.delta.tone === 'loss' ? ' neg' : m.delta.tone === 'even' ? ' even' : ''}">${esc(m.delta.text)}</span>` : '';
  return `<span class="rl">${esc(m.label)}</span> ${nums}${delta}`;
}

/** Fills the one mount element; the markup is only replaced when it changes (the end screen renders every frame). */
export function renderRatingChange(el: HTMLElement, m: RatingRowModel): void {
  const html = ratingRowHtml(m);
  if (el.dataset.rating !== html) { el.dataset.rating = html; el.innerHTML = html; }
  if (el.hidden !== (m.kind === 'none')) el.hidden = m.kind === 'none';
  el.dataset.state = m.kind;
}
