import type { PlayHistoryMode } from '../config/types';
import type { LockableSaveRepository, SaveResult } from '../storage/repository';
import { defaultSettings } from '../storage/settings-codec';
import type { Session } from '../game/state';
import { onlineView } from '../game/online-match';
import { botEvent } from '../game/weekly-event';
import { playtestLevel } from '../game/playtest';
import { recordPlay } from '../profile/play-history';
import { careerMatch } from '../game/career';

/** Match-start callbacks already exclude refused starts and resumes. Weekly rules have distinct local/online captures; a career match counts as career, not vs Bot (#1839). */
export function recordStartedPlay(session: Session, save: (mode: PlayHistoryMode) => void): void {
  session.firstMatch = session.firstMatch === 'due' ? 'playing' : null;   // any started match is the new player's first one (#2160)
  if (playtestLevel(session) !== null) return;   // the history feeds the quick-play buttons, and a playtest is none of them (#2982)
  const event = session.mode === 'online' ? onlineView(session).playlist : botEvent(session);
  const mode = event ? 'event' : careerMatch(session) ? 'career' : session.mode;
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
