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
import { createSaveReporter } from '../../../src/app/persistence';
import { labelMark } from '../../../src/render/participant-marks';
import type { Wired } from '../../../src/app/wiring';

// Seam: boot() takes core and setup as parameters. The state is real (createAppState, MemoryRepository);
// only the services whose calls the tests count are fakes. The real wiring (DOM, screens) does not run here.
let app: ReturnType<typeof createAppState>, S: ReturnType<typeof createAppState>['session'], repo: MemoryRepository;
let accountCloud: { view: { scope: string; epoch: number } };
const services = {
  onAccountCollectionChange: vi.fn<(handler: (reason: 'explicit' | 'incoming' | 'scope') => Promise<boolean> | boolean) => void>(),
  saveProfile: vi.fn(), saveStatsOf: vi.fn<(id: string) => void>(), saveSettings: vi.fn(async () => ({ ok: true as const })), reportSave: vi.fn<(saved: Promise<unknown>) => void>(),
  initializeQuests: vi.fn(async () => {}), replaceQuestCollection: vi.fn(), activateQuestProfile: vi.fn(), observeQuestMatch: vi.fn(),
};
const { onAccountCollectionChange, saveProfile, saveStatsOf, saveSettings, reportSave, initializeQuests, replaceQuestCollection, activateQuestProfile } = services;
/** Device settings as the persistence layer collects them; a case swaps it to act as a settings change. */
let collect = defaultSettings;
const core = async (): Promise<AppCore> => ({
  host: {
    app, S, repo, canvas: () => ({ style: {} }), ctx: () => ({}), fx: S.fx, streaks: S.streaks, tour: S.tour,
    startCloud: vi.fn(async () => { calls.push('startCloud'); }),
    accountCloud, onAccountCollectionChange, followGuestSave: vi.fn(),
    applyColors: vi.fn(() => calls.push('applyColors')), resetPositions: vi.fn(),
    menuReady: () => S.match.phase === 'menu' && S.tour.stage !== 'running',
  },
  persistence: { collectSettings: () => collect(), saveProfile, saveStatsOf, saveSettings, reportSave },
  profiles: { profileById: (id: string | null) => S.profiles.find(p => p.id === id) ?? null, applyProfileToPlayer1: vi.fn(), refreshProfileButton: vi.fn() },
  quests: { initializeQuests, replaceQuestCollection, activateQuestProfile, observeQuestMatch: services.observeQuestMatch },
}) as unknown as AppCore;
const start = (w: () => Wired) => boot(w, core);
/** After boot: the registered hydration handler and a flag image whose decode holds the load open until `release()`. */
function loadWindow() {
  let release!: () => void;
  const decoded = new Promise<void>(resolve => { release = resolve; });
  const image = { src: '', decode: () => decoded };
  vi.stubGlobal('Image', class { constructor() { return image; } });
  return { handler: vi.mocked(onAccountCollectionChange).mock.lastCall![0], image, release: () => release() };
}
const wired = (): Wired => ({
  step: vi.fn(), draw: vi.fn(),
  tournamentSetup: { syncProfiles: vi.fn() } as unknown as Wired['tournamentSetup'],
  menu: { openMenu: vi.fn(() => calls.push('openMenu')) } as unknown as Wired['menu'],
  openRoomLink: vi.fn(), sweepOpenMatches: () => ({ damaged: 0, unusable: 0 }), prepareCollectionReload: vi.fn(), perfFrame: () => true, addressScreen: async () => {}, warmScreens: vi.fn(), preloadScreens: vi.fn(async () => {}),
  startAccount: vi.fn(async () => { calls.push('startAccount'); }),
  syncBoard: vi.fn(),
  sendReferral: vi.fn(() => { calls.push('sendReferral'); }),
  refreshAccountViews: vi.fn(),
});

interface FakeEl { id: string; textContent: string; role?: string; style: Record<string, string>; children: FakeEl[]; setAttribute(k: string, v: string): void; append(...c: FakeEl[]): void }
const shown: FakeEl[] = [];

beforeEach(() => {
  calls.length = 0; shown.length = 0; collect = defaultSettings; for (const f of Object.values(services)) f.mockClear();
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
  it('prepares an incoming profile country flag before publishing the collection (#2229)', async () => {
    const w = wired(); await start(() => w);
    let release!: () => void;
    const decoded = new Promise<void>(resolve => { release = resolve; });
    const image = { src: '', decode: () => decoded };
    vi.stubGlobal('Image', class { constructor() { return image; } });
    const incoming: Profile = { id: 'flagged', name: 'Flagged', color: 'Orange', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'FR', device: 'auto', skin: { id: 'plain', parts: [] }, inventory: ['plain'] };
    await repo.saveProfiles([incoming], incoming.id);
    const old = S.profiles;
    const handler = vi.mocked(onAccountCollectionChange).mock.lastCall![0];
    const hydrating = handler('incoming');
    await vi.waitFor(() => expect(image.src).not.toBe(''));
    expect(S.profiles).toBe(old);
    expect(w.refreshAccountViews).not.toHaveBeenCalled();
    release();
    expect(await hydrating).toBe(true);
    expect(S.profile?.country).toBe('FR');
    expect(labelMark({ kind: 'flag', code: 'FR' })?.image).toBe(image);
  });
  it('keeps a colour equipped while an incoming collection loads', async () => {
    // A decoded flag stays cached for the module's lifetime: each case that waits on the decode uses a country of its own.
    const w = wired(); await start(() => w);
    let release!: () => void;
    const decoded = new Promise<void>(resolve => { release = resolve; });
    const image = { src: '', decode: () => decoded };
    vi.stubGlobal('Image', class { constructor() { return image; } });
    const mine: Profile = { id: 'me', name: 'Me', color: 'Blau', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'AT', device: 'auto', skin: { id: 'plain', parts: [] }, inventory: ['plain', 'color:Raureif'] };
    await repo.saveProfiles([mine], 'me');
    S.profiles = [{ ...mine }]; S.profile = S.profiles[0]!;
    const handler = vi.mocked(onAccountCollectionChange).mock.lastCall![0];
    const hydrating = handler('incoming');
    await vi.waitFor(() => expect(image.src).not.toBe(''));
    S.profile.color = 'Raureif';   // what Equip writes while the fenced repository refuses the save
    release();
    const applied = await hydrating;
    expect(applied ? S.profile?.color : 'Raureif').toBe('Raureif');
    // The fenced save was refused; the edit is saved again behind the hydration callback.
    expect(saveProfile).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(saveProfile).toHaveBeenCalledOnce());
    expect(saveStatsOf).not.toHaveBeenCalled();
    expect(saveSettings).not.toHaveBeenCalled();
  });
  it('keeps an item the server booked while an incoming collection loads; gold stays the incoming amount (#2660)', async () => {
    const w = wired(); await start(() => w);
    const { handler, image, release } = loadWindow();
    const mine: Profile = { id: 'me', name: 'Me', color: 'Blau', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'ES', device: 'auto', skin: { id: 'plain', parts: [] }, inventory: ['plain'] };
    S.profiles = [{ ...mine, inventory: [...mine.inventory] }]; S.profile = S.profiles[0]!;
    S.stats = { me: { ...newProfileStats(), gold: 500, goldEarned: 1000 } };
    // The incoming save: another device spent 100 gold, played 3 games and renamed the profile.
    await repo.saveProfiles([{ ...mine, name: 'Renamed' }], 'me');
    await repo.saveStats('me', { ...newProfileStats(), gold: 400, goldEarned: 1000, games: 3 });
    const hydrating = handler('incoming');
    await vi.waitFor(() => expect(image.src).not.toBe(''));
    S.profile.inventory.push('color:Raureif');   // what the mirror of a server booking writes: no local gold moves
    release();
    expect(await hydrating).toBe(true);
    expect(S.profile?.inventory).toContain('color:Raureif');
    expect(S.profile?.name).toBe('Renamed');
    expect(S.stats.me).toMatchObject({ gold: 400, games: 3 });
    await vi.waitFor(() => expect(saveProfile).toHaveBeenCalledOnce());
    expect(saveStatsOf).not.toHaveBeenCalled();
  });
  it('loses the carried edit at the next load when its save is still refused, after the save notice (#2660)', async () => {
    // The acknowledgement was refused, so the fence stays closed: the save behind the load fails like any fenced save.
    const w = wired(); await start(() => w);
    const { handler, image, release } = loadWindow();
    const mine: Profile = { id: 'me', name: 'Me', color: 'Blau', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'BE', device: 'auto', skin: { id: 'plain', parts: [] }, inventory: ['plain', 'color:Raureif'] };
    await repo.saveProfiles([mine], 'me');
    S.profiles = [{ ...mine }]; S.profile = S.profiles[0]!;
    const notify = vi.fn(), report = createSaveReporter(() => 0, notify);
    vi.mocked(saveProfile).mockImplementationOnce(() => report(Promise.resolve({ ok: false, reason: 'local' })));
    const hydrating = handler('incoming');
    await vi.waitFor(() => expect(image.src).not.toBe(''));
    S.profile.color = 'Raureif';
    release();
    expect(await hydrating).toBe(true);
    expect(S.profile?.color).toBe('Raureif');
    await vi.waitFor(() => expect(notify).toHaveBeenCalledOnce());
    // The unsaved edit is part of the next window's start state, so it is no edit of that window: the stored save wins.
    expect(await handler('incoming')).toBe(true);
    expect(S.profile?.color).toBe('Blau');
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(saveProfile).toHaveBeenCalledOnce();
  });
  it('carries and saves nothing when the load is given up (#2660)', async () => {
    const w = wired(); await start(() => w);
    const { handler, image, release } = loadWindow();
    const mine: Profile = { id: 'me', name: 'Me', color: 'Blau', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'PL', device: 'auto', skin: { id: 'plain', parts: [] }, inventory: ['plain', 'color:Raureif'] };
    await repo.saveProfiles([mine], 'me');
    S.profiles = [{ ...mine }]; S.profile = S.profiles[0]!;
    const held = S.profiles, heldStats = S.stats;
    const hydrating = handler('incoming');
    await vi.waitFor(() => expect(image.src).not.toBe(''));
    S.profile.color = 'Raureif';
    accountCloud.view.epoch++;
    release();
    expect(await hydrating).toBe(false);
    expect(S.profiles).toBe(held);
    expect(S.stats).toBe(heldStats);
    expect(S.profile?.color).toBe('Raureif');
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(saveProfile).not.toHaveBeenCalled();
    expect(saveStatsOf).not.toHaveBeenCalled();
    expect(saveSettings).not.toHaveBeenCalled();
    expect(replaceQuestCollection).not.toHaveBeenCalled();
  });
  it('leaves out a purchase paid from local gold, as before (#2660)', async () => {
    const w = wired(); await start(() => w);
    const { handler, image, release } = loadWindow();
    const mine: Profile = { id: 'me', name: 'Me', color: 'Blau', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'PT', device: 'auto', skin: { id: 'plain', parts: [] }, inventory: ['plain'] };
    S.profiles = [{ ...mine, inventory: [...mine.inventory] }]; S.profile = S.profiles[0]!;
    S.stats = { me: { ...newProfileStats(), gold: 500, goldEarned: 1000 } };
    await repo.saveProfiles([mine], 'me');
    await repo.saveStats('me', { ...newProfileStats(), gold: 100, goldEarned: 1000 });
    const hydrating = handler('incoming');
    await vi.waitFor(() => expect(image.src).not.toBe(''));
    S.profile.inventory.push('color:Raureif'); S.stats.me.gold -= 150; S.profile.color = 'Raureif';
    release();
    expect(await hydrating).toBe(true);
    expect(S.profile?.inventory).not.toContain('color:Raureif');
    expect(S.profile?.color).toBe('Blau');
    expect(S.stats.me.gold).toBe(100);
    await vi.waitFor(() => expect(activateQuestProfile).toHaveBeenCalled());
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(saveProfile).not.toHaveBeenCalled();
    expect(saveStatsOf).not.toHaveBeenCalled();
  });
  it('saves a settings change made while an incoming collection loads (#2660)', async () => {
    const w = wired(); await start(() => w);
    const { handler, image, release } = loadWindow();
    await repo.saveProfiles([{ id: 'me', name: 'Me', color: 'Blau', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'SE', device: 'auto', skin: { id: 'plain', parts: [] }, inventory: ['plain'] }], 'me');
    const hydrating = handler('incoming');
    await vi.waitFor(() => expect(image.src).not.toBe(''));
    const changed = { ...defaultSettings(), muted: true };
    collect = () => changed;   // what the settings screen leaves in the session while the fenced save is refused
    release();
    expect(await hydrating).toBe(true);
    expect(saveSettings).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(saveSettings).toHaveBeenCalledOnce());
    expect(saveProfile).not.toHaveBeenCalled();
  });
  it('keeps a device choice made while an incoming collection loads (#2660)', async () => {
    const w = wired(); await start(() => w);
    const { handler, image, release } = loadWindow();
    const mine: Profile = { id: 'me', name: 'Me', color: 'Blau', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DK', device: 'auto', skin: { id: 'plain', parts: [] }, inventory: ['plain'] };
    await repo.saveProfiles([mine], 'me');
    await repo.setInputSelection('me', ['wasd']);
    S.profiles = [{ ...mine }]; S.profile = S.profiles[0]!;
    S.inputPreferences.choices['profile:me'] = ['wasd'];
    const hydrating = handler('incoming');
    await vi.waitFor(() => expect(image.src).not.toBe(''));
    S.inputPreferences.choices['profile:me'] = ['arrows'];
    release();
    expect(await hydrating).toBe(true);
    expect(S.inputPreferences.choices['profile:me']).toEqual(['arrows']);
    await vi.waitFor(() => expect(reportSave).toHaveBeenCalledOnce());
    await vi.mocked(reportSave).mock.lastCall![0];
    expect((await repo.loadSettings(defaultSettings()))?.inputPreferences.choices['profile:me']).toEqual(['arrows']);
  });
  it('rejects an incoming collection whose epoch changes while its flag decodes (#2229)', async () => {
    const w = wired(); await start(() => w);
    let release!: () => void;
    const decoded = new Promise<void>(resolve => { release = resolve; });
    const image = { src: '', decode: () => decoded };
    vi.stubGlobal('Image', class { constructor() { return image; } });
    await repo.saveProfiles([{ id: 'moved', name: 'Moved', color: 'Orange', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'GB', device: 'auto', skin: { id: 'plain', parts: [] }, inventory: ['plain'] }], 'moved');
    const old = S.profiles;
    const handler = vi.mocked(onAccountCollectionChange).mock.lastCall![0];
    const hydrating = handler('incoming');
    await vi.waitFor(() => expect(image.src).not.toBe(''));
    accountCloud.view.epoch++;
    release();
    expect(await hydrating).toBe(false);
    expect(S.profiles).toBe(old);
    expect(replaceQuestCollection).not.toHaveBeenCalled();
    expect(w.refreshAccountViews).not.toHaveBeenCalled();
  });
  it.each(['stored', 'missing'])('keeps boot selection, stats, saves and flag readiness with active id %s (#2229)', async activeId => {
    let release!: () => void;
    const decoded = new Promise<void>(resolve => { release = resolve; });
    const image = { src: '', decode: () => decoded };
    vi.stubGlobal('Image', class { constructor() { return image; } });
    const profile: Profile = { id: 'stored', name: 'Stored', color: 'Orange', ball: 'ball:logo', ballEquipmentVersion: 2, country: activeId === 'stored' ? 'IT' : 'NL', device: 'auto', skin: { id: 'plain', parts: [] }, inventory: ['plain'] };
    await repo.saveProfiles([profile], activeId);
    // The repository normalizes a missing stored active id; exercise bootstrap's own policy explicitly.
    vi.spyOn(repo, 'loadProfiles').mockResolvedValue({ profiles: [profile], activeId });
    await repo.saveStats(profile.id, { ...newProfileStats(), games: 9 });
    const w = wired(), booted = start(() => w);
    await vi.waitFor(() => expect(initializeQuests).toHaveBeenCalledOnce());
    expect(w.menu.openMenu).not.toHaveBeenCalled();
    expect(S.profile?.id ?? null).toBe(activeId === 'stored' ? 'stored' : null);
    expect(S.stats.stored.games).toBe(9);
    expect(saveProfile).toHaveBeenCalledTimes(activeId === 'stored' ? 1 : 0);
    release(); await booted;
    expect(labelMark({ kind: 'flag', code: activeId === 'stored' ? 'IT' : 'NL' })?.image).toBe(image);
    expect(w.menu.openMenu).toHaveBeenCalledOnce();
  });
  it('keeps the boot fallback for unreadable profile stats and rejects unreadable hydration (#2229)', async () => {
    const profile: Profile = { id: 'broken', name: 'Broken', color: 'Orange', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE', device: 'auto', skin: { id: 'plain', parts: [] }, inventory: ['plain'] };
    await repo.saveProfiles([profile], profile.id);
    vi.spyOn(repo, 'loadStats').mockRejectedValue(new Error('unreadable stats'));
    const oldStats = S.stats, w = wired();
    await start(() => w);
    expect(S.profiles).toEqual([]);
    expect(S.profile).toBeNull();
    expect(S.stats).toBe(oldStats);
    expect(saveProfile).not.toHaveBeenCalled();
    expect(w.menu.openMenu).toHaveBeenCalledOnce();
    const handler = vi.mocked(onAccountCollectionChange).mock.lastCall![0];
    await expect(handler('incoming')).rejects.toThrow('unreadable stats');
    expect(S.profiles).toEqual([]);
    expect(replaceQuestCollection).not.toHaveBeenCalled();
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
