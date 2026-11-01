import { collectSettings as collectSettingsFor } from '../game/settings-store';
import { audio } from '../audio/context';
import { repo, app, S, tour } from './host';

// ---------- Persistenz (SaveRepository) ----------
export function saveProfile(): void { void repo.saveProfiles(S.profiles, S.profile ? S.profile.id : null); }
export function saveStatsOf(id: string): void { const st = S.stats[id]; if (st) void repo.saveStats(id, st); }
export const collectSettings = () => collectSettingsFor(app, audio);
function tourSeeds() { return tour.players.map(p => ({ name: p.name, color: p.color, device: p.device, profileId: p.profileId || null })); }
export function saveSettings(): void { void repo.saveSettings(collectSettings(), tourSeeds()); }
