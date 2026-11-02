import { ONLINE_LEVEL } from '../config/rules';
import { checksumMatch } from '../sim/checksum';
import type { InputLog } from '../sim/replay';
import type { MatchState, Side } from '../sim/types';
import type { AppState, OnlineEnd } from './state';

/** The file an online match leaves: an `InputLog` that `replayMatch` plays bit for bit, plus where it came from and how it ended. */
export interface OnlineLog extends InputLog {
  format: 'wobble-input-log';
  v: 1;
  /** Build id of both sides (the handshake refuses two builds). */
  build: string;
  /** The side of the device that wrote the file; the frames hold both sides either way. */
  side: Side;
  ballStyle: number;
  delay: number;
  names: [string, string];
  end: {
    reason: OnlineEnd;
    score: MatchState['score'];
    sets: MatchState['sets'];
    setScores: MatchState['setScores'];
    /** First checkpoint tick the sides disagreed on; null when they never did. */
    desyncAt: number | null;
    /** `checksumMatch` of the state after the last logged frame: what `replayMatch(log)` must reach. */
    checksum: number;
  };
}

/**
 * The log of the online match that just ended, or null (no match, one still running, or left). It is built on demand
 * from the lockstep, which keeps both sides' frames anyway, so a rematch's new `startOnline` replaces it with its own.
 * Only the ticks that ran `stepMatch` are in it: the frozen ticks after the decision would make a replay run on.
 */
export function onlineMatchLog(app: AppState): OnlineLog | null {
  const s = app.session, o = s.online, m = s.match;
  if (o.phase !== 'ended' || o.endReason === null || !o.lockstep || !o.runner) return null;
  return {
    format: 'wobble-input-log', v: 1,
    seed: o.seed,
    rules: { ...o.rules, custom: { ...o.rules.custom }, level: ONLINE_LEVEL, ballR: s.ballR, maxTouches: s.maxTouches },
    frames: o.lockstep.framesThrough(o.runner.stepped),
    build: o.build, side: o.side, ballStyle: o.ballStyle, delay: o.delay,
    names: [o.cosmetics[0].name, o.cosmetics[1].name],
    end: {
      reason: o.endReason,
      score: [...m.score], sets: [...m.sets], setScores: m.setScores.map(p => [...p] as [number, number]),
      desyncAt: o.lockstep.desyncAt,
      checksum: checksumMatch(m),
    },
  };
}
