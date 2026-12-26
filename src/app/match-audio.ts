import type { Crowd } from '../audio/crowd';
import type { gameSounds } from '../audio/game-sounds';
import type { End } from '../audio/match-sounds';
import type { EffectSinks } from '../game/effects-bridge';
import { matchRuns } from '../game/match-liveness';
import { deviceLost } from '../game/match-rules';
import type { AppState, Session } from '../game/state';
import type { Side } from '../sim/types';
import { replayOwnSide } from '../storage/replay-own-side';

/**
 * The match sounds that need the session (#2878): the chosen point sound, whether this device lost, and the crowd. The attract
 * match behind the onboarding screens has no crowd: nobody cheers in a menu.
 */
export function createMatchAudio(app: AppState, sounds: typeof gameSounds, crowd: Crowd): Pick<EffectSinks, 'hitSound' | 'pointSound' | 'matchEndSound' | 'matchPointSound'> {
  const S = app.session, people = (): boolean => !S.attract;
  function lost(winner: Side): boolean {
    const doc = S.replayPlayer?.doc;
    if (!doc) return deviceLost(app, winner);
    // As in the live match (`deviceLost`): two people at one device always cheer the winner, also when a tournament replay knows the player's side.
    const { mode } = doc.rules, own = replayOwnSide(doc);
    return (mode === 'bot' || mode === 'online') && own !== null && own !== winner;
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
