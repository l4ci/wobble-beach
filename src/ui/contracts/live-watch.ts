import type { WatchKind, WatchLook, WatchMatch } from '@wobble/shared/protocol';
import type { Side } from '../../sim/types';

/** The two tabs of Watch (#3081). */
export type WatchTab = 'live' | 'replays';

/** The running matches a player may watch (#2895). `off`: this server has no live watching, or the device is offline. */
export interface LiveMatchesView {
  readonly state: 'loading' | 'ready' | 'failed' | 'off';
  /** All of them; `matches` may hold fewer. */
  readonly running: number;
  readonly matches: readonly WatchMatch[];
  /** The player asked for a match without a free place: say so once above the list. */
  readonly full: boolean;
}

/**
 * The match on show. `waiting`: the players have a pause or their connection is slow. `over`: played to its last point here.
 * `unavailable`: ended early, may not be watched any more, or cannot be played here. `lost`: this device's connection.
 */
export type LiveMatchPhase = 'connecting' | 'live' | 'waiting' | 'over' | 'unavailable' | 'lost';
export interface LiveMatchView {
  readonly phase: LiveMatchPhase;
  /** Null until the server told who plays. */
  readonly looks: readonly [WatchLook, WatchLook] | null;
  readonly kind: WatchKind | null;
  readonly viewers: number;
  /** Points of a match with one set, else sets. */
  readonly score: readonly [number, number];
  /** Null while it runs and for a match that ended before its last point. */
  readonly winner: Side | null;
  /** The match is over and its players are still together: their next one follows here by itself. */
  readonly rematch: boolean;
}

export interface LiveWatchUi {
  readonly list: LiveMatchesView;
  readonly match: LiveMatchView | null;
  /** Which screen needs the list now; it stays fresh only while one does. Watch reads it every 10 seconds; the main menu every minute, for the tab Watch opens on. */
  want(screen: 'home' | 'list' | null): void;
  /** The page shows again: an old list loads at once. */
  refresh(): void;
  retry(): void;
  open(id: string): void;
  /** Leaves the match for where it was picked: the list, or the bracket of its tournament. From elsewhere: opens the list. */
  others(): void;
  /** The player tapped a match without a free place. */
  noPlace(): void;
  /** Connects to the same match again. */
  again(): void;
  close(): void;
}
