import type { DocKey, PushResult, SyncDoc } from '@wobble/shared';

export type { DocKey, PushResult, SyncDoc };

export interface DocStore {
  createDevice(secretHash: string): Promise<string>;
  deviceBySecretHash(hash: string): Promise<string | null>;
  upsert(deviceId: string, docs: SyncDoc[]): Promise<PushResult>;
  since(deviceId: string, cursor: number, limit: number): Promise<{ docs: SyncDoc[]; cursor: number }>;
}
