import { createFxState } from '../../../src/fx/state';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { assignMenuSkins } from '../../../src/game/skins';
import { seededRng } from '../../../src/sim/rng';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { defaultSettings } from '../../../src/storage/settings-codec';
import type { AppCore } from '../../../src/app/core';
import type { Profile } from '../../../src/config/types';
import type { Wired } from '../../../src/app/wiring';

// #2091: skin parts load on demand. A fresh boot with an equipped skin must have its parts before the first menu frame.
// Same seam as bootstrap.test.ts (injected core, real state and MemoryRepository), but on a fresh module graph: the unit
// setup preloads every part into the shared registry, the app starts with none.
vi.mock('../../../src/ui/device', () => ({ localInputCapabilities: () => ({ hasFine: true, hasCoarse: false, hasTilt: false, hasGamepadApi: true }) }));
vi.mock('../../../src/game/loop', () => ({ startLoop: vi.fn() }));

const equipped: Profile = { id: 'p1', name: 'Hatty', color: 'Orange', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE', device: 'auto',
  skin: { id: 'bumps', parts: ['tophat:braun'] }, inventory: ['bumps', 'ball:logo', 'tophat:braun'] };

beforeEach(() => {
  vi.stubGlobal('location', { pathname: '/', search: '', reload: vi.fn() });
  vi.stubGlobal('innerWidth', 800); vi.stubGlobal('innerHeight', 600); vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('document', { addEventListener: () => {}, fonts: undefined, documentElement: {}, title: '', querySelector: () => null, getElementById: () => null,
    createElement: () => ({ setAttribute: () => {}, style: {} }), body: { append: () => {} } });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.doUnmock('../../../src/render/skins/parts/tophat.ts');
  vi.doUnmock('../../../src/render/skins/parts/apron.ts'); vi.doUnmock('../../../src/render/arenas'); vi.doUnmock('../../../src/audio/recordings'); });

async function bootWith(drawnBy: 'registry' | 'frame', firstTick: () => Promise<void> = async () => {}) {
  vi.resetModules();
  const registry = await import('../../../src/render/skins/registry');
  const { boot } = await import('../../../src/app/bootstrap');
  const { startLoop } = await import('../../../src/game/loop');
  const app = createAppState({ createFxState, rng: seededRng(1) }), S = app.session;
  S.match.phase = 'menu'; S.tour.stage = 'setup';
  const repo = new MemoryRepository(() => 'id');
  await repo.saveProfiles([equipped], equipped.id);
  expect(registry.skinPartsLoaded([equipped.skin])).toBe(false);

  // What each frame-facing step would draw for the menu figure: its part ids, or the error resolveSkin throws.
  const { drawableSkin } = await import('../../../src/app/skin-parts');
  const resolve = drawnBy === 'frame' ? drawableSkin : registry.resolveSkin;
  const drawn = (): string[] | string => { try { return resolve(S.skins[0]).parts.map(p => p.id); } catch (e) { return String(e); } };
  const seen: Record<string, string[] | string> = {};
  vi.mocked(startLoop).mockImplementation(() => { seen.firstFrame = drawn(); void firstTick(); });
  const core = async (): Promise<AppCore> => ({
    host: {
      app, S, repo, canvas: () => ({ style: {} }), ctx: () => ({}), fx: S.fx, streaks: S.streaks, tour: S.tour,
      startCloud: vi.fn(async () => {}), accountCloud: null, onAccountCollectionChange: vi.fn(), followGuestSave: vi.fn(),
      applyColors: vi.fn(), resetPositions: vi.fn(),
    },
    persistence: { collectSettings: defaultSettings, saveProfile: vi.fn() },
    profiles: { profileById: (id: string | null) => S.profiles.find(p => p.id === id) ?? null, applyProfileToPlayer1: () => assignMenuSkins(app, S.profile), refreshProfileButton: vi.fn() },
    quests: { initializeQuests: vi.fn(async () => {}), replaceQuestCollection: vi.fn(), activateQuestProfile: vi.fn(), observeQuestMatch: vi.fn() },
  }) as unknown as AppCore;
  const wired = (): Wired => ({
    step: vi.fn(), draw: vi.fn(),
    tournamentSetup: { syncProfiles: vi.fn() } as unknown as Wired['tournamentSetup'],
    menu: { openMenu: vi.fn(() => { seen.openMenu = drawn(); }) } as unknown as Wired['menu'],
    openRoomLink: vi.fn(), sweepOpenMatches: () => ({ damaged: 0, unusable: 0 }), prepareCollectionReload: vi.fn(), perfFrame: () => true, addressScreen: async () => {}, warmScreens: vi.fn(), preloadScreens: vi.fn(async () => {}),
    startAccount: vi.fn(async () => {}), syncBoard: vi.fn(), sendReferral: vi.fn(), refreshAccountViews: vi.fn(),
  });

  const failure = vi.spyOn(console, 'error').mockImplementation(() => {});
  await boot(wired, core);
  return { seen, drawn, failure, registry };
}

it('awaits the equipped skin parts before the first menu frame (#2091)', async () => {
  const { seen } = await bootWith('registry');
  expect(seen).toEqual({ openMenu: ['tophat'], firstFrame: ['tophat'] });
});

it('a part chunk that fails at boot still opens the menu: the figure wears the default look until a retry brings the parts', async () => {
  let gone = true;   // the chunk fails until the "network" is back
  vi.doMock('../../../src/render/skins/parts/tophat.ts', async (orig) => { if (gone) throw new Error('chunk gone'); return orig(); });
  const { seen, drawn, failure, registry } = await bootWith('frame');
  expect(failure).not.toHaveBeenCalled();   // no start-failure notice
  expect(seen).toEqual({ openMenu: [], firstFrame: [] });
  gone = false;
  await registry.loadSkinParts([equipped.skin]);
  expect(drawn()).toEqual(['tophat']);
});

// #2868: about 180 small files on the same slow line would hold the beach art, and with it the boot screen, back.
it('fetches no part that nobody wears until the boot screen has its beach art', async () => {
  const order: string[] = [];
  vi.doMock('../../../src/render/skins/parts/apron.ts', async (orig) => { order.push('unworn part'); return orig(); });
  vi.doMock('../../../src/render/arenas', async (orig) => {
    await new Promise(resolve => setTimeout(resolve, 100));   // the art is slow; idle time and ticks pass meanwhile
    order.push('beach art');
    return orig();
  });
  // The demo match behind the onboarding card asks for every part on each tick.
  await bootWith('registry', async () => { (await import('../../../src/app/skin-parts')).skinPartsReady(); });
  await vi.waitFor(() => expect(order).toContain('unworn part'));
  expect(order).toEqual(['beach art', 'unworn part']);
});

it('fetches the sound recordings last: after the beach art and every skin part (#2877)', async () => {
  const order: string[] = [];
  vi.doMock('../../../src/audio/recordings', async (orig) => ({ ...await orig<object>(), loadRecordings: async () => { order.push('recordings'); } }));
  vi.doMock('../../../src/render/arenas', async (orig) => { order.push('beach art'); return orig(); });
  vi.doMock('../../../src/render/skins/parts/apron.ts', async (orig) => { await new Promise(resolve => setTimeout(resolve, 100)); order.push('slow part'); return orig(); });
  await bootWith('registry');
  await vi.waitFor(() => expect(order).toContain('recordings'));
  expect(order).toEqual(['beach art', 'slow part', 'recordings']);
});
