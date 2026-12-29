// The wire contract lives in src/protocol (types, guards, route table). The codecs stay in the client's
// src/storage (they pull in config/, data/ and profile/model); the barrel only re-exports them.
export type { AdminStats, AdminAccounts, AdminVisitDay, AdminGrowthDay, AdminBotDay, AdminPlaytest, AdminPlaytestNumbers, AdminPlaytestNumbersWrite } from './admin';
export { ADMIN_BOT_MIN_MATCHES } from './admin';
export { decodeStats } from '../../src/storage/stats-codec';
export { newProfileStats } from '../../src/profile/model';
export { wins, validateDoc, validateCurrentDoc } from '../../src/storage/sync-docs';
export { RECONNECT_MS } from '../../src/config/net';
export { normalizeCollection, normalizeCurrentCollection } from '../../src/storage/account-protocol';

export * from './src/protocol';
export { escapeHtml } from './src/text';
export { growthStep, type GrowthBase } from '../../src/storage/save-sanity';
export { carryOutfits, gateLevelItems } from '../../src/storage/sync-docs';
export { SYNC_FUTURE_SKEW_MS } from '../../src/config/save-limits';
