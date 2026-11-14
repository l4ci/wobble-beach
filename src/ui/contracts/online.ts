import type { RuleInputs } from '../../config/rules';
import type { EventPlaylist, WeeklyEventDescriptor } from '@wobble/shared/protocol';

/** Online flow (app/online-service.ts). The screens only call these and read `query.online`. */
export interface OnlineActions {
  /** Opens a room with these rules; the code arrives in `query.online.conn.code`. */
  host(rules: RuleInputs, playlist?: EventPlaylist): void;
  /** `viaLink`: the code came from a room link (`?room=CODE`), which the host's invite achievement counts; typing a code does not. */
  join(code: string, viaLink?: boolean): void;
  /** Quick match: the server pairs us with whoever searches for the same build; the host starts the match by itself. */
  quick(playlist?: EventPlaylist): void;
  currentEvent?(): Promise<WeeklyEventDescriptor>;
  eventNow?(): number;
  /** Quick match, while it waits: plays a bot match and lets the search go on; a match found then asks first (`start()`). */
  playBotWhileWaiting(): void;
  /** Host only, once `conn.phase` is `found`: begins the match. */
  start(): void;
  /** After a match: asks for another one; it starts when both asked. */
  rematch(playlist?: EventPlaylist): void;
  /** Ends an eligible confirmed opponent pause; eligibility is rechecked by the app. */
  endPause(): void;
  /** Closes the room or link and forgets the match; the screens decide where to go next. */
  leave(): void;
}
