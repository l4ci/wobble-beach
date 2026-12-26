import type { Arena } from '../config/arenas';
import { audio } from './context';
import { createMusicPlayer, type MusicDeps, type MusicPlayer, type MusicTrack } from './music';
import { db } from './recorded';

/** Loudness of each arena in dB, approved by ear (#2875). */
const LEVEL: Record<Arena, number> = { beach: -27, city: -26.7, stadium: -22.4, jungle: -26.2, snow: -30.2, canyon: -28, lake: -29.1, moon: -31.2, cove: -27.4 };
/** The background of each arena (#2880), source and licence in `sounds/README.md`. URLs, not imports: only the wanted one is fetched. */
export const BEDS = Object.fromEntries(Object.entries(LEVEL).map(([id, level]) =>
  [id, { id, url: new URL(`./sounds/beds/bed-${id}.mp3`, import.meta.url).href, gain: db(level) }])) as Record<Arena, MusicTrack>;

/** Loops the background of one arena as a single source, on the output it shares with the crowd. */
export const createAmbience = (deps: MusicDeps): MusicPlayer =>
  createMusicPlayer(deps, { bus: 'ambience', volume: () => audio.ambienceVolume, fadeIn: 0.8, crossfade: 1 });
