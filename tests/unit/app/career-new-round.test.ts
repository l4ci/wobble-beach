import { describe, expect, it, vi } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import * as G from '../../../src/game/session';
import { createAppState } from '../../../src/game/state';
import { createSessionFacade } from '../../../src/app/session-facade';
import { createLocalTickets } from '../../../src/app/local-tickets';
import type { TicketClient } from '../../../src/app/online/match-ticket';
import { careerMatch, selectCareer } from '../../../src/game/career';
import { selectWeeklyEvent } from '../../../src/game/weekly-event';
import { CAREER_LENGTH, CAREER_OPPONENTS } from '../../../src/data/career';
import { t } from '../../../src/i18n';
import { seededRng } from '../../../src/sim/rng';
import { weeklyEventAt } from '@wobble/shared/protocol';
import type { ProfileStats } from '../../../src/config/types';
import { marks } from './ticket-reply';

const noop = () => {};

// #1836: in a career match, "New round" on the end screen (and Space/Enter, the same `startOrRestart`) climbs the ladder.
function rig(opts: { requests?: Record<string, unknown>[] } = {}) {
  const opened = { career: 0, started: 0 };
  const rng = seededRng(3), app = createAppState({ createFxState, rng }), s = app.session;
  // `session.profile` carries the career progress; the dressing deps see no profile, as a guest seat would.
  const profile = { id: 'p1', color: 'Blau', inventory: [] };
  s.mode = 'bot'; s.profile = profile as never;
  s.stats.p1 = { careerStep: 0 } as ProfileStats;
  const deps: G.SessionDeps = {
    rng, profileOf: () => null, burstConfetti: noop, buzz: noop, tourRecord: noop,
    recordProfileGame: noop, recordGiveUp: noop, saveStreak: noop, openMenu: noop, closeMenu: noop, showTournamentUi: noop, flashControlHint: noop,
    generateBot: () => ({ name: 'Random Bot', skin: { id: 'bumps', parts: [] } }),
  };
  // Observe the request sent to the server through the real ticket collaborator.
  const client: TicketClient = {
    usable: () => true,
    issue: async req => {
      opts.requests!.push({ ...req });
      return { ok: true, status: 201, body: { id: `ticket-${opts.requests!.length}`, side: 0, mode: req.mode,
        seed: 42, initialFrame: req.initialFrame ?? 0, version: req.version, expiresAt: 60_000, declared: req.declared,
        rules: { ...req.rules, level: req.level ?? 1, ...(req.personality ? { personality: req.personality } : {}) },
        ...(req.career ? { career: req.career } : {}) } };
    },
    join: vi.fn(), rankedPass: vi.fn(), checkpoint: vi.fn(), submit: vi.fn(), status: vi.fn(), publicId: vi.fn(), bracket: vi.fn(), ...marks(), register: vi.fn(),
  };
  const declared = { loadout: { skin: 'bumps', parts: [], color: 'Orange', ball: 'standard' }, questPeriod: { daily: '2026-11-27', weekly: '2026-11-23' } };
  const tickets = opts.requests ? createLocalTickets({ client, now: () => 0, declared: () => declared, account: () => 'account', log: { info() {}, warn() {} } }) : undefined;
  const facade = createSessionFacade({ app, deps: () => deps, navigation: () => ({ changed: noop }), game: G, rerollAfterQuit: noop, afterMainMenu: noop,
    seatProfile: i => (i === 0 ? profile : null) as never, ...(tickets ? { tickets } : {}),
    openCareer: () => { opened.career++; }, matchStarted: () => { opened.started++; } });
  /** Plays a career match against `index` and ends it with the step the settlement left. */
  const played = async (index: number, stepAfter: number): Promise<void> => {
    selectCareer(s, CAREER_OPPONENTS[index]!.id);
    const before = opened.started;
    facade.startMatch();
    await vi.waitFor(() => expect(opened.started).toBe(before + 1));
    s.stats.p1!.careerStep = stepAfter;
    s.match.phase = 'over';
  };
  return { app, s, facade, played, opened };
}

describe('career "New round" (#1836)', () => {
  it('after a win that raises the step, starts the new next opponent with its rules, level and look', async () => {
    const r = rig();
    await r.played(0, 1);
    r.facade.startOrRestart();
    const next = CAREER_OPPONENTS[1]!;
    expect(careerMatch(r.s)?.id).toBe(next.id);
    expect(r.s.match.phase).not.toBe('over');
    expect(G.matchConfig(r.app).level).toBe(next.level);
    expect(r.s.botIdentities[1]?.name).toBe(t(next.nameKey));
  });

  it('after a loss, plays the same next opponent again', async () => {
    const r = rig();
    await r.played(1, 1);
    r.facade.startOrRestart();
    expect(careerMatch(r.s)?.id).toBe(CAREER_OPPONENTS[1]!.id);
  });

  it('after a win over an already beaten opponent, starts the current next opponent', async () => {
    const r = rig();
    await r.played(0, 3);
    r.facade.startOrRestart();
    expect(careerMatch(r.s)?.id).toBe(CAREER_OPPONENTS[3]!.id);
    expect(r.s.botIdentities[1]?.name).toBe(t(CAREER_OPPONENTS[3]!.nameKey));
  });

  // #1852: a complete career has no next opponent; New round opens the career screen and starts nothing.
  it('after the last opponent is beaten, opens the career screen and starts no match or ticket', async () => {
    const requests: Record<string, unknown>[] = [];
    const r = rig({ requests }), last = CAREER_LENGTH - 1;
    await r.played(last, CAREER_LENGTH);
    const asked = requests.length, started = r.opened.started, identity = r.s.matchIdentity;
    r.facade.startOrRestart();
    expect(r.opened.career).toBe(1);
    expect(r.opened.started).toBe(started);
    expect(r.s.matchIdentity).toBe(identity);
    expect(requests.length).toBe(asked);
    expect(r.s.match.phase).not.toBe('over');
    expect(careerMatch(r.s)).toBeNull();
  });

  it('before the career is complete, never opens the career screen', async () => {
    const r = rig();
    await r.played(CAREER_LENGTH - 1, CAREER_LENGTH - 1);
    r.facade.startOrRestart();
    expect(r.opened.career).toBe(0);
    expect(careerMatch(r.s)?.id).toBe(CAREER_OPPONENTS[CAREER_LENGTH - 1]!.id);
  });

  it('asks the ticket for the new opponent, not the one just played', async () => {
    const requests: Record<string, unknown>[] = [];
    const r = rig({ requests });
    await r.played(0, 1);
    expect(requests.at(-1)?.career).toBe(CAREER_OPPONENTS[0]!.id);
    await new Promise(resolve => setTimeout(resolve, 0));
    r.facade.startOrRestart();
    await vi.waitFor(() => expect(requests.at(-1)?.career).toBe(CAREER_OPPONENTS[1]!.id));
    await vi.waitFor(() => expect(r.opened.started).toBe(2));
    expect(r.s.record?.ticket).toBeTruthy();
  });

  it('outside a career match, "New round" keeps the match context as today', () => {
    const r = rig();
    r.facade.startMatch(); r.s.match.phase = 'over';
    r.facade.startOrRestart();
    expect(r.s.matchVariant).toBeNull();
    const event = weeklyEventAt(Date.UTC(2026, 10, 28, 12))!;
    selectWeeklyEvent(r.s, event, r.s.level);
    const variant = r.s.matchVariant;
    r.facade.startMatch(); r.s.match.phase = 'over';
    r.facade.startOrRestart();
    expect(r.s.matchVariant).toEqual(variant);
  });
});
