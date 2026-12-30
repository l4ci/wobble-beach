import type { PlayTile } from '../config/play-tiles';
import { collectSettings as collectSettingsFor } from '../game/settings-store';
import { audio } from '../audio/context';
import type { LockableSaveRepository, SaveResult, SaveRepository } from '../storage/repository';
import { toast } from '../ui/components/toast';
import { t } from '../i18n';
import { persistStartedPlay } from './play-history';
import type { PlayHistoryMode } from '../config/types';
import type { AppState } from '../game/state';

// ---------- Persistence (SaveRepository) ----------
const TOAST_GAP_MS = 10_000;
/** Success stays silent; a failed save notifies at most once per `TOAST_GAP_MS` (the clock is injected, storage/ stays pure). */
export function createSaveReporter(now: () => number, notify: () => void): (r: Promise<SaveResult>) => void {
  let last = -Infinity;
  return (r) => {
    void r.then(res => {
      if (res.ok) return;
      const t = now();
      if (t - last < TOAST_GAP_MS) return;
      last = t; notify();
    });
  };
}

export interface PersistenceDeps {
  app: AppState;
  repo: SaveRepository;
  /** Device settings and play history: never part of the account collection. */
  deviceRepo: LockableSaveRepository;
  reportSave?: (r: Promise<SaveResult>) => void;
}

export type Persistence = ReturnType<typeof createPersistence>;

/** Saves of the session state through the repositories the host built. */
export function createPersistence(d: PersistenceDeps) {
  const { app, repo, deviceRepo } = d;
  const S = app.session;
  const reportSave = d.reportSave ?? createSaveReporter(() => performance.now(), () => toast(t('toast.saveFailed')));
  const collectSettings = () => collectSettingsFor(app, audio);
  const tourSeeds = () => S.tour.players.map(p => ({ name: p.name, color: p.color, device: p.device, profileId: p.profileId || null }));
  return {
    reportSave,
    collectSettings,
    saveProfile(): void { reportSave(repo.saveProfiles(S.profiles, S.profile ? S.profile.id : null)); },
    saveStatsOf(id: string): void { const st = S.stats[id]; if (st) reportSave(repo.saveStats(id, st)); },
    saveSettings(): Promise<SaveResult> {
      const saved = repo.saveSettings(collectSettings(), tourSeeds());
      reportSave(saved);
      return saved;
    },
    /** Match history changes only device history, independent of account scope and live setup defaults. */
    savePlayHistory(mode: PlayHistoryMode | null, tile: PlayTile | null): void { reportSave(persistStartedPlay(deviceRepo, mode, tile)); },
  };
}
