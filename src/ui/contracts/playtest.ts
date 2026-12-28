/** The moves the running playtest asks about (#2982), in the order the screens show them. */
export const PLAYTEST_MOVES = ['crouch', 'spike', 'dive'] as const;
export type PlaytestMove = typeof PLAYTEST_MOVES[number];
export type PlaytestVotes = Partial<Record<PlaytestMove, 'up' | 'down'>>;
export interface PlaytestFeedback { votes: PlaytestVotes; comment: string }

/** What the playtest screen and its question need from the app. */
export interface PlaytestPorts {
  /** Loads the moves and their controls; the card waits for it. */
  load(): Promise<void>;
  /** Starts a match against the bot of this level with the moves. */
  startBot(level: number): void;
  /** Online among playtest players only; the card shows it once the server says it has the playtest (`playsOnline`). */
  online?: { quick(): void; friend(): void };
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
