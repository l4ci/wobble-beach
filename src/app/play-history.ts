import type { PlayTile } from '../config/play-tiles';
import type { PlayHistoryMode } from '../config/types';
import type { LockableSaveRepository, SaveResult } from '../storage/repository';
import { defaultSettings } from '../storage/settings-codec';
import type { Session } from '../game/state';
import { onlineView } from '../game/online-match';
import { botEvent } from '../game/weekly-event';
import { offRecord, runMatch } from '../game/run-match';
import { recordPlay } from '../profile/play-history';
import { careerMatch } from '../game/career';

/** The tile that leads to the match that starts now (#3084); the weekly event has none. */
function startedTile(session: Session, mode: PlayHistoryMode): PlayTile | null {
  if (mode === 'event') return null;
  if (mode !== 'online') return mode;
  const { quick, policy } = onlineView(session).conn;
  return policy.bracket ? 'cup' : policy.rated ? 'ranked' : quick ? 'quick' : 'friend';
}

/** Match-start callbacks already exclude refused starts and resumes. Weekly rules have distinct local/online captures; a career match counts as career, not vs Bot (#1839). */
export function recordStartedPlay(session: Session, save: (mode: PlayHistoryMode | null, tile: PlayTile | null) => void): void {
  session.firstMatch = session.firstMatch === 'due' ? 'playing' : null;   // any started match is the new player's first one (#2160)
  if (offRecord(session)) {   // the history feeds the home's Again button, and a playtest (#2982) or a run is none of them
    if (!runMatch(session)) return;
    recordPlay(session, null, 'run');   // but the PLAY panel opens on it again (#3084)
    save(null, 'run');
    return;
  }
  const event = session.mode === 'online' ? onlineView(session).playlist : botEvent(session);
  const mode = event ? 'event' : careerMatch(session) ? 'career' : session.mode;
  const tile = startedTile(session, mode);
  recordPlay(session, mode, tile);
  save(mode, tile);
}


/** Read and increment under the device lock; do not persist resolved profile inputs or event setup as ordinary preferences. */
export function persistStartedPlay(repo: LockableSaveRepository, mode: PlayHistoryMode | null, tile: PlayTile | null): Promise<SaveResult> {
  return repo.withWriteLock(async writer => {
    const settings = await writer.loadSettings() ?? defaultSettings();
    const players = await writer.loadTourPlayers() ?? [];
    recordPlay(settings, mode, tile);
    return writer.saveSettings(settings, players);
  });
}
