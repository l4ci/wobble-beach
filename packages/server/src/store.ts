import type { MatchConfig } from './config';
import type { ReplayStore } from './replay-store';
import type { BoardEntryStore } from './board-entry-store';
import type { MatchStore } from './match-store';
import type { LedgerStore } from './ledger';
import type { RatingStore } from './rating';
import type { EndingCountStore } from './ending-counts';
import type { LeaderboardStore } from './leaderboard';
import type { PublicProfileStore } from './public-profile';
import type { QuestStore } from './quest-ledger';
import type { ShopStore } from './shop';
import type { AchievementClaimStore } from './achievement-claims';
import type { TournamentStore } from './tournaments';
import type { AdminStore } from './admin-store';
import type { AccountDeletionStore } from './deletion-store';
import type { AccountSaveStore } from './account-save-store';
import type { EconomyCutoverStore } from './economy-cutover';
import type { ReferralStore } from './referral-store';
import type { FriendsStore } from './friends';
import type { FeedbackStore } from './feedback-store';
import type { PushStore } from './push-store';
import type { DocKey, GrowthBase, StoreResult, SyncDoc } from '@wobble/shared';

export type { DocKey, GrowthBase, StoreResult, SyncDoc };

/** Bounds on what one device may keep. Tombstones are documents too. */
export interface DeviceQuota { maxDocs: number; maxBytes: number }

/** A push or registration would exceed a storage bound. Nothing of the request is stored. */
export class QuotaError extends Error {
  /** The reply code: `quota` (HTTP 507) or `replay-too-large` (HTTP 413). */
  constructor(message: string, readonly code: 'quota' | 'replay-too-large' = 'quota') { super(message); }
}

/** Stored size of a document: key plus body text (a tombstone has no body). */
export const docBytes = (d: SyncDoc): number => Buffer.byteLength(d.key) + (d.body === null ? 0 : Buffer.byteLength(JSON.stringify(d.body)));

/** Decides one winning doc of a push inside the upsert transaction: returns the growth baseline to store with it (null: no baseline for this doc), or `false` to refuse it. `base` is the stored baseline of the key. */
export type GrowthGuard = (doc: SyncDoc, base: GrowthBase | null) => GrowthBase | null | false;

export interface DocStore {
  /** The composition root's one economy source, shared by requests and settlement consumers. */
  readonly economy: Pick<MatchConfig, 'economyLive'>;
  admin: AdminStore;
  replays: ReplayStore;
  /** The account's public board entry (#1342). */
  boardEntries: BoardEntryStore;
  /** Match tickets and verified results (#1078, slice 2). */
  matches: MatchStore;
  /** The shadow economy ledger (#1343): bookings of settled tickets per (account, profile); written by the match store. */
  ledger: LedgerStore;
  /** Elo ratings from verified ranked results (#1331); written by the match store when a ranked ticket settles. */
  ratings: RatingStore;
  /** Online endings per account and per pair of accounts (#1339); written by the match store when an online ticket closes. */
  endings: EndingCountStore;
  /** The ranked board (#1333): reads ratings and board entries of every account; writes nothing. */
  leaderboard: LeaderboardStore;
  /** Public profiles by public id (#2325): reads board entries, ratings and ledger XP; writes nothing. */
  publicProfiles: PublicProfileStore;
  /** Server quests (#1345), shadow: assignment and credit per (account, profile); written by the match store. */
  quests: QuestStore;
  /** Shop purchases (#1344), booked in the shadow ledger. */
  shop: ShopStore;
  /** Achievement claims (#1409), booked in the shadow ledger. */
  achievements: AchievementClaimStore;
  /** The tournament podium (#1346 T6), booked in the shadow ledger. */
  tournaments: TournamentStore;
  /** The economy cutover (#1347 plan T1): epochs and the opening of each synced profile. */
  cutover: EconomyCutoverStore;
  /** Invite friends (#1703): codes, a guest device's pending code, the referrals and their payout. */
  referrals: ReferralStore;
  /** Friends (#2326): requests and friendships by public id, and the 'Allow friend requests' switch on the board entry. */
  friends: FriendsStore;
  /** Ratings, feedback and bug reports (#3096); the account's own go with it. */
  feedback: FeedbackStore;
  /** Device subscriptions for messages to a closed game (#3210); the account's own go with it. */
  push: PushStore;
  accounts: AccountSaveStore;
  deletions: AccountDeletionStore;
  /** `maxDevices`: refuse (QuotaError) when this many devices exist already. `onCount` observes the committed population after insertion. */
  createDevice(secretHash: string, maxDevices?: number, onCount?: (count: number) => void): Promise<string>;
  /** Deletes anonymous devices last active at or before `inactiveBefore` (epoch ms), cascading docs including tombstones. Account-linked devices are exempt. */
  expireUnusedDevices(inactiveBefore: number): Promise<number>;
  /** Successful authentication renews anonymous-device activity on the server clock. */
  deviceBySecretHash(hash: string): Promise<string | null>;
  /** All or nothing: with `quota`, a push that would leave the device over a bound throws QuotaError and stores nothing. */
  upsert(deviceId: string, docs: SyncDoc[], quota?: DeviceQuota, guard?: GrowthGuard): Promise<StoreResult>;
  /** The stored documents under `keys` (tombstones included); keys without a document are absent. Not part of the `upsert` transaction. */
  current(deviceId: string, keys: DocKey[]): Promise<SyncDoc[]>;
  since(deviceId: string, cursor: number, limit: number): Promise<{ docs: SyncDoc[]; cursor: number }>;
}

/** Irreversible cloud denial for account deletion (`{ error: 'cloud-deleted' }`); never retry as guest registration. */
export class CloudDeletedError extends Error { constructor(){super('cloud-deleted');} }
export class CloudUnavailableError extends Error { constructor(){super('cloud-unavailable');} }
