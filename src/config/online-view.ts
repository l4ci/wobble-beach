import type { RuleInputs } from './rules';
import type { MatchPolicy } from './match-policy';
import type { RankedMode, Spectators, WeeklyEventDescriptor } from '@wobble/shared/protocol';

/** Recursively readonly: what a view hands out, so a screen cannot write through a nested field. */
export type DeepReadonly<T> = T extends (...a: never[]) => unknown ? T
  : T extends object ? { readonly [K in keyof T]: DeepReadonly<T[K]> } : T;

/** Online view types: one leaf that `ui` and `game` both import (`ui` may not import `game`). */

/** Before the match: `waiting` = host has a room and waits for a guest, `connecting` = link or handshake under way, `found` = both sides know each other. */
export type OnlineConnPhase = 'idle' | 'waiting' | 'connecting' | 'found' | 'failed';
/** Whether the online server can be reached: `offline` is the browser, `unreachable` the signalling server of the last attempt. Client-only. */
export type OnlineReach = 'ok' | 'offline' | 'unreachable';
/** Why an attempt got no relay: this address has no relay left (its two allocations are in use, or it asked too often), or the relay itself is full. */
export type TurnRefusal = 'address' | 'global';
/** `unreachable` = the signalling server closed or could not be reached, `no-direct` = no link could be made: a connect timeout, an ICE failure, or the peer that left or changed during a reconnect (`failureOf` in `app/online-service.ts` folds all of these), `version` = the builds differ, `closed` = the other side left, `room-expired` = the server dropped the room while it waited, `queue-full` = the quick-match queue has no room for this build, `nobody` = the quick-match socket closed with nobody to play, `other` = anything else, `signin` = Ranked needs a signed-in account, `ranked` = Ranked could not start (pass, pairing or ticket failed). */
export type OnlineFailure = 'not-found' | 'full' | 'no-direct' | 'version' | 'closed' | 'room-expired' | 'queue-full' | 'nobody' | 'other' | 'event-expired' | 'event-unavailable' | 'signin' | 'ranked' | 'ranked-turbo' | 'unreachable' | 'replaced';

/** What a side shows the other (`Cosmetics` of net/protocol); the UI never imports net or game. */
export interface OnlineLook { name: string; color: string; /** Display-only peer claim; `XX` = unknown. */ country: string; /** null = unknown. */ level: number | null; /** What the room of two against two draws (#3000). */ skin?: { id: string; parts?: string[] } }

/** Live view of `game/state.ts` `OnlineState`: the way to the other side, the host's rules, both looks and the match end. */
export interface OnlineAfkSide { readonly warning: boolean; readonly left: number }
export type OnlineAfkEnd = Readonly<
  | { kind: 'scored'; winner: 0 | 1; basis: 'sets' | 'points' | 'tiebreak'; sets: readonly [number, number]; score: readonly [number, number] }
  | { kind: 'unscored'; reason: 'untouched' | 'simultaneous' }
>;
/**
 * What the end screen shows of a ranked match's rating step (#1424): `pending` until the ticket closes, `rated` with the seat's own
 * step (`before` null = its first rating), `unrated` when the ticket changed no rating (the screen never says why), `unknown` for the
 * seat that left or a server that sends no step.
 */
export type OnlineRating =
  | Readonly<{ kind: 'pending' }>
  | Readonly<{ kind: 'rated'; before: number | null; after: number; provisional: boolean }>
  | Readonly<{ kind: 'unrated' }>
  | Readonly<{ kind: 'unknown' }>;
/**
 * Why the session ended (`game/state.ts` `OnlineEnd`): `over` only once the deciding checkpoint is verified on both sides and the
 * result is recorded; every other reason drops the held result, even when the simulation already reached `over`.
 */
/** `gaveUp`: this side gave up (#2412); `peerGaveUp`: the other side did; both keep the link for the rematch. `left`: the other side closed the link. */
export type OnlineEndReason = 'forfeit' | 'scoreless' | 'simultaneous' | 'over' | 'afk' | 'desync' | 'abandoned' | 'disconnected' | 'left' | 'gaveUp' | 'peerGaveUp';
export interface OnlineView {
  /** Whether the online server can be reached, as the client last saw it (`app/online-reach.ts`). Not match state: no reset clears it. */
  readonly reach: OnlineReach;
  readonly playlist?: DeepReadonly<WeeklyEventDescriptor> | null;
  /** 0 = host. */
  readonly side: number;
  readonly rules: DeepReadonly<RuleInputs>;
  /** Who may watch the match, as its host chose it (#2895); absent: the host was not asked. */
  readonly spectators?: Spectators;
  /** `[host, guest]`. */
  readonly cosmetics: DeepReadonly<[OnlineLook, OnlineLook]>;
  /** The match: `idle` (none), `playing`, held by a pause (`paused-local`, `paused-remote`) or a lost link (`reconnecting`), `ended`. */
  readonly phase: 'idle' | 'playing' | 'paused-local' | 'paused-remote' | 'reconnecting' | 'ended';
  /** Why the other side paused (shown while we wait); null when it is not paused. */
  readonly pauseRemote: 'menu' | 'focus' | null;
  /** Whole seconds left of the reconnect window. */
  readonly reconnectLeft: number;
  /** Whole seconds until the current pause automatically ends the match. */
  readonly pauseLeft: number;
  /** Both sides are paused: the auto-end countdown is frozen at `pauseLeft`. */
  readonly pauseHeld: boolean;
  /** Remaining match-wide pause budgets in seconds, `[host, guest]`. */
  readonly pauseBudgetLeft: readonly [number, number];
  readonly canEndPause: boolean;
  /** Inactivity warning per side `[host, guest]`: `left` = whole seconds until the match would end for inactivity. */
  readonly afk: readonly [OnlineAfkSide, OnlineAfkSide];
  /** The agreed AFK end (winner and score, or why none); null for any other ending. */
  readonly afkEnd?: OnlineAfkEnd | null;
  readonly departureEnd?: Readonly<{ winner: 0 | 1; sets: readonly [number, number]; score: readonly [number, number] }> | null;
  /** The winner of a pause forfeit ("end and win", or the other side's pause ran out); null for any other ending. */
  readonly forfeitWinner?: 0 | 1 | null;
  /** Why the session ended; null while it runs. */
  readonly endReason?: OnlineEndReason | null;
  /** The rating step of a ranked match, once its ticket closed; null before (and in unranked matches). */
  readonly rating?: OnlineRating | null;
  readonly connectionAlive: boolean;
  readonly message: string;
  readonly conn: {
    readonly phase: OnlineConnPhase;
    readonly role: 'host' | 'guest' | null;
    readonly code: string;
    /** A single-use friend-challenge room: never publish its code, and offer a manual Start for two against two only (#3248). */
    readonly privateRoom?: boolean;
    /** The host: a guest is there and the link is not open yet (#3248). */
    readonly arriving?: boolean;
    readonly error: OnlineFailure | null;
    readonly turnUnavailable?: TurnRefusal | null;
    readonly pairType: string | null;
    readonly rematch: { readonly mine: boolean };
    readonly quick: boolean;
    readonly alternatives: boolean;
    readonly background: boolean;
    readonly acceptLeft: number | null;
    /** The rules of this attempt (`config/match-policy.ts`); `searchSince` is the `now()` a Quick or Ranked search began at. */
    readonly policy: MatchPolicy;
    /** The ranked mode the server named (#2926). Null: no ranked match, or a server with one ranked mode, whose screens name none. */
    readonly rankedMode?: RankedMode | null;
    /** Somebody waits in the other ranked mode, and it is this player's turn to hear it (#2926). */
    readonly otherWaits?: boolean;
    readonly searchSince: number;
    readonly hostAway?: boolean;
  };
}

/** `idle` = no online match; `ended` = over or aborted. The three between are the net events over the runner. */
export type OnlinePhase = OnlineView['phase'];
