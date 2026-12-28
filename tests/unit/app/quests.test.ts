import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { newProfileStats } from '../../../src/profile/model';
import { createQuests } from '../../../src/app/quests';
const api = vi.hoisted(() => ({
  activate: vi.fn(async () => { }),
  refresh: vi.fn(async () => { }),
  start: vi.fn((..._args: unknown[]) => { }),
  settle: vi.fn(async () => { }),
  abandon: vi.fn(),
  replace: vi.fn(),
  subscribe: vi.fn(),
  view: vi.fn(),
  retry: vi.fn(),
  dispose: vi.fn()
}));
const loadLateTexts = vi.hoisted(() => vi.fn(async () => { }));
vi.mock('../../../src/app/quest-service', () => ({ createQuestService: () => api }));
vi.mock('../../../src/i18n', async original => ({ ...await original<typeof import('../../../src/i18n')>(), loadLateTexts }));
beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => vi.unstubAllGlobals());
async function fixture() {
  const handlers = new Map<string, () => void>();
  const doc = { hidden: false, addEventListener: (name: string, run: () => void) => handlers.set(name, run) };
  vi.stubGlobal('document', doc);
  const S = createAppState({ rng: seededRng(1), createFxState }).session;
  const binding = createQuests({ S, repo: { saveStats: vi.fn() }, reportSave: vi.fn() });
  S.profile = {
    id: 'p',
    name: 'P',
    color: 'Rot',
    country: 'DE',
    device: 'wasd',
    ball: 'ball:logo',
    ballEquipmentVersion: 2,
    skin: { id: 'plain', parts: ['cap'] },
    inventory: ['plain', 'cap']
  };
  S.profiles = [S.profile];
  S.stats.p = newProfileStats();
  return {
    binding,
    S,
    doc,
    handlers
  };
}
it('remains idle before bootstrap and initializes once with intentional foreground activation', async () => {
  const { binding } = await fixture();
  binding.activateQuestProfile();
  binding.refreshQuests(true);
  binding.startQuestMatch(() => null);
  expect(api.activate).not.toHaveBeenCalled();
  expect(api.start).not.toHaveBeenCalled();
  let release!: () => void;
  api.activate.mockImplementationOnce(() => new Promise<void>(resolve => {
    release = resolve;
  }));
  let ready = false;
  const initial = binding.initializeQuests().then(() => {
    ready = true;
  });
  await Promise.resolve();
  expect(ready).toBe(false);
  expect(api.activate).toHaveBeenCalledWith('p', true);
  release();
  await initial;
  await binding.initializeQuests();
  expect(api.activate).toHaveBeenCalledTimes(1);
});
it('only counts actual foreground activation and refreshes passively without manufacturing visits', async () => {
  const { binding, doc, handlers } = await fixture();
  await binding.initializeQuests();
  vi.clearAllMocks();
  doc.hidden = true;
  handlers.get('visibilitychange')!();
  binding.refreshQuests(true);
  expect(api.activate).not.toHaveBeenCalled();
  doc.hidden = false;
  handlers.get('visibilitychange')!();
  expect(api.activate).toHaveBeenCalledWith('p', true);
  binding.refreshQuests();
  expect(api.refresh).toHaveBeenCalledOnce();
});
it('passes concrete start snapshots and copied full-set terminal evidence to the service', async () => {
  const { binding, S } = await fixture();
  await binding.initializeQuests();
  S.mode = 'bot';
  S.matchIdentity = 7;
  S.resolvedColor[0] = 'Gold';
  binding.startQuestMatch(() => S.profile);
  S.profile!.skin.parts.length = 0;
  expect(api.start.mock.calls[0]![0]).toEqual([expect.objectContaining({
      profileId: 'p',
      side: 0,
      matchId: '7',
      loadout: {
        color: 'Gold',
        items: ['plain', 'cap'],
        ball: 'ball:logo'
      }
    })]);
  S.match.setScores = [[15, 9], [10, 15], [15, 12]];
  S.match.stats.smashes = [3, 4];
  binding.settleQuestMatch(0, S.match.stats);
  expect(api.settle).toHaveBeenCalledWith(expect.objectContaining({
    endKind: 'normal',
    setScores: [[15, 9], [10, 15], [15, 12]],
    winner: 0,
    smashes: [3, 4]
  }));
});
describe('abandon rule at the quest module seam', () => {
  async function liveMatch() {
    const f = await fixture();
    await f.binding.initializeQuests();
    f.S.mode = 'bot';
    f.S.match.phase = 'play';
    f.binding.startQuestMatch(() => f.S.profile);
    vi.clearAllMocks();
    return f;
  }
  // Which phases are live is matchLiveness' table (tests/unit/game/match-liveness.test.ts); here only the wiring.
  it('keeps a live match', async () => {
    const { binding, S } = await liveMatch();
    S.match.phase = 'paused';
    binding.observeQuestMatch();
    binding.refreshQuests(true);
    expect(api.abandon).not.toHaveBeenCalled();
  });
  it('abandons over a pause on the result screen, which is not live', async () => {
    const { binding, S } = await liveMatch();
    S.match.phase = 'paused'; S.pausedFrom = 'over';
    binding.observeQuestMatch();
    expect(api.abandon).toHaveBeenCalledOnce();
  });
  it('abandons when the match is no longer live', async () => {
    const { binding, S } = await liveMatch();
    S.match.phase = 'over';
    binding.observeQuestMatch();
    expect(api.abandon).toHaveBeenCalledOnce();
  });
  it('abandons before the intentional refresh that follows a return to the menu', async () => {
    const { binding, S } = await liveMatch();
    S.match.phase = 'menu';
    binding.refreshQuests(true);
    expect(api.abandon).toHaveBeenCalledOnce();
    expect(api.abandon.mock.invocationCallOrder[0]).toBeLessThan(api.activate.mock.invocationCallOrder[0]!);
  });
  it.each(['playing', 'paused-local', 'paused-remote', 'reconnecting'] as const)('keeps an online match while the link is %s', async phase => {
    const { binding, S } = await liveMatch();
    S.mode = 'online';
    S.online.phase = phase;
    binding.observeQuestMatch();
    expect(api.abandon).not.toHaveBeenCalled();
  });
  it.each(['ended', 'idle'] as const)('abandons an online match whose link is %s (result without settlement, leave)', async phase => {
    const { binding, S } = await liveMatch();
    S.mode = 'online';
    S.online.phase = phase;
    binding.observeQuestMatch();
    expect(api.abandon).toHaveBeenCalledOnce();
  });
  it('keeps a bot match played on after an online leave and settles it at game over', async () => {
    const { binding, S } = await liveMatch();
    S.mode = 'online';
    S.online.phase = 'idle';
    S.mode = 'bot';   // leaving restores the previous mode, so the local phase decides
    S.match.phase = 'play';
    binding.observeQuestMatch();
    expect(api.abandon).not.toHaveBeenCalled();
    S.match.phase = 'over';
    binding.settleQuestMatch(0, S.match.stats);
    expect(api.settle).toHaveBeenCalledOnce();
  });
  it('does nothing before bootstrap', async () => {
    const { binding, S } = await fixture();
    S.match.phase = 'menu';
    binding.observeQuestMatch();
    expect(api.abandon).not.toHaveBeenCalled();
  });
});
// Item names come with the late texts (#2947); the boot waits for texts that were asked for, so the first screen shows no raw id.
it.each([[[{ params: { item: 'musketeerhat' } }], 1], [[{ params: { ball: 'ball:golf' } }], 0]] as const)('asks for the late texts at the start only for a quest that names an item', async (daily, calls) => {
  const { binding } = await fixture();
  api.view.mockReturnValue({ state: { daily: { quests: daily }, weekly: { quests: [] } } });
  await binding.initializeQuests();
  expect(loadLateTexts).toHaveBeenCalledTimes(calls);
});
