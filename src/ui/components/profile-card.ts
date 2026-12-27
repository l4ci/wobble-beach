import type { HeadToHead, PublicProfile, PublicProfileTurbo, RankedMode } from '@wobble/shared/protocol';
import { formatRating } from '../../config/display-format';
import { fmtTime } from '../../data/achievements';
import { t } from '../../i18n';
import { esc } from '../dom';
import { modeName } from './profile-rank';
import { flagOf } from './slot';
import { statTile } from './stat-tile';

/**
 * What the public profile card shows (#2325). `private` is the name of a profile its owner closed (the note under the own card says so); `not-found`, `loading` and `offline` carry only their status line, `offline` with Retry.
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

/** Win rate in whole percent, as the statistics screen writes it; a dash before the first match. */
const winRate = (s: PublicProfile['stats']): string => (s.matches ? `${Math.round(100 * s.wins / s.matches)} %` : '\u2013');

/** The six tiles of layout A (#2325 T2), every value one the server counts: matches, win rate, best streak, online wins, smashes, play time. */
function tiles(s: PublicProfile['stats']): string {
  const tile = (stat: string, icon: Parameters<typeof statTile>[2], value: string | number, label: string): string => statTile('stat', stat, icon, String(value), label);
  return `<div class="statgrid pcard-stats">${[
    tile('games', 'games', s.matches, t('screens.stat.games')),
    tile('winRate', 'rate', winRate(s), t('screens.stat.winRate')),
    tile('streak', 'streak', s.bestStreak, t('screens.stat.streak')),
    tile('onlineWins', 'net', s.onlineWins, t('ach.onlinewins.name')),
    tile('smashes', 'smash', s.smashes, t('screens.stat.smashes')),
    tile('time', 'clock', fmtTime(s.seconds), t('screens.stat.time')),
  ].join('')}</div>`;
}

const rankText = (rank: number | null): string => rank === null ? t('screens.publicProfile.unranked') : t('screens.profile.rank', { rank });
const levelPill = (p: PublicProfile): string => `<span class="pill pcard-level">${esc(t('screens.profile.level', { level: p.level }))}</span>`;

/** Name, level and rank pills and the rating of a shown profile. */
function head(p: PublicProfile): string {
  const rating = p.rating === null ? ''
    : `<p class="pcard-rating"><span class="pcard-rating-label">${esc(t('online.rating.label'))}</span> <b class="pcard-rating-value">${formatRating(p.rating)}</b>${p.provisional ? provMark() : ''}</p>`;
  return `${name(p.name, p.country)}<div class="rule-pills pcard-pills">${levelPill(p)}<span class="pill pcard-rank">${esc(rankText(p.rank))}</span></div>${rating}`;
}

/** A player with a Turbo rating (#2926): one box per rated mode, in place of the rank pill and the rating line. */
type TurboProfile = PublicProfile & { turbo: PublicProfileTurbo };
const hasTurbo = (p: PublicProfile): p is TurboProfile => p.turbo !== undefined && p.turbo.rating !== null;
const modeHead = (p: PublicProfile): string => `${name(p.name, p.country)}<div class="rule-pills pcard-pills">${levelPill(p)}</div>`;
function modeBoxes(p: TurboProfile): string {
  const box = (mode: RankedMode, { rating, provisional, rank }: PublicProfileTurbo): string => rating === null ? ''
    : `<li class="pcard-mode" data-mode="${mode}"><b class="pcard-mode-name">${esc(modeName(mode))}</b> <b class="pcard-mode-rank">${esc(rankText(rank))}</b> `
      + `<span class="pcard-mode-rating">${esc(t('online.rating.label'))} ${formatRating(rating)}${provisional ? ` \u00b7 ${esc(t('screens.publicProfile.provisional'))}` : ''}</span></li>`;
  return `<ul class="pcard-modes">${box('classic', p)}${box('turbo', p.turbo)}</ul>`;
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
  return `<p class="pcard-h2h" title="${words}"><span class="pcard-h2h-label">${esc(t('screens.publicProfile.headToHead'))}</span> `
    + `<b class="pcard-h2h-value" role="img" aria-label="${words}">${headToHeadText(p.score)}</b> `
    + `<span class="pcard-h2h-matches">\u00b7 ${esc(t('screens.publicProfile.headToHeadMatches', { n: p.score.won + p.score.lost }))}</span></p>`;
}

function body(model: ProfileCardModel): string {
  switch (model.state) {
    case 'public': return (hasTurbo(model.profile) ? modeHead : head)(model.profile) + headToHead(model.profile);
    case 'private': return name(model.name) + status(t('screens.publicProfile.private'));
    case 'not-found': return status(t('screens.publicProfile.notFound'));
    case 'loading': return status(t('screens.publicProfile.loading'));
    case 'offline': return status(t('screens.publicProfile.offline')) + `<button class="pcard-retry btn" type="button">${esc(t('screens.publicProfile.retry'))}</button>`;
  }
}

/**
 * The public profile card, layout A (#2325): the wobble slot on the left, name with flag, level and rank pills and the rating
 * on the right, the six statistics tiles below. Every state keeps the slot, so the card does not jump when the read arrives.
 * A public profile with a look gets a canvas in the slot (`canvas.pcard-look`, drawn by the screen with `drawProfileWobble`);
 * without one (a client from before T2 published the entry) the slot stays the neutral placeholder.
 */
export function profileCard(model: ProfileCardModel): string {
  const shown = model.state === 'public' ? model.profile : null;
  const look = !!shown?.look;
  return `<section class="pcard" data-state="${model.state}"${model.state === 'loading' ? ' aria-busy="true"' : ''}>`
    + `<div class="pcard-wobble${look ? ' drawn' : ''}" aria-hidden="true">${look ? '<canvas class="pcard-look"></canvas>' : ''}</div>`
    + `<div class="pcard-meta">${body(model)}</div>${shown && hasTurbo(shown) ? modeBoxes(shown) : ''}${shown ? tiles(shown.stats) : ''}</section>`;
}
