import { BEDS } from '../audio/ambience';
import type { Crowd } from '../audio/crowd';
import type { gameSounds } from '../audio/game-sounds';
import type { End } from '../audio/match-sounds';
import type { MusicPlayer } from '../audio/music';
import type { Arena } from '../config/arenas';
import type { EffectSinks } from '../game/effects-bridge';
import { shownMatchArena } from '../game/match-arena';
import { matchLiveness, matchRuns } from '../game/match-liveness';
import { deviceLost, replayLost } from '../game/match-rules';
import type { AppState, Session } from '../game/state';
import type { Side } from '../sim/types';

/**
 * The match sounds that need the session (#2878): the chosen point sound, whether this device lost, and the crowd. The attract
 * match behind the onboarding screens has no crowd: nobody cheers in a menu.
 */
export function createMatchAudio(app: AppState, sounds: typeof gameSounds, crowd: Crowd): Pick<EffectSinks, 'hitSound' | 'pointSound' | 'matchEndSound' | 'matchPointSound'> {
  const S = app.session, people = (): boolean => !S.attract;
  function lost(winner: Side): boolean {
    const doc = S.replayPlayer?.doc;
    return doc ? replayLost(doc, winner) : deviceLost(app, winner);
  }
  return {
    hitSound(idx, smash, speed) { crowd.hit(idx, smash); sounds.hitSound(idx, smash, speed); },
    pointSound(winner) { sounds.pointSound(S.pointSound); if (people()) crowd.point(winner); },
    matchEndSound(winner, ends) {
      const end: End = ends === 'set' ? 'set' : lost(winner) ? 'lost' : 'won';
      sounds.matchEndSound(S.pointSound, end);
      if (people()) crowd.end(winner, end);
    },
    matchPointSound() { if (people()) crowd.matchPoint(); },
  };
}

/** Once per tick, after the match: ends the crowd when its match is left, restarted or paused, and when a replay is paused, closed or moved. */
export function createCrowdWatch(session: Session, crowd: Pick<Crowd, 'stop' | 'reset'>): () => void {
  let shown: unknown = null, tick = 0;
  return () => {
    const player = session.replayPlayer, now = player ?? session.matchIdentity;
    // A replay moves one tick at a time while it plays; anything else is a jump.
    const jumped = !!player && now === shown && player.tick !== tick && player.tick !== tick + 1;
    if (now !== shown || jumped) crowd.reset();
    shown = now; tick = player?.tick ?? 0;
    // A replay that ran to its end keeps its last cheer.
    if (player ? !player.playing && player.tick < player.length : !matchRuns(session)) crowd.stop();
  };
}

/**
 * Once per tick, after the match: the background of the arena (#2880) plays while a match or a replay runs. It ends with the match,
 * not with the result screen. Asks the player only when the answer changes, so a running match costs one comparison.
 */
export function createAmbienceWatch(session: Session, ambience: Pick<MusicPlayer, 'want'>): () => void {
  let wanted: Arena | undefined;
  return () => {
    const player = session.replayPlayer, runs = player ? player.playing : matchRuns(session) && matchLiveness(session).live;
    const arena = runs ? shownMatchArena(session) : undefined;
    if (arena === wanted) return;
    wanted = arena; ambience.want(arena ? BEDS[arena] : null);
  };
}
