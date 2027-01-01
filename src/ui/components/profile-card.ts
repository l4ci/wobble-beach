import type { HeadToHead, PublicProfile, PublicProfileTurbo, RankedMode } from '@wobble/shared/protocol';
import { formatRating } from '../../config/display-format';
import { t } from '../../i18n';
import { esc } from '../dom';
import { heroTag, profileHero } from './profile-hero';
import { modeName } from './profile-rank';
import { numberTile, profileNumbers } from './stats-overview';

/**
 * What the public profile card shows (#2325). `private` is the name of a profile its owner closed (the note under the own card says so); `not-found`, `loading` and `offline` carry only their status line, `offline` with Retry.
 */
export type ProfileCardModel =
  | { state: 'public'; profile: PublicProfile }
  | { state: 'private'; name: string }
  | { state: 'not-found' }
  | { state: 'loading' }
  | { state: 'offline' };

const status = (text: string): string => `<p class="pcard-status" role="status" aria-live="polite">${esc(text)}</p>`;
const ratingText = (rating: number, provisional: boolean): string =>
  formatRating(rating) + (provisional ? `<abbr class="lb-prov" title="${esc(t('screens.leaderboard.provisional'))}">?</abbr>` : '');

/** Rank and rating of the one mode a player knows; the label of an unrated player says that there is no rank. */
function standing({ rank, rating, provisional }: PublicProfile): string[] {
  const place = rank === null ? t('screens.publicProfile.unranked') : t('screens.profile.rank', { rank });
  return [heroTag(esc(place), { className: 'me-rank' }), ...(rating === null ? [] : [heroTag(`${esc(t('online.rating.label'))} ${ratingText(rating, provisional)}`, { className: 'pcard-rating' })])];
}

/** A player with a Turbo rating (#2926): one label per rated mode with its rank and rating. A dash stands for no rank, so the label fits a narrow phone. */
function modeStandings(p: PublicProfile, turbo: PublicProfileTurbo): string[] {
  const label = (mode: RankedMode, { rank, rating, provisional }: PublicProfileTurbo): string[] => rating === null ? []
    : [heroTag(`${esc(t('screens.profile.rankIn', { mode: modeName(mode), rank: rank ?? '\u2013' }))} \u00b7 ${ratingText(rating, provisional)}`,
      { className: `me-rank pcard-${mode}`, title: rank === null ? t('screens.publicProfile.unranked') : '' })];
  return [...label('classic', p), ...label('turbo', turbo)];
}

/** A head-to-head score (#2329) as `won : lost`, the reader's wins first; the friend row and the card write it alike. */
export const headToHeadText = (s: HeadToHead): string => `${s.won} : ${s.lost}`;

/**
 * The head-to-head line of a friend's profile (#2329): label, `won : lost` and the number of matches (no draws: won + lost).
 * The server sends `score` only to a friend; without it (stranger, guest) the card has no line.
 */
function headToHead(p: PublicProfile): string {
  if (!p.score) return '';
  const words = esc(t('screens.friends.scoreLabel', { won: p.score.won, lost: p.score.lost, name: p.name }));
  return `<p class="menu-card pcard-h2h" title="${words}"><span class="pcard-h2h-label">${esc(t('screens.publicProfile.headToHead'))}</span> `
    + `<b class="pcard-h2h-value" role="img" aria-label="${words}">${headToHeadText(p.score)}</b> `
    + `<span class="pcard-h2h-matches">\u00b7 ${esc(t('screens.publicProfile.headToHeadMatches', { n: p.score.won + p.score.lost }))}</span></p>`;
}

/** The numbers the server counts. It sends no losses; every match has a winner, so they are the matches without a win. */
const numbers = ({ matches, wins, bestStreak, onlineWins, smashes, seconds }: PublicProfile['stats']): string =>
  profileNumbers({ games: matches, wins, losses: Math.max(0, matches - wins), bestStreak, seconds }, numberTile('smashes', smashes, t('screens.stat.smashes')) + numberTile('online', onlineWins, t('ach.onlinewins.name')));

function hero(model: ProfileCardModel): string {
  const page = (parts: Partial<Parameters<typeof profileHero>[0]>): string => profileHero({ figure: false, className: 'pcard-hero', ...parts });
  switch (model.state) {
    case 'public': {
      const p = model.profile, level = heroTag(esc(t('screens.profile.level', { level: p.level })));
      const ranks = p.turbo && p.turbo.rating !== null ? modeStandings(p, p.turbo) : standing(p);
      return page({ name: p.name, country: p.country, tags: [level, ...ranks], figure: true });
    }
    case 'private': return page({ name: model.name, figure: true, below: status(t('screens.publicProfile.private')) });
    case 'not-found': return page({ below: status(t('screens.publicProfile.notFound')) });
    case 'loading': return page({ below: status(t('screens.publicProfile.loading')) });
    case 'offline': return page({ below: status(t('screens.publicProfile.offline')) + `<button class="pcard-retry btn" type="button">${esc(t('screens.publicProfile.retry'))}</button>` });
  }
}

/**
 * The public profile of a player (#2325) in the look of My profile (#3138): the beach with name, flag, level, rank and rating, then the
 * score against a friend, the results and the number tiles. Every state has the picture, so it keeps its place when the read arrives. A
 * wobble stands on it for a player (#3258): in the published outfit, else the plain one (`beachPart` draws it).
 */
export function profileCard(model: ProfileCardModel): string {
  const shown = model.state === 'public' ? model.profile : null;
  return `<section class="pcard" data-state="${model.state}"${model.state === 'loading' ? ' aria-busy="true"' : ''}>${hero(model)}${shown ? headToHead(shown) + numbers(shown.stats) : ''}</section>`;
}
