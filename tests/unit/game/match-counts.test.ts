import { describe, expect, it } from 'vitest';
import { countsForQuests, offRecord, takesTicket } from '../../../src/game/match-counts';
import type { MatchVariant, Session } from '../../../src/game/state';
import { MOVES_STANDARD } from '../../../src/config/moves';

/** Every kind of local match against a bot (#3243): no variant, each `MatchVariant` kind, a playtest that is a trial (#3065), and one of two against two (#3338). */
type Kind = MatchVariant['kind'] | 'plain' | 'trial' | 'team playtest';
interface Row { variant: unknown; ticket: boolean; history: boolean; quests: boolean }

const TABLE: Record<Kind, Row> = {
  plain: { variant: null, ticket: true, history: true, quests: true },
  event: { variant: { kind: 'event' }, ticket: true, history: true, quests: true },
  career: { variant: { kind: 'career' }, ticket: true, history: true, quests: true },
  playtest: { variant: { kind: 'playtest', level: 1, moves: MOVES_STANDARD }, ticket: true, history: false, quests: false },
  trial: { variant: { kind: 'playtest', level: 1, moves: MOVES_STANDARD, trial: {} }, ticket: false, history: false, quests: false },
  run: { variant: { kind: 'run' }, ticket: true, history: false, quests: true },
  team: { variant: { kind: 'team' }, ticket: false, history: false, quests: false },
  'team playtest': { variant: { kind: 'team', level: 1, moves: MOVES_STANDARD }, ticket: false, history: false, quests: false },
};

const session = (variant: unknown, over: object = {}) =>
  ({ mode: 'bot', attract: false, matchVariant: variant, online: { rules: {}, team: null }, ...over }) as unknown as Session;

describe('whether a match counts (#3243)', () => {
  it.each(Object.entries(TABLE))('%s', (_kind, { variant, ticket, history, quests }) => {
    const s = session(variant);
    expect({ ticket: takesTicket(s), history: !offRecord(s), quests: countsForQuests(s) }).toEqual({ ticket, history, quests });
  });

  it('takes no ticket for the attract match, bot against bot or online', () => {
    expect(takesTicket(session(null, { attract: true }))).toBe(false);
    expect(takesTicket(session(null, { mode: 'bots' }))).toBe(false);
    expect(takesTicket(session(null, { mode: 'online' }))).toBe(false);
    expect(takesTicket(session(null, { mode: '2p' }))).toBe(true);
    expect(takesTicket(session(null, { mode: 'tournament' }))).toBe(true);
  });
});
