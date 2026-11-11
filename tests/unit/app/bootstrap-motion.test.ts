import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The reduced-motion preference is only a default for the ambient effects (#842). Same seams as bootstrap.test.ts,
// in its own file so the repository starts without saved settings.
vi.mock('../../../src/ui/device', () => ({ localInputCapabilities: () => ({ hasFine: true, hasCoarse: false, hasTilt: false, hasGamepadApi: true }) }));
vi.mock('../../../src/app/host', async () => {
  const { createAppState } = await import('../../../src/game/state');
  const { seededRng } = await import('../../../src/sim/rng');
  const { MemoryRepository } = await import('../../../src/storage/memory-repository');
  const app = createAppState({ rng: seededRng(1), ballStyleCount: 4 });
  const map = new Map<string, string>();
  const repo = new MemoryRepository(() => 'id', { get: k => map.get(k) ?? null, set: (k, v) => { map.set(k, v); }, remove: k => { map.delete(k); } });
  return {
    app, S: app.session, repo, map, canvas: () => ({ style: {} }), ctx: () => ({}), fx: app.session.fx, streaks: app.session.streaks, tour: app.session.tour,
    startCloud: vi.fn(async () => {}), accountCloud: { view: { scope: 'account:test', epoch: 1 } }, onAccountCollectionChange: vi.fn(),
    applyColors: vi.fn(), resetPositions: vi.fn(),
  };
});
vi.mock('../../../src/app/persistence', async () => {
  const { defaultSettings } = await import('../../../src/storage/settings-codec');
  return { collectSettings: defaultSettings, saveProfile: vi.fn() };
});
vi.mock('../../../src/app/profile-service', () => ({ profileById: () => null, applyProfileToPlayer1: vi.fn(), refreshProfileButton: vi.fn() }));
vi.mock('../../../src/game/loop', () => ({ startLoop: vi.fn() }));

import * as host from '../../../src/app/host';
import { boot } from '../../../src/app/bootstrap';
import { defaultSettings } from '../../../src/storage/settings-codec';
import type { Wired } from '../../../src/app/wiring';

const { repo, S } = host;
/** The mocked host adds the raw key-value map so each test starts without saved settings. */
const map = (host as unknown as { map: Map<string, string> }).map;

const wired = (): Wired => ({
  step: vi.fn(), draw: vi.fn(),
  tournamentSetup: { syncProfiles: vi.fn() } as unknown as Wired['tournamentSetup'],
  menu: { openMenu: vi.fn() } as unknown as Wired['menu'],
  openRoomLink: vi.fn(), prepareCollectionReload: vi.fn(), fpsVisible: () => true,
  startAccount: vi.fn(async () => {}), refreshAccountViews: vi.fn(),
});
const prefer = (reduce: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduce && q === '(prefers-reduced-motion: reduce)' }));

beforeEach(() => {
  map.clear();
  Object.assign(S.fx, { clouds: true, particles: true, sun: true, sea: true });
  S.match.phase = 'menu'; S.tour.stage = 'setup';
  vi.stubGlobal('location', { pathname: '/', reload: vi.fn() });
  vi.stubGlobal('innerWidth', 800); vi.stubGlobal('innerHeight', 600); vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('document', { fonts: undefined, documentElement: {}, title: '', querySelector: () => null, getElementById: () => null });
});
afterEach(() => vi.unstubAllGlobals());

describe('reduced motion and the ambient effects (#842)', () => {
  it('changes nothing without the preference', async () => {
    prefer(false);
    await boot(wired);
    expect(S.fx).toMatchObject({ clouds: true, particles: true });
  });
  it('starts clouds and particles off with the preference and no saved choice', async () => {
    prefer(true);
    await boot(wired);
    expect(S.fx).toMatchObject({ clouds: false, particles: false, sun: true, sea: true });
  });
  it('lets a saved choice win over the preference', async () => {
    prefer(true);
    await repo.saveSettings({ ...defaultSettings(), fx: { ...defaultSettings().fx, clouds: true, particles: false } }, []);
    await boot(wired);
    expect(S.fx).toMatchObject({ clouds: true, particles: false });
  });
});
