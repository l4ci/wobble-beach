import { CUSTOM_DEFAULT } from '../../src/config/rules';
import { checksumMatch } from '../../src/sim/checksum';
import { configFromRules, replayMatch, type InputLog } from '../../src/sim/replay';
import { newMatchState, restartMatch, stepMatch } from '../../src/sim/match';
import { seededRng } from '../../src/sim/rng';
import { encodeReplay } from '../../src/storage/replay-codec';
import type { ReplayMark } from '../../src/storage/replay-codec';
import { IDLE } from '../../src/sim/input-frame';

export function replayFixture(length = 3600, rules: Partial<InputLog['rules']> = {}) {
  // Keep the viewer's reference scene on its original simulation rule, independently of live-match changes.
  const log: InputLog = { seed: 42, initialFrame: 217, rules: { simVersion: 4, mode: 'bot', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 3, ...rules },
    frames: Array.from({ length }, (_, n) => [{ ...IDLE, axis: n % 80 < 40 ? 1 : -1, jump: n % 37 === 0, jumpPressed: n % 37 === 0 }, { ...IDLE }]) };
  const cfg = configFromRules(log.rules), rng = seededRng(log.seed);
  const match = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['P1', 'P2']);
  match.frame = log.initialFrame!; restartMatch(match, cfg, rng);
  const marks: ReplayMark[] = [];
  log.frames.forEach((frame, n) => {
    for (const e of stepMatch(match, cfg, frame, rng)) if (e.kind === 'point') marks.push({ tick: n + 1, side: e.winner, score: [...match.score] });
  });
  const doc = encodeReplay(log, { id: 'viewer-fixture', createdAt: 1793793600000, names: ['Sunny', 'Ocean'],
    skins: [{ id: 'bumps', parts: [] }, { id: 'bumps', parts: [] }], faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }],
    colors: [['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ballStyle: 2, build: 'viewer-test',
    marks, finalChecksum: checksumMatch(replayMatch(log)), score: [...match.score], sets: [...match.sets] });
  return { log, doc };
}
