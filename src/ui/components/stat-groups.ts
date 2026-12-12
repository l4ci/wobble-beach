import type { ProfileStats } from '../../config/types';
import { fmtTime } from '../../data/achievements';
import { t } from '../../i18n';
import type { TextKey } from '../../i18n';
import { esc } from '../dom';
import { STAT_GROUP_ICON, STAT_ICON, statIcon, type StatGroupId, type StatIconId, type StatId } from './stat-icons';

/** One tile: the stat, and whether it is the wide headline value of its group. */
interface Tile { id: StatId; wide?: 'headline' | 'plain' }
interface Group { id: StatGroupId; title: TextKey; tiles: Tile[] }

/** The four subjects and their tiles in reading order. Gold has no tile without progression. */
const GROUPS: readonly Group[] = [
  { id: 'match', title: 'screens.statGroup.match', tiles: [{ id: 'games' }, { id: 'wins' }, { id: 'losses' }, { id: 'streak' }, { id: 'winRate', wide: 'headline' }] },
  { id: 'play', title: 'screens.statGroup.play', tiles: [{ id: 'points', wide: 'headline' }, { id: 'touches' }, { id: 'smashes' }, { id: 'faults' }, { id: 'rally' }] },
  { id: 'foe', title: 'screens.statGroup.foe', tiles: [{ id: 'botWins', wide: 'plain' }, { id: 'tournaments', wide: 'headline' }] },
  { id: 'time', title: 'screens.statGroup.time', tiles: [{ id: 'time', wide: 'headline' }, { id: 'gold', wide: 'plain' }] },
];

const LABEL: Readonly<Record<StatId, TextKey>> = {
  games: 'screens.stat.games', wins: 'screens.stat.wins', losses: 'screens.stat.losses', streak: 'screens.stat.streak', winRate: 'screens.stat.winRate',
  points: 'screens.stat.points', touches: 'screens.stat.touches', smashes: 'screens.stat.smashes', faults: 'screens.stat.faults', rally: 'screens.stat.rally',
  botWins: 'screens.stat.botWins', tournaments: 'screens.stat.tournaments', time: 'screens.stat.time', gold: 'screens.stat.gold',
};

/** Break the long German compound at a syllable on narrow tiles (`.sl` hyphenates manually). */
const softHyphen = (label: string): string => label.replace('Schmetterb\u00E4lle', 'Schmetter\u00ADb\u00E4lle');

function valueOf(id: StatId, st: ProfileStats): string | number {
  switch (id) {
    case 'games': return st.games;
    case 'wins': return st.wins;
    case 'losses': return st.losses;
    case 'streak': return st.bestStreak;
    case 'winRate': return (st.games ? Math.round(100 * st.wins / st.games) : 0) + ' %';
    case 'points': return `${st.points} : ${st.pointsAgainst}`;
    case 'touches': return st.touches;
    case 'smashes': return st.smashes;
    case 'faults': return st.faults;
    case 'rally': return st.longestRally;
    case 'botWins': return `${st.botWins[0]}·${st.botWins[1]}·${st.botWins[2]}`;
    case 'tournaments': return `${st.tournamentWins}/${st.tournaments}`;
    case 'time': return fmtTime(st.seconds);
    case 'gold': return st.gold;
  }
}

/**
 * One statistics tile: the icon chip, the value (shrinking with its length) and the label. `stat` is its `data-stat` name;
 * `cls` the tile classes (`stat`, plus `w`/`hl` in the groups). Shared by the stat groups and the public profile card (#2325).
 */
export function statTile(cls: string, stat: string, iconId: StatIconId, value: string, label: string): string {
  return `<div class="${cls}" data-stat="${stat}"><span class="si">${statIcon(iconId)}</span><div class="sv"><b style="--n:${value.length}">${esc(value)}</b><span class="sl">${softHyphen(label)}</span></div></div>`;
}

/** The statistics as four subject groups (heading, icon, colour via `data-g`), every value with its own icon. */
export function statGroupsHtml(st: ProfileStats, opts: { gold: boolean }): string {
  return GROUPS.map(g => {
    const tiles = g.tiles.filter(x => x.id !== 'gold' || opts.gold).map(x => {
      const cls = `stat${x.wide ? ' w' : ''}${x.wide === 'headline' ? ' hl' : ''}`;
      return statTile(cls, x.id, STAT_ICON[x.id], String(valueOf(x.id, st)), t(LABEL[x.id]));
    }).join('');
    return `<section class="sg" data-g="${g.id}" aria-labelledby="sgh-${g.id}"><h3 class="sg-h" id="sgh-${g.id}"><span class="sg-ic">${statIcon(STAT_GROUP_ICON[g.id])}</span>${t(g.title)}</h3><div class="statgrid">${tiles}</div></section>`;
  }).join('');
}
