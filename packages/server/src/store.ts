import type { ReplayStore } from './replay-store';
import type { AdminStore } from './admin-store';
import type { AccountDeletionStore } from './deletion-store';
import type { AccountSaveStore } from './account-save-store';
import type { DocKey, StoreResult, SyncDoc } from '@wobble/shared';

export type { DocKey, StoreResult, SyncDoc };

/** Bounds on what one device may keep. Tombstones are documents too. */
export interface DeviceQuota { maxDocs: number; maxBytes: number }

/** A push or registration would exceed a storage bound. Nothing of the request is stored. */
export class QuotaError extends Error {
  /** The reply code: `quota` (HTTP 507) or `replay-too-large` (HTTP 413). */
  constructor(message: string, readonly code: 'quota' | 'replay-too-large' = 'quota') { super(message); }
}

/** Stored size of a document: key plus body text (a tombstone has no body). */
export const docBytes = (d: SyncDoc): number => Buffer.byteLength(d.key) + (d.body === null ? 0 : Buffer.byteLength(JSON.stringify(d.body)));

/** A stored document with the server time it was received (null for rows stored before the column existed). */
export type ReceivedDoc = SyncDoc & { receivedAt: number | null };

export interface DocStore {
  admin: AdminStore;
  replays: ReplayStore;
  accounts: AccountSaveStore;
  deletions: AccountDeletionStore;
  /** `maxDevices`: refuse (QuotaError) when this many devices exist already. */
  createDevice(secretHash: string, maxDevices?: number): Promise<string>;
  /** Deletes devices created at or before `createdBefore` (epoch ms) that have no account and never stored a document; returns how many. Devices with data or an account are never touched. */
  expireUnusedDevices(createdBefore: number): Promise<number>;
  deviceBySecretHash(hash: string): Promise<string | null>;
  /** All or nothing: with `quota`, a push that would leave the device over a bound throws QuotaError and stores nothing. */
  upsert(deviceId: string, docs: SyncDoc[], quota?: DeviceQuota): Promise<StoreResult>;
  /** The stored documents under `keys` (tombstones included); keys without a document are absent. Not part of the `upsert` transaction. */
  current(deviceId: string, keys: DocKey[]): Promise<ReceivedDoc[]>;
  since(deviceId: string, cursor: number, limit: number): Promise<{ docs: SyncDoc[]; cursor: number }>;
}

/** Reserved irreversible cloud denial response for account deletion; never retry as guest registration. */
export interface CloudDeletedResponse { error: 'cloud-deleted' }

export class CloudDeletedError extends Error { constructor(){super('cloud-deleted');} }
export class CloudUnavailableError extends Error { constructor(){super('cloud-unavailable');} }
