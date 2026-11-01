import { describe, expect, it } from 'vitest';
import type { SaveRepository } from '../../../src/storage/repository';
import { defaultSettings } from '../../../src/storage/settings-codec';
import { newProfileStats } from '../../../src/profile/model';
import { FakeStorage } from './fixtures';

const OK = { ok: true };
const LOCAL = { ok: false, reason: 'local' };

/** FakeStorage whose writes throw once `breakWrites()` is called (quota, privacy mode). */
export class BreakableStorage extends FakeStorage {
  private broken = false;
  breakWrites(): void { this.broken = true; }
  override setItem(k: string, v: string): void { if (this.broken) throw new Error('QuotaExceededError'); super.setItem(k, v); }
  override removeItem(k: string): void { if (this.broken) throw new Error('SecurityError'); super.removeItem(k); }
}

/** Behaviour every SaveRepository must share. `make` builds a repository over the given store. */
export function repositoryContract(name: string, make: (s: BreakableStorage) => SaveRepository): void {
  describe(`${name} save results`, () => {
    it('every save reports ok on success', async () => {
      const repo = make(new BreakableStorage());
      expect(await repo.saveSettings(defaultSettings(), [])).toEqual(OK);
      expect(await repo.saveProfiles([], null)).toEqual(OK);
      expect(await repo.saveStats('p1', newProfileStats())).toEqual(OK);
      expect(await repo.saveStreak(2, { cur: 1, best: 1 })).toEqual(OK);
      expect(await repo.deleteStats('p1')).toEqual(OK);
    });
    it('saveProfiles meldet Quota-Fehler', async () => {
      const s = new BreakableStorage();
      const repo = make(s);
      s.breakWrites();
      expect(await repo.saveProfiles([], null)).toEqual(LOCAL);
    });
    it('saveSettings, saveStats, saveStreak and deleteStats report write failures', async () => {
      const s = new BreakableStorage();
      const repo = make(s);
      await repo.saveStats('p1', newProfileStats());
      s.breakWrites();
      expect(await repo.saveSettings(defaultSettings(), [])).toEqual(LOCAL);
      expect(await repo.saveStats('p1', newProfileStats())).toEqual(LOCAL);
      expect(await repo.saveStreak(2, { cur: 1, best: 1 })).toEqual(LOCAL);
      expect(await repo.deleteStats('p1')).toEqual(LOCAL);
    });
  });
}
