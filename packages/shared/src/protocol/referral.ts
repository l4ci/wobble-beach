import { bool, exact, int, list, nullable, obj, str, type Check } from './check';

/** Invite codes (#1703): 8 characters from an alphabet without 0/O/1/I. The server mints them; the client only carries them. */
export const REFERRAL_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const REFERRAL_CODE_LENGTH = 8;
export const isReferralCode: Check<string> = (v): v is string => typeof v === 'string' && new RegExp(`^[${REFERRAL_CODE_ALPHABET}]{${REFERRAL_CODE_LENGTH}}$`).test(v);

/**
 * Body of `PUT /v4/referral/pending`: the code of an invite link, sent with the guest device's key. The device keeps the first
 * unexpired code (30 days on the server clock); an unknown code stores nothing. 204 either way; 409 `not-a-guest` for a device
 * that is linked to an account.
 */
export interface ReferralPendingRequest { code: string }
export const isReferralPendingRequest: Check<ReferralPendingRequest> = exact<ReferralPendingRequest>({ code: isReferralCode });

/**
 * One invited player as the inviter sees it. `name` is the invitee's board-entry name, null when there is none or the account
 * was deleted; `invitedAt` is when the account was opened from the link; `games` of `needed` counted matches; `paid` once both
 * sides got the gold.
 */
export interface ReferralRow { name: string | null; invitedAt: number; games: number; needed: number; paid: boolean }
export const isReferralRow: Check<ReferralRow> = obj<ReferralRow>({ name: nullable(str(1)), invitedAt: int(0), games: int(0), needed: int(1), paid: bool });

/** Reply of `GET /v4/account/referrals`: the account's code, its invite link, the paid rows not yet seen, and the rows oldest first. */
export interface ReferralsReply { code: string; link: string; unseen: number; rows: ReferralRow[] }
export const isReferralsReply: Check<ReferralsReply> = obj<ReferralsReply>({ code: isReferralCode, link: str(1), unseen: int(0), rows: list(isReferralRow) });

/**
 * Reply of `GET /v4/referral/invitation/:code` (#1806): what the invite question shows before the code is kept. `name` is the
 * inviter's board-entry name, null when there is none; `gold` is the server's reward per side (`REFERRAL_GOLD`).
 */
export interface ReferralInvitationReply { name: string | null; gold: number }
export const isReferralInvitationReply: Check<ReferralInvitationReply> = obj<ReferralInvitationReply>({ name: nullable(str(1)), gold: int(1) });
