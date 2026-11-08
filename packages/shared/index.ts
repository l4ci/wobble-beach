// The wire contract lives in src/protocol (types, guards, route table). The codecs stay in the client's
// src/storage (they pull in config/, data/ and profile/model); the barrel only re-exports them.
export type { AdminStats } from './admin';
export type { Profile, ProfileStats, Streak } from '../../src/config/types';
export { decodeProfiles, encodeProfiles } from '../../src/storage/profile-codec';
export { decodeStats, encodeStats } from '../../src/storage/stats-codec';
export { newProfileStats } from '../../src/profile/model';
export { wins, validateDoc, validateCurrentDoc, toDocs, fromDocs } from '../../src/storage/sync-docs';
export type { ClientMsg, ServerMsg, SignalMsg, SignalLang, SignalPayload, SignalRole, SignalErrorCode } from '../../src/net/signal-protocol';
export { RECONNECT_MS, SAVE_ROUTE_PREFIX } from '../../src/config/net';
export { parseClientMsg, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, SIGNAL_MAX_BYTES } from '../../src/net/signal-protocol';
export { normalizeCollection, normalizeCurrentCollection } from '../../src/storage/account-protocol';

export * from './src/protocol';
