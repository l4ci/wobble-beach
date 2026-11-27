import type { Reply } from '../../../src/app/online/match-ticket';

/** A refused ticket-route reply, as `TicketClient` maps it: `status` 0 for a network error, a timeout or a signed-out seat. */
export const failure = (status: number, error: string | null): Reply<never> => ({ ok: false, status, error, reason: null, retryAfterMs: null });
