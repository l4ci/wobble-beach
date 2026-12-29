import type { ProfileStats } from '../../config/types';
import type { BeachMotif } from '../../render/beach-picture';
import type { BeachSky } from '../../render/beach';
import { fmtTime } from '../../data/achievements';
import { t } from '../../i18n';
import { esc } from '../dom';
import { beachPicture } from './beach-picture';
import { statIcon } from './stat-icons';
import { statTile } from './stat-tile';

/** Whether the profile has anything to show: a finished match, or what a match without a result (a paused or an ended one) counted. */
export const hasStats = (st: ProfileStats): boolean => st.games > 0 || st.seconds > 0 || st.touches > 0 || st.points + st.pointsAgainst > 0;

/** A value whose font shrinks with its length: `--n` is the character count, as in `statTile`. */
const fitted = (value: string | number): string => `<b style="--n:${String(value).length}">${value}</b>`;

/** The share of the wins in the decided matches. The numbers stand below it, so the bar itself is decoration. */
function bar({ wins, losses }: ProfileStats): string {
  const decided = wins + losses, state = !decided ? ' none' : losses ? '' : ' all';
  return `<div class="st-bar${state}" aria-hidden="true">${wins ? `<i style="width:${100 * wins / decided}%"></i>` : ''}</div>`;
}

function hero(st: ProfileStats): string {
  const word = t('screens.stats.wins', { n: st.wins });
  // The word stands at .8 of the size of the number: --n is the length of both in digits of the number.
  const size = String(st.wins).length + 0.3 + word.length * 0.9;
  return beachPicture({ frame: 'wide', sky: 'online', figures: 1, className: 'st-hero', content: `<div class="st-main">`
    + `<p class="st-wins" data-stat="wins" style="--n:${size.toFixed(2)}"><b>${st.wins}</b> <span>${esc(word)}</span></p>${bar(st)}`
    + `<p class="st-key"><span>${esc(t('screens.stats.won', { pct: st.games ? Math.min(100, Math.round(100 * st.wins / st.games)) : 0 }))}</span>`
    + `<span>${esc(t('screens.stats.lost', { n: st.losses }))}</span></p></div>` });
}

function chips(st: ProfileStats): string {
  const chip = (stat: string, content: string): string => `<span class="st-chip" data-stat="${stat}">${content}</span>`;
  return `<div class="st-chips">${chip('games', `<b>${st.games}</b> ${esc(t('screens.stats.games', { n: st.games }))}`)}`
    + chip('streak', `${esc(t('screens.stat.streak'))} <b>${st.bestStreak}</b>`)
    + `${chip('time', `${statIcon('clock')}<b class="st-time">${fmtTime(st.seconds)}</b> <span class="st-played">${esc(t('screens.stats.played'))}</span>`)}</div>`;
}

const section = (id: string, title: string, body: string): string =>
  `<section class="st-sect" data-g="${id}" aria-labelledby="sth-${id}"><h3 class="st-head" id="sth-${id}">${esc(title)}</h3>${body}</section>`;

const play = (st: ProfileStats): string => section('play', t('screens.statGroup.play'), `<div class="st-tiles">${
  statTile('stat', 'points', 'points', `${st.points} : ${st.pointsAgainst}`, t('screens.stat.points'))}${
  statTile('stat', 'smashes', 'smash', String(st.smashes), t('screens.stat.smashes'))}${
  statTile('stat', 'rally', 'rally', String(st.longestRally), t('screens.stat.rally'))}${
  statTile('stat', 'touches', 'touches', String(st.touches), t('screens.stat.touches'))}</div>`);

function wins(st: ProfileStats): string {
  const win = (stat: string, sky: BeachSky, motif: BeachMotif, n: number, label: string): string =>
    `<div class="st-win" data-stat="${stat}">${beachPicture({ frame: 'tile', sky, motif })}${fitted(n)}<span>${esc(label)}</span></div>`;
  return section('wins', t('screens.statGroup.wins'), `<div class="st-winlist">${
    win('botEasy', 'solo', 'botEasy', st.botWins[0], t('screens.stats.botEasy'))}${
    win('botMedium', 'solo', 'botMedium', st.botWins[1], t('screens.stats.botMedium'))}${
    win('botHard', 'solo', 'botHard', st.botWins[2], t('screens.stats.botHard'))}${
    win('online', 'online', 'globe', st.onlineWins ?? 0, t('menu.online.title'))}${
    win('tournaments', 'local', 'trophy', st.tournamentWins, t('screens.stats.tournaments', { n: st.tournaments }))}</div>`);
}

/**
 * The statistics (#2881): the wins beside the player's wobble, three chips, then points and rallies and the wins by opponent.
 * The caller paints the pictures (`paintBeachPictures`) with the one look of the hero.
 */
export const statsOverviewHtml = (st: ProfileStats): string => hero(st) + chips(st) + play(st) + wins(st);

/** The screen of a player without a match. `play` offers the way to the Play menu (`#st-play`); over a paused match there is none. */
export const statsEmptyHtml = (play: boolean): string => beachPicture({ frame: 'wide', sky: 'online', figures: 1, className: 'st-hero st-empty' })
  + `<h3 class="st-none">${esc(t('screens.stats.emptyTitle'))}</h3><p class="st-none-text">${esc(t('screens.stats.emptyText'))}</p>`
  + (play ? `<div class="st-act"><button class="btn primary" id="st-play" type="button">${esc(t('screens.stats.play'))}</button></div>` : '');
