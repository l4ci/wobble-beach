import { onlineMatch } from '../../../src/game/online-match';
import type { Profile } from '../../../src/config/types';
import type { HandshakeResult } from '../../../src/net/handshake';
import { fakeLink } from '../net/fake-channel';
import { describe, expect, it, vi } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { questParticipants } from '../../../src/app/quest-context';
import { recordStartedPlay } from '../../../src/app/play-history';
import { createSessionFacade, type SessionOps } from '../../../src/app/session-facade';
import { newRun, runRivalAt } from '../../../src/game/run';
import { effTarget, matchConfig, matchReplayRules, ruleInputs } from '../../../src/game/match-rules';
import { clearMatchVariant } from '../../../src/game/match-variant';
import { runMatch, runOutcome, selectRunMatch, type RunOutcome } from '../../../src/game/run-match';
import { gameOver, newGame, type GameOverDeps, type MatchStartDeps } from '../../../src/game/session';
import { createAppState } from '../../../src/game/state';
import { effectiveBotLevel } from '../../../src/game/weekly-event';
import { seededRng } from '../../../src/sim/rng';
import { isMatchTicketRequest, type MatchTicketRequest } from '@wobble/shared/protocol';
import { createLocalTickets } from '../../../src/app/local-tickets';
import type { TicketClient } from '../../../src/app/online/match-ticket';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { CANONICAL_VERSION } from '../../../src/profile/canonical-match';
import { marks } from '../app/ticket-reply';

const DECLARED = { loadout: { skin: 'bumps', parts: [], color: 'Orange', ball: 'standard' }, questPeriod: { daily: '2026-11-27', weekly: '2026-11-23' } };

const deps = () => ({ rng: seededRng(5), profileOf: () => null, pickPersonality: () => 'sprinter', generateBot: () => ({ name: 'RANDOM', skin: { id: 'classic', parts: [] } }),
  replay: { meta: () => ({ id: 'r', createdAt: 0, build: 'b' }), save: vi.fn() }, openMatch: { write: vi.fn(), clear: vi.fn() } }) as unknown as MatchStartDeps;
/** A session that is about to play match `step` of run 9, with ordinary settings that must not reach it. */
function due(step = 4, mine: 'Blau' | 'random' = 'random') {
  const app = createAppState({ rng: seededRng(1), createFxState }), s = app.session, rival = runRivalAt(newRun(9).seed, step, mine);
  s.turbo = true; s.setsMode = 5; s.level = 2; s.custom = { ...s.custom, on: true, target: 21 } as typeof s.custom;
  selectRunMatch(s, { seed: 9, rules: { v: 1, step, picks: ['feet', 'start'] }, rival });
  return { app, s, rival };
}

describe('#2976 a run match in the session', () => {
  it('plays only the rules of the run, against the rival of the step', () => {
    const { app, s, rival } = due();
    expect(ruleInputs(s)).toMatchObject({ mode: 'bot', turbo: false, setsMode: 1, custom: { on: false }, run: { v: 1, step: 4, picks: ['feet', 'start'] } });
    expect(effectiveBotLevel(s)).toBe(1);
    const d = deps();
    newGame(app, d);
    expect(s.botIdentities[1]!.skin.id).toBe(rival.person.skin.id);
    expect(s.botIdentities[1]!.name).not.toBe('RANDOM');
    expect([s.arena, s.daytime]).toEqual([rival.arena, rival.daytime]);
    expect(s.personality).toEqual(['classic', rival.style]);
    expect(matchReplayRules(s).run).toEqual({ v: 1, step: 4, picks: ['feet', 'start'] });
    expect(effTarget(app)).toBe(5);
    expect(() => matchConfig(app)).not.toThrow();
    expect(s.match.score).toEqual([1, 0]);
  });
  it('stays out of the history and the win streak, saves no replay, and is kept to go on after a reload', () => {
    const { app, s } = due(), d = deps(), save = vi.fn(), saveStreak = vi.fn();
    s.streaks[1] = { cur: 4, best: 6 };
    newGame(app, d);
    expect(vi.mocked(d.openMatch!.write).mock.lastCall![0]).toMatchObject({ variant: { kind: 'run', seed: 9, step: 4 }, ticketId: null });
    const p = { id: 'p1', color: 'Blau', skin: { id: 'plain', parts: [] } } as unknown as Profile;
    expect(questParticipants(s, side => side === 0 ? p : null)).toMatchObject([{ profileId: 'p1', side: 0, botLevel: 1, rules: { mode: 'bot', run: { step: 4 } } }]);   // quests count it (#3099)
    recordStartedPlay(s, save);
    expect(save.mock.calls).toEqual([[null, 'run']]);   // no history, but the PLAY panel opens on it again (#3084)
    gameOver(app, 1, s.match.stats!, { burstConfetti() {}, buzz() {}, recordProfileGame() {}, saveStreak } as unknown as GameOverDeps);
    expect(saveStreak).not.toHaveBeenCalled();
    expect(s.streaks[1]).toEqual({ cur: 4, best: 6 });
  });
  it.each(['Blau', 'random'] as const)('the rival wears the colour of the run, whatever colour the bot has in the settings (player: %s)', mine => {
    const { app, s, rival } = due(4, mine);
    s.playerColor = mine; s.botColorChoice = rival.color === 'Rot' ? 'Gelb' : 'Rot';
    newGame(app, deps());
    expect(s.resolvedColor[1]).toBe(rival.color);
    expect(s.resolvedColor[0]).not.toBe(rival.color);
    expect(s.botColorChoice).not.toBe(rival.color);
  });
  it('the next ordinary match has the player\'s own rules again', () => {
    const { s } = due();
    clearMatchVariant(s);
    expect(runMatch(s)).toBeNull();
    expect(ruleInputs(s)).toMatchObject({ turbo: true, setsMode: 5 });
    expect(ruleInputs(s).run).toBeUndefined();
  });
  it.each([
    ['won', 'over', [1, 0], null], ['lost', 'over', [0, 1], null], ['gaveUp', 'over', [0, 0], { giver: 0 }], ['left', 'paused', [0, 0], null],
    ['lost', 'paused', [0, 1], null, 'over'], ['won', 'paused', [1, 0], null, 'over'],   // a pause over the finished match
  ] as const)('reports %s (%s)', (end, phase, sets, giveUp, pausedFrom: 'over' | 'play' = 'play') => {
    const { s } = due();
    s.match.phase = phase; s.pausedFrom = phase === 'paused' ? pausedFrom : null; s.match.sets = [...sets]; s.match.score = [5, 3]; s.giveUp = giveUp;
    expect(runOutcome(s)).toEqual({ end, score: [5, 3] });
  });
});

describe('#2976 leaving a run match', () => {
  it('a finished one never restarts: every way on leads back to the run, with its outcome', () => {
    const { app, s } = due(), left: RunOutcome[] = [], startOrRestart = vi.fn();
    const game = { startOrRestart, toMainMenu: () => { s.match.phase = 'menu'; clearMatchVariant(s); } } as unknown as SessionOps;
    const facade = createSessionFacade({ app, deps: () => ({} as never), navigation: () => ({ changed() {} }), game, rerollAfterQuit() {}, afterMainMenu() {}, afterRun: o => { left.push(o); } });
    s.match.phase = 'over'; s.match.sets = [1, 0]; s.match.score = [5, 3];
    facade.startOrRestart();
    expect(startOrRestart).not.toHaveBeenCalled();
    expect(left).toEqual([{ end: 'won', score: [5, 3] }]);
    facade.toMainMenu();
    expect(left).toHaveLength(1);
  });
});

describe('#2976 the server ticket of a run match', () => {
  it('names the run, and the spare ticket of an ordinary match does not serve it', async () => {
    const { s } = due(), requests: MatchTicketRequest[] = [];
    clearMatchVariant(s);
    s.turbo = false; s.setsMode = 1; s.custom = { ...CUSTOM_DEFAULT };
    const client = {
      usable: () => true,
      issue: async (req: MatchTicketRequest) => {
        requests.push(req);
        return { ok: true, status: 201, body: { id: `t${requests.length}`, side: 0, mode: 'bot', seed: 42, initialFrame: req.initialFrame ?? 0, version: CANONICAL_VERSION, expiresAt: 1e12, declared: DECLARED,
          rules: { ...req.rules, level: req.level ?? 0, ...(req.personality ? { personality: req.personality } : {}) } } };
      },
      join: vi.fn(), rankedPass: vi.fn(), checkpoint: vi.fn(), submit: vi.fn(), status: vi.fn(), publicId: vi.fn(), bracket: vi.fn(), ...marks(), register: vi.fn(),
    } as unknown as TicketClient;
    const tickets = createLocalTickets({ client, now: () => 0, declared: () => DECLARED, account: () => 'account', log: { info() {}, warn() {} } });
    const ordinary = tickets.start(s, () => 'p0', () => true);
    if (ordinary.kind !== 'wait') throw new Error('expected ticket wait');
    await ordinary.until;
    expect(ordinary.resume().ticket).not.toBeNull();
    const asked = requests.length;
    expect(asked).toBeGreaterThan(0);
    selectRunMatch(s, { seed: 9, rules: { v: 1, step: 1, picks: [] }, rival: runRivalAt(1, 1, 'random') });
    s.level = 0;
    const own = tickets.start(s, () => 'p0', () => true);
    if (own.kind !== 'wait') throw new Error('the ticket of another match was taken');
    await own.until;
    expect(own.resume().ticket).not.toBeNull();
    const asks = requests.slice(asked);
    expect(asks).toHaveLength(1);   // no spare one: the next match of a run has other rules
    expect(isMatchTicketRequest(asks[0])).toBe(true);
    expect(asks[0]).toMatchObject({ mode: 'bot', profileId: 'p0', level: 0, rules: { turbo: false, setsMode: 1, run: { v: 1, step: 1, picks: [] } } });
  });
});

describe('#2976 an online match opens during a run', () => {
  const look = (name: string) => ({ name, color: 'Blau', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null });
  const HANDSHAKE = { rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } }, seed: 7, daytime: 'noon', seasons: [], maxPredictionTicks: 8, delay: 3, cosmetics: [look('Hanna'), look('Gus')] } as unknown as HandshakeResult;
  const online = (app: ReturnType<typeof due>['app'], side: 0 | 1) => onlineMatch(app).start({ result: HANDSHAKE, side, channel: fakeLink({ seed: 3 }).ends[side], build: 'b' });
  const facadeOf = (app: ReturnType<typeof due>['app'], left: RunOutcome[], extra: object = {}) => createSessionFacade({
    app, deps: () => ({} as never), navigation: () => ({ changed() {} }), rerollAfterQuit() {}, afterMainMenu() {}, afterRun: o => { left.push(o); },
    game: { startMatch: vi.fn(), toMainMenu: () => { onlineMatch(app).leave(); app.session.match.phase = 'menu'; } } as unknown as SessionOps, ...extra,
  });

  it.each([['host', 0], ['guest', 1]] as const)('as %s: the online result is not the one of the run', (_, side) => {
    const { app, s } = due(), left: RunOutcome[] = [];
    s.match.phase = 'play';
    online(app, side);
    expect(runMatch(s)).toBeNull();
    s.match.phase = 'over'; s.match.sets = [1, 0];
    onlineMatch(app).leave();
    expect(s.mode).toBe('bot');
    expect(runMatch(s)).toBeNull();
    facadeOf(app, left).toMainMenu();
    expect(left).toEqual([]);
  });
  it('a start that still waits for its code loses to the online match', async () => {
    const { app, s } = due(), left: RunOutcome[] = [], started = vi.fn();
    s.match.phase = 'menu';
    let loaded = (): void => {};
    const code = new Promise<void>(resolve => { loaded = resolve; });
    const facade = facadeOf(app, left, { view: { ready: () => false, load: () => code, failed() {} }, game: { startMatch: started, toMainMenu: () => { onlineMatch(app).leave(); } } });
    facade.startMatch();
    online(app, 0);
    loaded(); await code; await Promise.resolve();
    expect(started).not.toHaveBeenCalled();
    s.match.phase = 'over'; s.match.sets = [0, 1];
    onlineMatch(app).leave();
    facade.toMainMenu();
    expect(left).toEqual([]);
  });
});
