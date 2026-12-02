import { describe, expect, it } from 'vitest';
import type { MatchTicket } from '@wobble/shared/protocol';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import type { BotPersonalityId } from '../../../src/config/bot-personality';
import { startSnapshot } from '../../../src/app/local-tickets';
import { ticketFits, ticketRequest, type TicketAsk } from '../../../src/app/ticket-issuer';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import { CANONICAL_VERSION } from '../../../src/profile/canonical-match';
import { seededRng } from '../../../src/sim/rng';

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

describe('startSnapshot: the start and the spare ask for the pairs the matches will play', () => {
  it('asks this start for the first draw and the spare for the next one', () => {
    const app = createAppState({ createFxState, rng: seededRng(1) });
    const s = app.session;
    s.mode = 'bot'; s.botPersonality = 'random';
    s.personalityDraws = [['wall', 'sprinter'], ['smasher', 'lobber']];
    const snap = startSnapshot(s, () => 'p0', () => false);
    expect(snap.req?.personality).toEqual(['classic', 'sprinter']);
    expect(snap.next?.personality).toEqual(['classic', 'lobber']);
    s.botPersonality = 'trickster';
    const fixed = startSnapshot(s, () => 'p0', () => false);
    expect(fixed.req?.personality).toEqual(['classic', 'trickster']);
    expect(fixed.next?.personality).toEqual(['classic', 'trickster']);
  });
});
