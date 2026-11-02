import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// bootstrap.ts steht zwischen Persistenz und DOM-Verdrahtung. Nur die DOM-gebundenen Blätter sind ersetzt;
// das Repository ist ein echtes MemoryRepository, dessen Laden wir werfen lassen.
const calls: string[] = [];
vi.mock('../../../src/app/host', async () => {
  const { createAppState } = await import('../../../src/game/state');
  const { seededRng } = await import('../../../src/sim/rng');
  const { MemoryRepository } = await import('../../../src/storage/memory-repository');
  const app = createAppState({ rng: seededRng(1), ballStyleCount: 4 });
  const repo = new MemoryRepository(() => 'id');
  return {
    app, S: app.session, repo, canvas: {}, ctx: {}, fx: app.session.fx, streaks: app.session.streaks, tour: app.session.tour,
    startCloud: vi.fn(async () => { calls.push('startCloud'); }),
    applyColors: vi.fn(() => calls.push('applyColors')), resetPositions: vi.fn(),
  };
});
vi.mock('../../../src/app/wiring', () => ({
  step: vi.fn(), draw: vi.fn(), tournamentSetup: { syncProfiles: vi.fn() },
  menu: { openMenu: vi.fn(() => calls.push('openMenu')) },
}));
vi.mock('../../../src/app/persistence', () => ({ collectSettings: () => ({}), saveProfile: vi.fn() }));
vi.mock('../../../src/app/profile-service', () => ({ profileById: () => null, applyProfileToPlayer1: vi.fn(), refreshProfileButton: vi.fn() }));
vi.mock('../../../src/render/view', () => ({ view: {}, resize: vi.fn() }));
vi.mock('../../../src/render/hud', () => ({ drawFpsOverlay: vi.fn() }));
vi.mock('../../../src/audio/context', () => ({ audio: {} }));
vi.mock('../../../src/ui/screens/profile', () => ({ updateProfileButton: vi.fn() }));
vi.mock('../../../src/game/loop', () => ({ startLoop: vi.fn(() => calls.push('startLoop')) }));
vi.mock('../../../src/game/session', () => ({ speedFactor: () => 1 }));

import { repo } from '../../../src/app/host';
import { boot } from '../../../src/app/bootstrap';

interface FakeEl { id: string; textContent: string; role?: string; style: Record<string, string>; setAttribute(k: string, v: string): void }
const shown: FakeEl[] = [];

beforeEach(() => {
  calls.length = 0; shown.length = 0;
  vi.stubGlobal('document', {
    fonts: undefined,
    createElement: () => { const el: FakeEl = { id: '', textContent: '', style: {}, setAttribute(k, v) { if (k === 'role') this.role = v; } }; return el; },
    body: { append: (el: FakeEl) => shown.push(el) },
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('boot error boundary (#13 AC-3)', () => {
  it('meldet einen Fehler beim Laden sichtbar und auf der Konsole, statt still zu hängen', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(repo, 'loadSettings').mockRejectedValue(new Error('storage kaputt'));
    await expect(boot()).resolves.toBeUndefined();
    expect(err).toHaveBeenCalledOnce();
    expect(String(err.mock.calls[0][1] ?? err.mock.calls[0][0])).toContain('storage kaputt');
    expect(shown).toHaveLength(1);
    expect(shown[0].id).toBe('boot-error');
    expect(shown[0].role).toBe('alert');
    expect(shown[0].textContent).toContain('storage kaputt');
    expect(calls).not.toContain('startLoop');
  });

  it('läuft ohne Fehler bis zur Spielschleife und zeigt nichts an', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    await boot();
    expect(calls).toEqual(['applyColors', 'openMenu', 'startLoop', 'startCloud']);
    expect(err).not.toHaveBeenCalled();
    expect(shown).toHaveLength(0);
  });
});
