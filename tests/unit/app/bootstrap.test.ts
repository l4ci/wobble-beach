import { createFxState } from '../../../src/fx/state';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// bootstrap.ts sits between persistence and DOM wiring. Only the DOM-bound leaves are replaced;
// the repository is a real MemoryRepository whose load we make throw.
const calls: string[] = [];
vi.mock('../../../src/ui/device', () => ({ localInputCapabilities: () => ({ hasFine: true, hasCoarse: false, hasTilt: false, hasGamepadApi: true }) }));
vi.mock('../../../src/game/loop', () => ({ startLoop: vi.fn(() => calls.push('startLoop')) }));

import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { defaultSettings } from '../../../src/storage/settings-codec';
import type { AppCore } from '../../../src/app/core';
import { newProfileStats } from '../../../src/profile/model';
import type { Profile } from '../../../src/config/types';
import { startLoop } from '../../../src/game/loop';
import { boot } from '../../../src/app/bootstrap';
import type { Wired } from '../../../src/app/wiring';

// Seam: boot() takes core and setup as parameters. The state is real (createAppState, MemoryRepository);
// only the services whose calls the tests count are fakes. The real wiring (DOM, screens) does not run here.
let app: ReturnType<typeof createAppState>, S: ReturnType<typeof createAppState>['session'], repo: MemoryRepository;
let accountCloud: { view: { scope: string; epoch: number } };
const services = {
  onAccountCollectionChange: vi.fn<(handler: (reason: 'explicit' | 'incoming' | 'scope') => Promise<boolean> | boolean) => void>(),
  saveProfile: vi.fn(),
  initializeQuests: vi.fn(async () => {}), replaceQuestCollection: vi.fn(), activateQuestProfile: vi.fn(), observeQuestMatch: vi.fn(),
};
const { onAccountCollectionChange, saveProfile, initializeQuests, replaceQuestCollection, activateQuestProfile } = services;
const core = async (): Promise<AppCore> => ({
  host: {
    app, S, repo, canvas: () => ({ style: {} }), ctx: () => ({}), fx: S.fx, streaks: S.streaks, tour: S.tour,
    startCloud: vi.fn(async () => { calls.push('startCloud'); }),
    accountCloud, onAccountCollectionChange,
    applyColors: vi.fn(() => calls.push('applyColors')), resetPositions: vi.fn(),
  },
  persistence: { collectSettings: defaultSettings, saveProfile },
  profiles: { profileById: () => null, applyProfileToPlayer1: vi.fn(), refreshProfileButton: vi.fn() },
  quests: { initializeQuests, replaceQuestCollection, activateQuestProfile, observeQuestMatch: services.observeQuestMatch },
}) as unknown as AppCore;
const start = (w: () => Wired) => boot(w, core);
const wired = (): Wired => ({
  step: vi.fn(), draw: vi.fn(),
  tournamentSetup: { syncProfiles: vi.fn() } as unknown as Wired['tournamentSetup'],
  menu: { openMenu: vi.fn(() => calls.push('openMenu')) } as unknown as Wired['menu'],
  openRoomLink: vi.fn(), prepareCollectionReload: vi.fn(), fpsVisible: () => true, warmScreens: vi.fn(), preloadScreens: vi.fn(async () => {}),
  startAccount: vi.fn(async () => { calls.push('startAccount'); }),
  syncBoard: vi.fn(),
  sendReferral: vi.fn(() => { calls.push('sendReferral'); }),
  refreshAccountViews: vi.fn(),
});

interface FakeEl { id: string; textContent: string; role?: string; style: Record<string, string>; children: FakeEl[]; setAttribute(k: string, v: string): void; append(...c: FakeEl[]): void }
const shown: FakeEl[] = [];

beforeEach(() => {
  calls.length = 0; shown.length = 0; for (const f of Object.values(services)) f.mockClear();
  app = createAppState({ createFxState, rng: seededRng(1) }); S = app.session; repo = new MemoryRepository(() => 'id');
  accountCloud = { view: { scope: 'account:test', epoch: 1 } };
  S.match.phase = 'menu'; S.tour.stage = 'setup';
  vi.stubGlobal('location', { pathname: '/', reload: vi.fn() });
  vi.stubGlobal('innerWidth', 800); vi.stubGlobal('innerHeight', 600); vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('document', {
    addEventListener: () => {}, fonts: undefined, documentElement: {}, title: '', querySelector: () => null, getElementById: () => null,
    createElement: () => { const el: FakeEl = { id: '', textContent: '', style: {}, children: [], setAttribute(k, v) { if (k === 'role') this.role = v; }, append(...c) { this.children.push(...c); } }; return el; },
    body: { append: (el: FakeEl) => shown.push(el) },
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('boot error boundary (#13 AC-3)', () => {
  it('waits for durable quest initialization before opening the usable menu', async () => {
    let release!: () => void;
    vi.mocked(initializeQuests).mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
    const w = wired(), booted = start(() => w);
    await vi.waitFor(() => expect(initializeQuests).toHaveBeenCalledOnce());
    expect(w.menu.openMenu).not.toHaveBeenCalled();
    release(); await booted;
    expect(w.menu.openMenu).toHaveBeenCalledOnce();
  });
  it('invalidates captured quests before replacing stats and activates after the hydration callback returns', async () => {
    vi.useFakeTimers();
    try {
      await start(wired);
      const old = S.stats;
      vi.mocked(replaceQuestCollection).mockImplementationOnce(() => { expect(S.stats).toBe(old); });
      const handler = vi.mocked(onAccountCollectionChange).mock.lastCall![0];
      expect(await handler('incoming')).toBe(true);
      expect(S.stats).not.toBe(old);
      expect(replaceQuestCollection).toHaveBeenCalledOnce();
      expect(activateQuestProfile).not.toHaveBeenCalled();
      await vi.runOnlyPendingTimersAsync();
      expect(activateQuestProfile).toHaveBeenCalledOnce();
    } finally { vi.useRealTimers(); }
  });

  it('prepares the routed destination before reloading an explicit account collection choice', async () => {
    const w = wired(); await start(() => w);
    const handler = vi.mocked(onAccountCollectionChange).mock.lastCall![0];
    expect(await handler('explicit')).toBe(false);
    expect(w.prepareCollectionReload).toHaveBeenCalledOnce();
    expect(location.reload).toHaveBeenCalledOnce();
  });
  it('223 hydrates incoming account collections without saving stale session data back', async () => {
    const w = wired(); await start(() => w);
    const incoming: Profile = { id: 'remote', name: 'Other device', color: 'Orange', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE', device: 'auto', skin: { id: 'plain', parts: [] }, inventory: ['bumps', 'ball:logo', 'plain'] };
    await repo.saveProfiles([incoming], incoming.id);
    await repo.saveStats(incoming.id, { ...newProfileStats(), games: 7 });
    await repo.setInputSelection(incoming.id, ['wasd']);
    const savesBefore = vi.mocked(saveProfile).mock.calls.length;
    const handler = vi.mocked(onAccountCollectionChange).mock.lastCall![0];
    expect(await handler('incoming')).toBe(true);
    expect(S.profile?.name).toBe('Other device');
    expect(S.stats.remote.games).toBe(7);
    expect(S.inputPreferences.choices['profile:remote']).toEqual(['wasd']);
    expect(saveProfile).toHaveBeenCalledTimes(savesBefore);
    expect(w.refreshAccountViews).toHaveBeenCalledOnce();
  });
  it('223 rejects hydration when the collection epoch changes during its reads', async () => {
    await start(wired);
    const old = S.profiles;
    vi.spyOn(repo, 'loadProfiles').mockImplementationOnce(async () => {
      Object.assign(accountCloud.view, { epoch: accountCloud.view.epoch + 1 });
      return { profiles: [], activeId: null };
    });
    const handler = vi.mocked(onAccountCollectionChange).mock.lastCall![0];
    expect(await handler('incoming')).toBe(false);
    expect(S.profiles).toBe(old);
  });
  it('223 waits for account identity before allowing guest cloud uploads without delaying play', async () => {
    let release!: () => void;
    const appWiring = wired();
    appWiring.startAccount = () => new Promise<void>(resolve => { release = resolve; });
    await start(() => appWiring);
    expect(calls).toContain('startLoop');
    expect(calls).not.toContain('startCloud');
    release();
    await Promise.resolve();
    expect(calls).toContain('startCloud');
  });
  it('sends a kept invite link code only after the cloud start, when a first-visit guest has its device key', async () => {
    await start(wired);
    await new Promise(r => setTimeout(r, 0));
    expect(calls.slice(calls.indexOf('startAccount'))).toEqual(['startAccount', 'startCloud', 'sendReferral']);
  });
  it('223 refreshes account identity only after the local game is ready', async () => {
    await start(wired);
    expect(calls.indexOf('startAccount')).toBeGreaterThan(calls.indexOf('startLoop'));
  });
  it('reports a load error visibly and on the console instead of hanging silently', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(repo, 'loadSettings').mockRejectedValue(new Error('storage kaputt'));
    await expect(start(wired)).resolves.toBeUndefined();
    expect(err).toHaveBeenCalledOnce();
    expect(String(err.mock.calls[0][1] ?? err.mock.calls[0][0])).toContain('storage kaputt');
    expect(shown).toHaveLength(1);
    expect(shown[0].id).toBe('boot-error');
    expect(shown[0].role).toBe('alert');
    expect(shown[0].children.map(c => c.textContent).join(' ')).toContain('storage kaputt');
    expect(calls).not.toContain('startLoop');
  });

  it('keeps the app usable but defers cloud work when local input migration is unfinished', async () => {
    vi.spyOn(repo, 'initializeInputs').mockResolvedValue({ ok: false, reason: 'local' });
    await start(wired);
    expect(calls).toEqual(['applyColors', 'openMenu', 'startLoop', 'startAccount']);
    expect(shown).toHaveLength(0);
  });
});

it('selects the paint rate from current local, online and replay state', async () => {
  await start(wired);
  const cadence = vi.mocked(startLoop).mock.lastCall![5]!;
  expect(cadence()).toBe('menu'); // animated idle menu keeps #827
  S.match.phase = 'play'; expect(cadence()).toBe('display');
  S.match.phase = 'paused'; expect(cadence()).toBe('resting');
  S.match.phase = 'over'; expect(cadence()).toBe('resting');
  S.mode = 'online'; S.match.phase = 'play';
  for (const phase of ['paused-local', 'paused-remote', 'ended'] as const) {
    S.online.phase = phase; expect(cadence()).toBe('resting');
  }
  S.online.phase = 'playing'; expect(cadence()).toBe('display');
  S.online.phase = 'reconnecting'; expect(cadence()).toBe('display');
  // Replay keeps its existing menu cadence, even if an old online session was ended.
  S.match.phase = 'menu'; S.online.phase = 'ended';
  S.replayPlayer = { doc: {} } as NonNullable<typeof S.replayPlayer>;
  expect(cadence()).toBe('menu');
});
