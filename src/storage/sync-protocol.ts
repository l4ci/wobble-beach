export type DocKey = `profile:${string}` | `stats:${string}` | `streak:${number}`;

/** `body: null` is a tombstone. */
export interface SyncDoc { key: DocKey; body: unknown | null; updatedAt: number }

/** Rejections contain the server's current version of each document that lost. */
export interface PushResult { accepted: DocKey[]; rejected: SyncDoc[] }
