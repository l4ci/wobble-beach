import type { ProfileStats } from '../../config/types';
import { fmtTime } from '../../data/achievements';
import { t } from '../../i18n';
import { esc } from '../dom';
import { emptyState } from './empty-state';
import { sectionHeading } from './setting-card';
import { tabRow } from './tab-row';

/** Break the long German compound at a syllable on narrow tiles (they hyphenate manually). */
const softHyphen = (label: string): string => label.replace('Schmetterb\u00E4lle', 'Schmetter\u00ADb\u00E4lle');

/** The results in the card: what the server also publishes about another player (#3138). */
type Results = Pick<ProfileStats, 'games' | 'wins' | 'losses' | 'bestStreak' | 'seconds'>;

/** Whether the profile has anything to show: a finished match, or what a match without a result (a paused or an ended one) counted. */
const hasStats = (st: ProfileStats): boolean => st.games > 0 || st.wins > 0 || st.tournaments > 0 || st.seconds > 0 || st.touches > 0 || st.points + st.pointsAgainst > 0;

/** The share of the wins in the decided matches. The numbers stand around it, so the bar itself is decoration. */
function bar({ wins, losses }: Results): string {
  const decided = wins + losses, state = !decided ? ' none' : losses ? '' : ' all';
  return `<div class="st-bar${state}" aria-hidden="true">${wins ? `<i style="width:${100 * wins / decided}%"></i>` : ''}</div>`;
}

/** Wins and losses with the bar between them and the match facts. A Bonus Run counts a win without a match, so the rate stops at 100 % (#3099). */
export function recordCard(st: Results): string {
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
export const numberTile = (stat: string, value: string | number, label: string): string =>
  `<div class="st-tile" data-stat="${stat}"><b style="--n:${String(value).length}">${value}</b><span>${softHyphen(esc(label))}</span></div>`;

const play = (st: ProfileStats): string => sectionHeading('screens.statGroup.play') + `<div class="st-tiles">${
  numberTile('points', `${st.points} : ${st.pointsAgainst}`, t('screens.stat.points'))}${
  numberTile('smashes', st.smashes, t('screens.stat.smashes'))}${
  numberTile('rally', st.longestRally, t('screens.stat.rally'))}${
  numberTile('touches', st.touches, t('screens.stat.touches'))}</div>`;

const wins = (st: ProfileStats): string => sectionHeading('screens.statGroup.wins') + `<div class="st-tiles st-opponents">${
  numberTile('botEasy', st.botWins[0], t('screens.stats.botEasy'))}${
  numberTile('botMedium', st.botWins[1], t('screens.stats.botMedium'))}${
  numberTile('botHard', st.botWins[2], t('screens.stats.botHard'))}${
  numberTile('online', st.onlineWins ?? 0, t('menu.online.title'))}${
  numberTile('tournaments', st.tournamentWins, t('screens.stats.tournaments', { n: st.tournaments }))}</div>`;

/** Before the first match. `canPlay` offers the way to the Play menu (`#st-play`); over a paused match there is none. */
const firstMatch = (canPlay: boolean): string => emptyState({
  scene: 'castle', title: t('screens.stats.emptyTitle'), text: t('screens.stats.emptyText'), textClass: 'st-first',
  action: canPlay ? `<button class="btn primary" id="st-play" type="button">${esc(t('screens.stats.play'))}</button>` : undefined,
});

/** The two views of a profile with more numbers than its highlights (#3258). */
export type NumbersTab = 'highlights' | 'all';
const NUMBER_TABS: readonly NumbersTab[] = ['highlights', 'all'];

/**
 * The numbers under the picture of both profiles (#3258): wins and losses, then the large highlight tiles. `all` adds the tabs
 * "Highlights" and "All numbers" (`paintNumberTabs`); a profile without further numbers has no tabs.
 */
export function profileNumbers(results: Results, highlights: string, all?: string): string {
  const large = `<div class="st-tiles st-highlights">${highlights}</div>`;
  return recordCard(results) + (all === undefined ? large
    : `<div class="st-tabs"><div data-st-tabs></div></div><div id="st-highlights" role="tabpanel" aria-labelledby="st-tab-highlights">${large}</div><div id="st-all" role="tabpanel" aria-labelledby="st-tab-all">${all}</div>`);
}

/** The tab row of `profileNumbers` under `root`, if it has one, and the panel of `tab`. Call it after every render: the words follow the language. */
export function paintNumberTabs(root: HTMLElement, tab: NumbersTab, select: (tab: NumbersTab) => void): void {
  const row = root.querySelector<HTMLElement>('[data-st-tabs]');
  if (!row) return;
  row.setAttribute('aria-label', t('screens.profileTabs.label'));
  tabRow(row, NUMBER_TABS.map(id => ({ id, label: t(`screens.profileTabs.${id}`), controls: `st-${id}`, elId: `st-tab-${id}` })), tab, id => { select(id as NumbersTab); paintNumberTabs(root, id as NumbersTab, select); });
  for (const id of NUMBER_TABS) root.querySelector<HTMLElement>(`#st-${id}`)!.hidden = id !== tab;
}

const highlights = (st: ProfileStats): string => numberTile('smashes', st.smashes, t('screens.stat.smashes'))
  + numberTile('rally', st.longestRally, t('screens.stat.rally')) + numberTile('online', st.onlineWins ?? 0, t('ach.onlinewins.name'));

/**
 * The statistics of My profile (#3076), under its picture: before the first match only the way to play, which needs no scroll
 * (every number is zero then). `applyI18n` fills the headings and the card before the first match.
 */
export const statsOverviewHtml = (st: ProfileStats, canPlay: boolean): string =>
  hasStats(st) ? profileNumbers(st, highlights(st), play(st) + wins(st)) : firstMatch(canPlay);
