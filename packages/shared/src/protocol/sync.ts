export type DocKey = `profile:${string}` | `stats:${string}` | `streak:${number}`;

/** `body: null` is a tombstone. */
export interface SyncDoc { key: DocKey; body: unknown | null; updatedAt: number }

/** Rejections contain the server's current version of each document that lost; `invalid` the keys the server's validation refused. */
export interface PushResult extends StoreResult { invalid: string[] }
/** What a store decides: the validated part of a push. */
export interface StoreResult { accepted: DocKey[]; rejected: SyncDoc[] }
export interface PushRequest { docs: unknown[] }
export interface PullReply { docs: SyncDoc[]; cursor: number }

const isArr = Array.isArray;
export const isPushRequest = (v: unknown): v is PushRequest => isArr((v as PushRequest | null)?.docs);
/** `invalid` is optional on the wire (older servers); the client reads a missing one as none. */
/** Error code of a 401 on the guest sync routes when the bearer names no device (for example one expired unused). An older server sends a plain `unauthorized`. */
export const UNKNOWN_DEVICE = 'unknown-device';
export const isPushReply = (v: unknown): v is StoreResult & Partial<PushResult> =>
  isArr((v as PushResult | null)?.accepted) && isArr((v as PushResult).rejected) && ((v as PushResult).invalid === undefined || isArr((v as PushResult).invalid));
export const isPullReply = (v: unknown): v is PullReply => isArr((v as PullReply | null)?.docs) && typeof (v as PullReply).cursor === 'number';
export const isDeviceReply = (v: unknown): v is { deviceId: string; secret: string } =>
  typeof (v as { secret?: unknown } | null)?.secret === 'string' && !!(v as { secret: string }).secret;
