import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import * as G from '../../../src/game/session';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { createPersistence } from '../../../src/app/persistence';
import { createProfileService } from '../../../src/app/profile-service';
import { usesSource, type DeviceEnv } from '../../../src/input/devices';
import { seededRng } from '../../../src/sim/rng';
import { economyPortOf } from './support/economy-port';
import { fakeProfileUi } from './support/profile-ui';

/** The hardware the fake browser reports; `matches` reads it live, as a MediaQueryList does. */
const present = new Set<string>();
const matchMedia = vi.fn((query: string) => ({ get matches() { return present.has(query); } }));
const FINE = '(any-pointer:fine)', COARSE = '(any-pointer:coarse)';

beforeEach(() => {
  present.clear(); matchMedia.mockClear(); vi.resetModules();
  vi.stubGlobal('matchMedia', matchMedia);
  vi.stubGlobal('document', { getElementById: () => ({}) });
  vi.stubGlobal('navigator', { getGamepads: () => [] });
  vi.stubGlobal('innerWidth', 800); vi.stubGlobal('innerHeight', 400);
});
afterEach(() => { vi.unstubAllGlobals(); });

/** The real device probes behind the real profile service, as the input code asks them on every tick. */
async function input() {
  const device = await import('../../../src/ui/device');
  const rng = seededRng(1), app = createAppState({ createFxState, rng }), S = app.session;
  const repo = new MemoryRepository(() => 'p1'), persistence = createPersistence({ app, repo, deviceRepo: repo });
  const service = createProfileService({
    host: { app, repo, applyColors: (reroll: boolean) => G.applyColors(app, reroll, rng), twoHumans: () => false },
    persistence,
    quests: { activateQuestProfile() {}, settleQuestMatch() {}, settleQuestGiveUp() {}, settleQuestDeparture() {}, quests: { claim: async () => 0 } },
    ui: { ...fakeProfileUi(), inputCapabilities: device.localInputCapabilities },
    economy: { ...economyPortOf({ S, persistence, claimQuest: async () => 0 }), careerGoldOnServer: () => false },
  });
  const env: DeviceEnv = { devs: ['wasd', 'arrows'], isBot: i => i === 1, twoHumans: () => false, selection: service.effectiveSelection };
  return { device, uses: (source: 'touch' | 'wasd') => usesSource(env, 0, source) };
}

describe('device probes during a match (#2896)', () => {
  it('creates no new media query over many ticks', async () => {
    present.add(COARSE);
    const { uses, device } = await input();
    uses('touch'); device.deviceEnv();
    const before = matchMedia.mock.calls.length;
    for (let tick = 0; tick < 1000; tick++) { expect(uses('touch')).toBe(true); device.deviceEnv(); }
    expect(matchMedia.mock.calls.length - before).toBe(0);
  });

  it('follows a pointer that is connected and removed while the page is open', async () => {
    present.add(COARSE);
    const { device, uses } = await input();
    expect([device.hasFine(), device.hasCoarse(), uses('touch'), uses('wasd')]).toEqual([false, true, true, false]);
    expect(device.deviceEnv().coarseOnly).toBe(true);
    present.add(FINE); present.delete(COARSE);
    expect([device.hasFine(), device.hasCoarse(), uses('touch'), uses('wasd')]).toEqual([true, false, false, true]);
    expect(device.deviceEnv().coarseOnly).toBe(false);
    present.delete(FINE); present.add(COARSE);
    expect([device.hasFine(), device.hasCoarse(), uses('touch'), uses('wasd')]).toEqual([false, true, true, false]);
  });
});
