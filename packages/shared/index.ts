// The wire contract lives in src/protocol (types, guards, route table). The codecs stay in the client's
// src/storage (they pull in config/, data/ and profile/model); the barrel only re-exports them.
export type { AdminStats, AdminAccounts, AdminVisitDay, AdminGrowthDay, AdminBotDay } from './admin';
export { ADMIN_BOT_MIN_MATCHES } from './admin';
export type { Profile, ProfileStats, Streak } from '../../src/config/types';
export { decodeProfiles, encodeProfiles } from '../../src/storage/profile-codec';
export { decodeStats, encodeStats } from '../../src/storage/stats-codec';
export { newProfileStats } from '../../src/profile/model';
export { wins, validateDoc, validateCurrentDoc, toDocs, fromDocs } from '../../src/storage/sync-docs';
export { RECONNECT_MS } from '../../src/config/net';
export { normalizeCollection, normalizeCurrentCollection } from '../../src/storage/account-protocol';

export * from './src/protocol';
export { escapeHtml } from './src/text';
export { adoptBase, growthStep, type GrowthBase } from '../../src/storage/save-sanity';
export { gateLevelItems } from '../../src/storage/sync-docs';
export { SYNC_FUTURE_SKEW_MS } from '../../src/config/save-limits';
