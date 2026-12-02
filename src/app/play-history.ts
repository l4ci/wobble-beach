import type { PlayHistoryMode } from '../config/types';
import type { LockableSaveRepository, SaveResult } from '../storage/repository';
import { defaultSettings } from '../storage/settings-codec';
import type { Session } from '../game/state';
import { onlineView } from '../game/online-match';
import { botEvent } from '../game/weekly-event';
import { recordPlay } from '../profile/play-history';

/** Match-start callbacks already exclude refused starts and resumes. Weekly rules have distinct local/online captures. */
export function recordStartedPlay(session: Session, save: (mode: PlayHistoryMode) => void): void {
  const event = session.mode === 'online' ? onlineView(session).playlist : botEvent(session);
  const mode = event ? 'event' : session.mode;
  recordPlay(session, mode);
  save(mode);
}


/** Read and increment under the device lock; do not persist resolved profile inputs or event setup as ordinary preferences. */
export function persistStartedPlay(repo: LockableSaveRepository, mode: PlayHistoryMode): Promise<SaveResult> {
  return repo.withWriteLock(async writer => {
    const settings = await writer.loadSettings() ?? defaultSettings();
    const players = await writer.loadTourPlayers() ?? [];
    recordPlay(settings, mode);
    return writer.saveSettings(settings, players);
  });
}
