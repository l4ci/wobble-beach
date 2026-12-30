import type { RuleInputs } from '../../config/rules';
import type { EventPlaylist, RankedMode, WeeklyEventDescriptor } from '@wobble/shared/protocol';

/** Online flow (app/online-service.ts). The screens only call these and read `query.online`. */
export interface OnlineActions {
  /** Opens a room with these rules; the code arrives in `query.online.conn.code`. */
  host(rules: RuleInputs, playlist?: EventPlaylist): void;
  /** Opens a room for two against two (#3000); bots take the places without a person. */
  hostTeam?(): void;
  /** `viaLink`: the code came from a room link (`?room=CODE`), which the host's invite achievement counts; typing a code does not. */
  join(code: string, viaLink?: boolean): void;
  /** Claims a friend challenge's private seat; acceptance already authorizes starting the unranked match. */
  challenge?(room: { code: string; seat: string; role: 'host' | 'guest'; rules?: RuleInputs; /** A match of a tournament between devices (#2892). */ bracket?: 'paid' | 'unpaid' }): void;
  /** Quick match: the server pairs us with whoever searches for the same build; the host starts the match by itself. */
  /** `playtest` (#2982): only among players who try the moves; never with a playlist. */
  quick(playlist?: EventPlaylist, playtest?: boolean): void;
  /** Ranked (#1330): a signed-in account takes a pass and the server pairs two accounts; a guest ends in `failed('signin')`. Never switches to Quick match by itself.
   * `mode` (#2926): the player's choice; a server without Turbo ends a Turbo search in `failed('ranked-turbo')`, never in a Classic one. Without `mode`, a server
   * that has both ends the search and the choice board opens. */
  ranked(mode?: RankedMode): void;
  /** The search screen's Retry after a failed attempt: runs the last search, room or join again with the same arguments. */
  retry(): void;
  /** The Online card's Retry: forgets an unreachable server and asks the browser again; `query.online.reach` shows the result. */
  retryReach(): void;
  currentEvent?(): Promise<WeeklyEventDescriptor>;
  eventNow?(): number;
  /** Quick match, while it waits: plays a bot match and lets the search go on; a match found then asks first (`start()`). */
  // After no-direct or nobody, plays a bot without a search; keeps the failure view if its local start is cancelled.
  playBotWhileWaiting(): void;
  /** Before a match of two against two (#3000): the own place, and for the host the level of the bots. The host's line-up counts; it arrives in `query.online.rules.team`. */
  lineUp?(change: { place?: 0 | 1 | 2 | 3; level?: number }): void;
  /** Host only, once `conn.phase` is `found`: begins the match. */
  start(): void;
  /** After a match: asks for another one; it starts when both asked. */
  rematch(playlist?: EventPlaylist): void;
  /** Ends an eligible confirmed opponent pause; eligibility is rechecked by the app. */
  endPause(): void;
  /** Closes the room or link and forgets the match; the screens decide where to go next. */
  leave(): void;
  /** Gives up the running match (#2412): this side loses, both see the online end screen, the link stays for a rematch (unranked). False, and nothing done, when no match is live or the link is down: the caller leaves instead. */
  giveUp(): boolean;
}

/** The own rating as the ranked search shows it: `unrated` before the first rated game; `error` hides the line (no session, network, 5xx, 401, timeout, invalid reply). */
export type RatingRead = { state: 'rated'; rating: number; provisional: boolean } | { state: 'unrated' } | { state: 'error' };

/** The signed-in account's rating (`GET /account/rating`, app/rating.ts) in one ranked mode; never rejects. An aborted read may still resolve: the caller ignores it. */
export interface RatingPorts {
  read(signal: AbortSignal, mode: RankedMode): Promise<RatingRead>;
}
