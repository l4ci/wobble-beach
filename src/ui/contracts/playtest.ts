import type { MovesRules } from '../../config/moves';

/** The moves the running playtest asks about (#2982), in the order the screens show them. */
export const PLAYTEST_MOVES = ['crouch', 'spike', 'dive'] as const;
export type PlaytestMove = typeof PLAYTEST_MOVES[number];
export type PlaytestVotes = Partial<Record<PlaytestMove, 'up' | 'down'>>;
export interface PlaytestFeedback { votes: PlaytestVotes; comment: string }

/** A trial match of the admin (#3065): it `plays` the typed numbers or the active ones. */
export interface TrialNumbers { typed: MovesRules; now: MovesRules; plays: 'typed' | 'now' }
export interface TrialPorts {
  /** Starts the match against the bot from the menu while the page is still `wanted`, or the trial on court again with the other numbers. False: it did not start. Rejects when its code does not load. */
  start(trial: TrialNumbers, wanted: () => boolean): Promise<boolean>;
  /** Leaves the match. The admin screen comes back, also when the player leaves in another way (`AdminScreen.trialLeft`). */
  leave(): void;
  /** Hears the trial on court at each start of a match and on the way to the menu, or null when none is. */
  watch(show: (trial: TrialNumbers | null) => void): void;
}

/** What the playtest screen and its question need from the app. */
export interface PlaytestPorts {
  /** Loads the moves and their controls; the card waits for it. */
  load(): Promise<void>;
  /** Starts a match against the bot of this level with the moves. */
  startBot(level: number): void;
  /** Online among playtest players only; the card shows it once the server says it has the playtest (`playsOnline`). */
  online?: { quick(): void; friend(): void };
  /** Trial matches of an admin (#3065). */
  trial?: TrialPorts;
  /** Votes, comment and what the server has; absent without a server. */
  feedback?: PlaytestFeedbackPort;
}
export interface PlaytestFeedbackPort {
  /** What this device sent last. */
  last(): PlaytestFeedback;
  send(feedback: PlaytestFeedback): Promise<void>;
  /** A playtest match ended and the player left it. */
  finished(mode: 'bot' | 'online'): void;
  /** Asks the server what it takes, until it has answered once. Never rejects; the card calls it at every visit. */
  refresh(): Promise<void>;
  /** What the player can do now: give and change an opinion, only delete the stored one (the votes are switched off), or nothing. */
  offers(): 'vote' | 'delete' | null;
  /** Whether the server pairs playtest players with each other; an older one would mix them into the normal quick match. */
  playsOnline(): boolean;
  /** Whether the question may come up by itself now; asking it counts. */
  due(): boolean;
}
