/**
 * Line icons for the statistics, drawn in the stroke style of the mode icons (24 px grid, `currentColor`, no fills).
 * One mapping from stat to icon (`STAT_ICON`) and one from group to icon (`STAT_GROUP_ICON`).
 * Source: docs/design/2026-11-15-overlay-screens.html, section A (`SI`). Placeholders until the final set (#1107).
 */
export type StatIconId =
  | 'net' | 'ball' | 'shield' | 'glass'
  | 'games' | 'wins' | 'losses' | 'rate' | 'streak'
  | 'points' | 'touches' | 'smash' | 'fault' | 'rally'
  | 'bot' | 'bracket' | 'clock' | 'coin';

export const STAT_ICON_PATHS: Readonly<Record<StatIconId, string>> = {
  net: '<path d="M3 8h18M3 14h18M6 5v16M12 5v16M18 5v16"/>',
  ball: '<circle cx="12" cy="12" r="8.5"/><path d="M4 10c5 1.5 11 1.5 16-.5M5 17c4-2 10-2 14 0M12 3.5c-3 5-3 12 0 17"/>',
  shield: '<path d="M12 3l8 3v6c0 5-4 8-8 9.5C8 20 4 17 4 12V6z"/>',
  glass: '<path d="M7 3h10M7 21h10M8 3v3.5L12 12l-4 5.5V21M16 3v3.5L12 12l4 5.5V21"/>',
  games: '<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  wins: '<path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4c0 3 1.5 4.5 3 4.5M17 6h3c0 3-1.5 4.5-3 4.5M12 14v4M8 20h8"/>',
  losses: '<circle cx="12" cy="12" r="9"/><path d="M12 7v9M8 12.5l4 4 4-4"/>',
  rate: '<path d="M18 5L6 19"/><circle cx="7.5" cy="7.5" r="2.5"/><circle cx="16.5" cy="16.5" r="2.5"/>',
  streak: '<path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-2.5 1.5-4 2.5-5.5.8 1.5 1.5 2 2.5 2 .5-2.5.5-5 1-7.5z"/>',
  points: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/>',
  touches: '<path d="M8 12V6M11.5 11V4M15 11V5.5M18.5 13V8M8 12c0 6 2.5 8.5 6.5 8.5S19 17 19 13.5l-2.5-2-3 2.5z"/>',
  smash: '<path d="M13.5 3L6 13.5h5L10 21l8-11h-5.5z"/>',
  fault: '<path d="M12 4L21 19H3z"/><path d="M12 10v4M12 16.5v.5"/>',
  rally: '<path d="M4 9h14M14 5l4 4-4 4M20 16H6M10 12l-4 4 4 4"/>',
  bot: '<rect x="5" y="8" width="14" height="11" rx="3.5"/><path d="M12 8V4.5M9.5 16.5h5"/><circle cx="9" cy="12.5" r=".8"/><circle cx="15" cy="12.5" r=".8"/>',
  bracket: '<path d="M3 6h5v4h4M3 18h5v-4h4M12 10v4M12 12h5"/><rect x="17" y="9.5" width="4" height="5" rx="1"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  coin: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/>',
};

/** The fourteen stats (keys of the `screens.stat.*` texts) and the icon of each. */
export const STAT_IDS = ['games', 'wins', 'losses', 'streak', 'winRate', 'points', 'touches', 'smashes', 'faults', 'rally', 'botWins', 'tournaments', 'time', 'gold'] as const;
export type StatId = typeof STAT_IDS[number];

export const STAT_ICON: Readonly<Record<StatId, StatIconId>> = {
  games: 'games', wins: 'wins', losses: 'losses', streak: 'streak', winRate: 'rate',
  points: 'points', touches: 'touches', smashes: 'smash', faults: 'fault', rally: 'rally',
  botWins: 'bot', tournaments: 'bracket', time: 'clock', gold: 'coin',
};

export type StatGroupId = 'match' | 'play' | 'foe' | 'time';
export const STAT_GROUP_ICON: Readonly<Record<StatGroupId, StatIconId>> = { match: 'net', play: 'ball', foe: 'shield', time: 'glass' };

/** Decorative SVG (`aria-hidden`); the label beside it names the value. Size and colour come from CSS (`.stat-icon`). */
export function statIcon(id: StatIconId): string {
  return `<svg class="stat-icon" data-icon="${id}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${STAT_ICON_PATHS[id]}</svg>`;
}
