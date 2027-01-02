/** The tiles of the PLAY panel (#3084) by tab, in their order. A tile is finer than a play mode: Quick match and Ranked are both `online`. */
export const PLAY_TABS = {
  online: ['quick', 'ranked', 'friend', '2v2-room', 'cup'],
  solo: ['bot', 'career', 'run', '2v2-solo', 'bots'],
  two: ['2p', '2v2', 'tournament'],
  playtest: ['pt-bot', 'pt-2v2', 'pt-quick', 'pt-friend', 'pt-moves'],   // the panel shows it only while a playtest runs (#2982)
} as const;
export type PlayTab = keyof typeof PLAY_TABS;
export type PlayTile = typeof PLAY_TABS[PlayTab][number];

export const PLAY_TILES: readonly PlayTile[] = Object.values(PLAY_TABS).flat();
/** The tab that holds a tile. */
export const tabOfTile = (tile: PlayTile): PlayTab => (Object.keys(PLAY_TABS) as PlayTab[]).find(tab => (PLAY_TABS[tab] as readonly PlayTile[]).includes(tile))!;
