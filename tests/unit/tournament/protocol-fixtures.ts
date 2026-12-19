import type { MatchDeclared, MatchTicketMode, MatchTicketRequest } from '@wobble/shared/protocol';

export const DECLARED: MatchDeclared = { loadout: { skin: 'plain', parts: [], color: 'Orange', ball: 'standard' }, questPeriod: { daily: '2026-11-19', weekly: '2026-11-16' } };

/** A well-formed ticket request of `mode` with default rules. */
export function ticketRequest(mode: Exclude<MatchTicketMode, 'online'>): MatchTicketRequest {
  return {
    version: 'sim-1.economy-1', declared: DECLARED, mode,
    rules: { mode, custom: { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1, arena: 0, daytime: 0 }, turbo: false, setsMode: 1 },
    level: 1, initialFrame: 0,
  };
}
