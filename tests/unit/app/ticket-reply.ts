import { vi } from 'vitest';
import type { MatchStartReply } from '@wobble/shared/protocol';
import type { Reply } from '../../../src/app/online/match-ticket';

/** A refused ticket-route reply, as `TicketClient` maps it: `status` 0 for a network error, a timeout or a signed-out seat. */
export const failure = (status: number, error: string | null): Reply<never> => ({ ok: false, status, error, reason: null, retryAfterMs: null });

/**
 * The start mark and release routes of a local ticket (#2706): the mark answers `seed` (the fakes' ticket seed by default), the
 * release 204. Spread into a fake `TicketClient`.
 */
export const marks = (seed = 424242) => ({
  start: vi.fn((_id: string) => Promise.resolve<Reply<MatchStartReply>>({ ok: true, status: 200, body: { seed } })),
  release: vi.fn((_id: string) => Promise.resolve<Reply<null>>({ ok: true, status: 204, body: null })),
});
