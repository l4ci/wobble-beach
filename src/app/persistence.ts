import { collectSettings as collectSettingsFor } from '../game/settings-store';
import { audio } from '../audio/context';
import type { SaveResult } from '../storage/repository';
import { toast } from '../ui/components/toast';
import { t } from '../i18n';
import { persistStartedPlay } from './play-history';
import type { PlayHistoryMode } from '../config/types';
import { repo, deviceRepo, app, S, tour } from './host';

// ---------- Persistenz (SaveRepository) ----------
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
export const reportSave = createSaveReporter(() => performance.now(), () => toast(t('toast.saveFailed')));
export function saveProfile(): void { reportSave(repo.saveProfiles(S.profiles, S.profile ? S.profile.id : null)); }
export function saveStatsOf(id: string): void { const st = S.stats[id]; if (st) reportSave(repo.saveStats(id, st)); }
export const collectSettings = () => collectSettingsFor(app, audio);
function tourSeeds() { return tour.players.map(p => ({ name: p.name, color: p.color, device: p.device, profileId: p.profileId || null })); }
export function saveSettings(): Promise<SaveResult> {
  const saved = repo.saveSettings(collectSettings(), tourSeeds());
  reportSave(saved);
  return saved;
}


/** Match history changes only device history, independent of account scope and live setup defaults. */
export function savePlayHistory(mode: PlayHistoryMode): void { reportSave(persistStartedPlay(deviceRepo, mode)); }
