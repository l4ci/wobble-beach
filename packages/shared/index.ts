// Thin barrel over the browser-free storage codecs. The codecs stay in the client's
// src/storage (they pull in config/, data/ and profile/model); nothing is moved.
export type { Profile, ProfileStats, Streak } from '../../src/storage/types';
export { decodeProfiles, encodeProfiles } from '../../src/storage/profile-codec';
export { decodeStats, encodeStats } from '../../src/storage/stats-codec';
export { newProfileStats } from '../../src/profile/model';
