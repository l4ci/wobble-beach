// Thin barrel over the browser-free storage codecs and sync helpers. The codecs stay in the client's
// src/storage (they pull in config/, data/ and profile/model); nothing is moved.
export type { AdminStats } from './admin';
export type { Profile, ProfileStats, Streak } from '../../src/config/types';
export { decodeProfiles, encodeProfiles } from '../../src/storage/profile-codec';
export { decodeStats, encodeStats } from '../../src/storage/stats-codec';
export { newProfileStats } from '../../src/profile/model';
export type { DocKey, SyncDoc, PushResult } from '../../src/storage/sync-protocol';
export { wins, validateDoc, validateCurrentDoc, toDocs, fromDocs } from '../../src/storage/sync-docs';
export type { ClientMsg, ServerMsg, SignalMsg, SignalLang, SignalPayload, SignalRole, SignalErrorCode } from '../../src/net/signal-protocol';
export { RECONNECT_MS, SAVE_ROUTE_PREFIX } from '../../src/config/net';
export { parseClientMsg, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, SIGNAL_MAX_BYTES } from '../../src/net/signal-protocol';
export type { ConnectFailureReport } from '../../src/net/connect-failure-protocol';
export { isConnectFailureReport } from '../../src/net/connect-failure-protocol';
export { normalizeCollection, normalizeCurrentCollection } from '../../src/storage/account-protocol';
export type { AccountCollection, AccountSave, AccountSaveCandidates, AccountSaveChoice, AccountSelection, AccountWrite, AccountRestore, AccountSnapshot, AccountSnapshotsReply, AccountSaveErrorCode } from '../../src/storage/account-protocol';

export { REPLAY_BODY_BYTES, ACCOUNT_REPLAY_MAX, SHARE_TTL_MS, SHARES_PER_HOUR } from './src/replay-protocol';
export type { ReplaySummary, ShareReply } from './src/replay-protocol';
