/** Replay bodies remain opaque to the server; playback clients validate their format. */
export interface ReplaySummary {
  id: string;
  /** Server creation time in milliseconds; replacing an id preserves it. */
  createdAt: number;
  summary: Record<string, unknown>;
}
export interface ShareReply { shareId: string }
export const REPLAY_BODY_BYTES = 524288;
export const ACCOUNT_REPLAY_MAX = 20;
export const SHARE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SHARES_PER_HOUR = 10;
