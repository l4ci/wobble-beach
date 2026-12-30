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
}
/** Which votes and comments of the playtest (#2982) to load; an absent field means all. */
export interface PlaytestQuery { controls?: PlaytestDevice; match?: PlaytestMatch; /** 0: version 1 of the moves, from before the sets (#3065). */ set?: number; cursor?: string }
/** How a save of the numbers ended. `conflict`: another admin changed them first. `rate-limited`: too many changes in this hour. */
export type PlaytestSave = 'saved' | 'conflict' | 'rate-limited' | 'failed';
/** How opening the replay of a bug report ended. `unplayable`: this version cannot play it. `stale`: nobody waits for it any more. */
export type ReplayWatch = 'playing' | 'unplayable' | 'gone' | 'failed' | 'rate-limited' | 'stale';
/** What players sent (#3096): the ratings, and one page of the messages of each kind. */
export interface AdminFeedbackView {
  readonly allowed: boolean;
  readonly ratings: AdminFeedbackRatings | null;
  readonly ratingsStatus: AdminView['status'];
  readonly texts: AdminFeedbackMessages | null;
  readonly textsStatus: AdminView['status'];
  readonly bugs: AdminFeedbackMessages | null;
  readonly bugsStatus: AdminView['status'];
}
export interface AdminFeedbackUi {
  readonly view: AdminFeedbackView;
  loadRatings(): Promise<void>;
  loadMessages(kind: FeedbackKind, cursor?: string): Promise<void>;
  /** Plays the replay of a bug report in the viewer, if `wanted` still holds once it is there. */
  watchReplay(id: string, wanted: () => boolean): Promise<ReplayWatch>;
}
/** The average rating of each week; null: a week without ratings. */
export interface RatingWeeks { title: string; label: string; days: string[]; values: (number | null)[]; valueLabels: string[] }
/** What the admin screen hands to the Feedback tab: an import would tie the tab's download to the whole screen's. */
export interface AdminFeedbackParts { tile(label: string, value: string): string; chart(host: HTMLElement, weeks: RatingWeeks): void }
export interface AdminFeedbackTab {
  render(active: boolean): void;
  open(): void;
  refresh(active: boolean): void;
  reset(): void;
  /** Whether the viewer was opened from here: the way back leads to the same message, once. */
  returning(): boolean;
  /** Puts the focus, and with it the scroll position, back on the message whose replay was played. */
  returned(): void;
  asOf(): string | undefined;
  /** Refresh waits while a page loads or the server asks to wait. */
  busy(): boolean;
}
/** The code of the tab: its markup, and the mount to run once that is on the page. */
export interface AdminFeedbackCode { html: string; mount(parts: AdminFeedbackParts): AdminFeedbackTab }
export interface AdminUi {
  readonly view: AdminView;
  refresh(): Promise<void>;
  loadAccounts(cursor?: string): Promise<void>;
  loadConnections(): Promise<void>;
  loadPlaytest(query: PlaytestQuery): Promise<void>;
  loadPlaytestNumbers(): Promise<void>;
  savePlaytestNumbers(numbers: PlaytestSet['numbers'], from: number): Promise<PlaytestSave>;
  /** The Feedback tab (#3096) with its data; the code comes with the tab's first look. */
  feedback(): Promise<AdminFeedbackCode>;
  open(): void;
}
