import { CUSTOM_DEFAULT } from '../../../../src/config/rules';
import { FNV_OFFSET, mix } from '../../../../src/sim/checksum';
import { IDLE } from '../../../../src/sim/input-frame';
import { newMatchState, restartMatch, stepMatch } from '../../../../src/sim/match';
import { configFromRules, type InputLog } from '../../../../src/sim/replay';
import { seededRng } from '../../../../src/sim/rng';
import type { BotPlan, MatchState } from '../../../../src/sim/types';
import { encodeReplay, type ReplayDoc } from '../../../../src/storage/replay-codec';
import { PREVIOUS_DIFF } from './strength';
import { previousBotControl } from './previous-bot';

const PLAN: Record<BotPlan, number> = { flat: 0, lob: 1, wall: 2 };

/** `checksumMatch` as it was before #770: the bot part held four values per bot. */
export function previousChecksum(m: MatchState): number {
  const { ball } = m;
  const values = [
    m.frame, ({ menu: 0, countdown: 1, serve: 2, play: 3, point: 4, setend: 5, over: 6, paused: 7, tourney: 8 } as const)[m.phase], m.timer, m.countdownN, m.autoRestart,
    ...m.score, ...m.sets, ...m.touches, m.server, m.hitStop,
    ...m.blobs.flatMap(b => [b.x, b.y, b.vx, b.vy, b.onGround ? 1 : 0, b.cd]),
    ball.x, ball.y, ball.vx, ball.vy, ball.ang, ball.lastHitBy,
    ...m.bots.flatMap(b => [b.target, b.noise, b.hitCd, PLAN[b.plan]]),
  ];
  return values.reduce(mix, FNV_OFFSET) >>> 0;
}

export function previousBotLog(): InputLog {
  return { seed: 42, initialFrame: 217, rules: { simVersion: 4, mode: 'bot', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 3 },
    frames: Array.from({ length: 1800 }, (_, n) => [{ ...IDLE, axis: n % 80 < 40 ? 1 : -1, jump: n % 37 === 0, jumpPressed: n % 37 === 0 }, { ...IDLE }]) };
}

/** `replayMatch` with the bot of the time: previous controller and previous difficulty table. */
export function replayWithPreviousBot(log: InputLog): MatchState {
  const cfg = { ...configFromRules(log.rules), difficulty: PREVIOUS_DIFF };
  const rng = seededRng(log.seed);
  const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['P1', 'P2']);
  m.frame = log.initialFrame ?? 0;
  restartMatch(m, cfg, rng);
  for (const frame of log.frames) stepMatch(m, cfg, frame, rng, previousBotControl);
  return m;
}

/** A stored bot replay as the game wrote it before #770 (recorded with the previous bot and checksum). */
export function recordPreviousBotDoc(): ReplayDoc {
  const log = previousBotLog();
  const m = replayWithPreviousBot(log);
  return encodeReplay(log, { id: 'before-770', createdAt: 1793793600000, names: ['Sunny', 'Ocean'],
    skins: [{ id: 'bumps', parts: [] }, { id: 'bumps', parts: [] }], faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }],
    colors: [['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ballStyle: 2, build: 'before-770', marks: [],
    finalChecksum: previousChecksum(m), score: [...m.score], sets: [...m.sets] });
}
