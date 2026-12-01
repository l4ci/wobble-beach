import { CANONICAL_VERSION } from '@wobble/shared/match';
import type { MatchEnding, VerifiedResult } from '@wobble/shared';
import type { StoredTicket } from '../src/match-store';

/** A bot ticket of `accountId`/`profileId` for the referral tests (#1703); `second` seats an opponent. */
export const ticket = (id: string, accountId: string, profileId: string, issuedAt: number, second: [string, string] | null = null): StoredTicket => ({
  id, accountId, profileId, opponentAccountId: second?.[0] ?? null, opponentProfileId: second?.[1] ?? null,
  version: CANONICAL_VERSION, issuedAt, expiresAt: issuedAt + 1_000_000, initialFrame: 0, seed: 1, mode: 'bot',
  rules: { mode: 'bot', level: 2, turbo: false, setsMode: 1, custom: { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3, net: 1, bounce: 1, blob: 1 } },
  declared: { loadout: { skin: 'plain', parts: [], color: 'Grün', ball: 'ball:white' }, questPeriod: { daily: '2026-11-28', weekly: '2026-11-23' } },
} as unknown as StoredTicket);
/** The verified result of `ticket(id, …)`: seat 0 wins 15:5. */
export const result = (id: string, ending?: MatchEnding): VerifiedResult => ({ ticketId: id, version: CANONICAL_VERSION, mode: 'bot', winner: 0, score: [15, 5], sets: [1, 0], setScores: [[15, 5]], smashes: [2, 0], ticks: 600, playSeconds: 10, checksum: 1, ...(ending ? { ending } : {}) });
