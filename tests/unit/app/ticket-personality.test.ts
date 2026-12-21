import { describe, expect, it, vi } from 'vitest';
import type { MatchTicket, MatchTicketRequest } from '@wobble/shared/protocol';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import type { BotPersonalityId } from '../../../src/config/bot-personality';
import { createLocalTickets } from '../../../src/app/local-tickets';
import type { TicketClient } from '../../../src/app/online/match-ticket';
import { ticketFits, ticketRequest, type TicketAsk } from '../../../src/app/ticket-issuer';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import { CANONICAL_VERSION } from '../../../src/profile/canonical-match';
import { seededRng } from '../../../src/sim/rng';
import { marks } from './ticket-reply';

// #1724 T3: the concrete pair a bot match plays goes into its ticket request, and a ticket for another pair is refused, so the
// server never re-simulates another bot than the client played.
type Pair = [BotPersonalityId, BotPersonalityId];
const DECLARED = { loadout: { skin: 'bumps', parts: [], color: 'Orange', ball: 'standard' }, questPeriod: { daily: '2026-11-27', weekly: '2026-11-23' } };
const RULES: RuleInputs = { mode: 'bot', turbo: false, setsMode: 3, custom: { ...CUSTOM_DEFAULT } };
const bot = (personality?: Pair): TicketAsk => ({ mode: 'bot', rules: RULES, level: 2, initialFrame: 77, declared: DECLARED, profiles: ['p0', null], declared1: null, ...(personality ? { personality } : {}) }) as TicketAsk;
const ticketOf = (personality?: Pair): MatchTicket => ({
  id: 't1', side: 0, mode: 'bot', seed: 42, initialFrame: 77, version: CANONICAL_VERSION, expiresAt: 1, declared: DECLARED,
  rules: { mode: 'bot', turbo: false, setsMode: 3, level: 2, custom: { ...CUSTOM_DEFAULT }, ...(personality ? { personality } : {}) },
});

describe('ticket request and reply check carry the personality', () => {
  it('asks for the resolved pair; a Classic match names none (absent plays classic)', () => {
    expect((ticketRequest(bot(['classic', 'smasher'])) as { personality?: Pair }).personality).toEqual(['classic', 'smasher']);
    expect(ticketRequest(bot(['classic', 'classic']))).not.toHaveProperty('personality');
    expect(ticketRequest(bot())).not.toHaveProperty('personality');
  });

  it('refuses a ticket for another pair, and reads a ticket without one as Classic', () => {
    expect(ticketFits(ticketOf(['classic', 'smasher']), bot(['classic', 'smasher']))).toBe(true);
    expect(ticketFits(ticketOf(['classic', 'wall']), bot(['classic', 'smasher']))).toBe(false);
    expect(ticketFits(ticketOf(), bot(['classic', 'smasher']))).toBe(false);
    expect(ticketFits(ticketOf(['classic', 'smasher']), bot())).toBe(false);
    expect(ticketFits(ticketOf(), bot(['classic', 'classic']))).toBe(true);
    expect(ticketFits(ticketOf(['classic', 'classic']), bot())).toBe(true);
  });
});

describe('local start and spare request the pairs the matches will play', () => {
  it('asks this start for the first draw and the spare for the next one', async () => {
    const app = createAppState({ createFxState, rng: seededRng(1) });
    const s = app.session;
    s.mode = 'bot';
    s.personalityDraws = [['wall', 'sprinter'], ['smasher', 'lobber']];
    const requests: MatchTicketRequest[] = [];
    const client: TicketClient = {
      usable: () => true,
      issue: async req => {
        requests.push(req);
        return { ok: true, status: 201, body: { ...ticketOf(), initialFrame: req.initialFrame ?? 0,
          rules: { ...req.rules, level: req.level ?? 0, personality: req.personality } } };
      },
      join: vi.fn(), rankedPass: vi.fn(), checkpoint: vi.fn(), submit: vi.fn(), status: vi.fn(), publicId: vi.fn(), bracket: vi.fn(), ...marks(), register: vi.fn(),
    };
    const tickets = createLocalTickets({ client, now: () => 0, declared: () => DECLARED, account: () => 'account', log: { info() {}, warn() {} } });
    const start = tickets.start(s, () => 'p0', () => true);
    expect(start.kind).toBe('wait');
    if (start.kind !== 'wait') throw new Error('expected ticket wait');
    await start.until;
    expect(start.resume().ticket).not.toBeNull();
    expect(requests[0]?.personality).toEqual(['classic', 'sprinter']);
    expect(requests[1]?.personality).toEqual(['classic', 'lobber']);
  });
});
