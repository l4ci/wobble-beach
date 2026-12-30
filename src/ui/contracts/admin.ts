import type { AdminAccounts, AdminPlaytest, AdminPlaytestNumbers, AdminStats } from '@wobble/shared';
import type { AdminConnections, AdminFeedbackMessages, AdminFeedbackRatings, FeedbackKind, PlaytestDevice, PlaytestMatch, PlaytestSet } from '@wobble/shared/protocol';

export interface AdminView {
  readonly allowed: boolean;
  /** `rate-limited`: the server refused with 429; nothing is sent until its Retry-After has passed, then `idle`. */
  readonly status: 'idle' | 'loading' | 'ready' | 'error' | 'denied' | 'rate-limited';
  readonly stats: AdminStats | null;
  readonly accounts: AdminAccounts | null;
  readonly accountsStatus: 'idle' | 'loading' | 'ready' | 'error' | 'denied' | 'rate-limited';
  readonly connections: AdminConnections | null;
  readonly connectionsStatus: 'idle' | 'loading' | 'ready' | 'error' | 'denied' | 'rate-limited';
  readonly playtest: AdminPlaytest | null;
  readonly playtestStatus: 'idle' | 'loading' | 'ready' | 'error' | 'denied' | 'rate-limited';
  /** The active numbers of the moves, their history and the votes per set (#3065). */
  readonly playtestNumbers: AdminPlaytestNumbers | null;
  readonly playtestNumbersStatus: 'idle' | 'loading' | 'ready' | 'error' | 'denied' | 'rate-limited';
  /** What players sent (#3096): the ratings, and one page of the messages of each kind. */
  readonly feedbackRatings: AdminFeedbackRatings | null;
  readonly feedbackRatingsStatus: 'idle' | 'loading' | 'ready' | 'error' | 'denied' | 'rate-limited';
  readonly feedback: AdminFeedbackMessages | null;
  readonly feedbackStatus: 'idle' | 'loading' | 'ready' | 'error' | 'denied' | 'rate-limited';
  readonly bugs: AdminFeedbackMessages | null;
  readonly bugsStatus: 'idle' | 'loading' | 'ready' | 'error' | 'denied' | 'rate-limited';
}
/** Which votes and comments of the playtest (#2982) to load; an absent field means all. */
export interface PlaytestQuery { controls?: PlaytestDevice; match?: PlaytestMatch; /** 0: version 1 of the moves, from before the sets (#3065). */ set?: number; cursor?: string }
/** How a save of the numbers ended. `conflict`: another admin changed them first. `rate-limited`: too many changes in this hour. */
export type PlaytestSave = 'saved' | 'conflict' | 'rate-limited' | 'failed';
/** How opening the replay of a bug report ended. `unplayable`: this version cannot play it. `stale`: nobody waits for it any more. */
export type ReplayWatch = 'playing' | 'unplayable' | 'gone' | 'failed' | 'rate-limited' | 'stale';
export interface AdminUi {
  readonly view: AdminView;
  refresh(): Promise<void>;
  loadAccounts(cursor?: string): Promise<void>;
  loadConnections(): Promise<void>;
  loadPlaytest(query: PlaytestQuery): Promise<void>;
  loadPlaytestNumbers(): Promise<void>;
  savePlaytestNumbers(numbers: PlaytestSet['numbers'], from: number): Promise<PlaytestSave>;
  loadFeedbackRatings(): Promise<void>;
  loadFeedback(kind: FeedbackKind, cursor?: string): Promise<void>;
  /** Plays the replay of a bug report in the viewer, if `wanted` still holds once it is there. */
  watchFeedbackReplay(id: string, wanted: () => boolean): Promise<ReplayWatch>;
  open(): void;
}
