import type { ProfileStats } from '../../config/types';
import { fmtTime } from '../../data/achievements';
import { t } from '../../i18n';
import { esc } from '../dom';
import { cardRow, sectionHeading, settingCard } from './setting-card';
import { softHyphen } from './stat-tile';

/** Whether the profile has anything to show: a finished match, or what a match without a result (a paused or an ended one) counted. */
const hasStats = (st: ProfileStats): boolean => st.games > 0 || st.seconds > 0 || st.touches > 0 || st.points + st.pointsAgainst > 0;

/** The share of the wins in the decided matches. The numbers stand around it, so the bar itself is decoration. */
function bar({ wins, losses }: ProfileStats): string {
  const decided = wins + losses, state = !decided ? ' none' : losses ? '' : ' all';
  return `<div class="st-bar${state}" aria-hidden="true">${wins ? `<i style="width:${100 * wins / decided}%"></i>` : ''}</div>`;
}

/** Wins and losses with the bar between them and the match facts. A Bonus Run counts a win without a match, so the rate stops at 100 % (#3099). */
function record(st: ProfileStats): string {
  const rate = st.games ? Math.min(100, Math.round(100 * st.wins / st.games)) : 0;
  const fact = (stat: string, content: string): string => `<span data-stat="${stat}">${content}</span>`;
  return `<div class="menu-card st-record"><p class="st-result">${
    fact('wins', `<b>${st.wins}</b> ${esc(t('screens.stats.wins', { n: st.wins }))}`)}${
    fact('losses', `<b>${st.losses}</b> ${esc(t('screens.stats.losses', { n: st.losses }))}`)}</p>${bar(st)}<p class="st-facts">${
    fact('rate', esc(t('screens.stats.won', { pct: rate })))}${
    fact('games', `<b>${st.games}</b> ${esc(t('screens.stats.games', { n: st.games }))}`)}${
    fact('streak', `${esc(t('screens.stat.streak'))} <b>${st.bestStreak}</b>`)}${
    fact('time', `<b>${fmtTime(st.seconds)}</b> ${esc(t('screens.stats.played'))}`)}</p></div>`;
}

/** A number nobody can tap: no lower edge. The value shrinks with its length, `--n` is its character count. */
const tile = (stat: string, value: string | number, label: string): string =>
  `<div class="st-tile" data-stat="${stat}"><b style="--n:${String(value).length}">${value}</b><span>${softHyphen(esc(label))}</span></div>`;

const play = (st: ProfileStats): string => sectionHeading('screens.statGroup.play') + `<div class="st-tiles">${
  tile('points', `${st.points} : ${st.pointsAgainst}`, t('screens.stat.points'))}${
  tile('smashes', st.smashes, t('screens.stat.smashes'))}${
  tile('rally', st.longestRally, t('screens.stat.rally'))}${
  tile('touches', st.touches, t('screens.stat.touches'))}</div>`;

const wins = (st: ProfileStats): string => sectionHeading('screens.statGroup.wins') + `<div class="st-tiles st-opponents">${
  tile('botEasy', st.botWins[0], t('screens.stats.botEasy'))}${
  tile('botMedium', st.botWins[1], t('screens.stats.botMedium'))}${
  tile('botHard', st.botWins[2], t('screens.stats.botHard'))}${
  tile('online', st.onlineWins ?? 0, t('menu.online.title'))}${
  tile('tournaments', st.tournamentWins, t('screens.stats.tournaments', { n: st.tournaments }))}</div>`;

/** Before the first match. `canPlay` offers the way to the Play menu (`#st-play`); over a paused match there is none. */
const firstMatch = (canPlay: boolean): string => settingCard(cardRow({
  text: 'screens.stats.emptyTitle', note: '<p class="row-note" data-i18n="screens.stats.emptyText"></p>',
  control: canPlay ? '<button class="btn primary" id="st-play" type="button" data-i18n="screens.stats.play"></button>' : '',
}));

/** The statistics of My profile (#3076), under its picture. `applyI18n` fills the headings and the card before the first match. */
export const statsOverviewHtml = (st: ProfileStats, canPlay: boolean): string => (hasStats(st) ? '' : firstMatch(canPlay)) + record(st) + play(st) + wins(st);
