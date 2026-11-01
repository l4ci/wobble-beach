export type DocKey = `profile:${string}` | `stats:${string}` | `streak:${number}`;

/** `body: null` is a tombstone. */
export interface SyncDoc { key: DocKey; body: unknown | null; updatedAt: number }

/** `rejected` carries the server's current version of each doc that lost. */
export interface PushResult { accepted: DocKey[]; rejected: SyncDoc[] }

export interface DocStore {
  createDevice(secretHash: string): Promise<string>;
  deviceBySecretHash(hash: string): Promise<string | null>;
  upsert(deviceId: string, docs: SyncDoc[]): Promise<PushResult>;
  since(deviceId: string, cursor: number, limit: number): Promise<{ docs: SyncDoc[]; cursor: number }>;
}
