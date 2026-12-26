import { replayToFinish, type InputLog, type ReplayRules } from '../../src/sim/replay';
import { driveLog, IDLE } from '../fixtures/conformance/conformance';

const TRIES = 20, PAUSE_FRAMES = 10;

/**
 * A scripted match that side 0 wins from any start frame (#2894). The start frame is the client's scene clock, so a test cannot
 * fix it, and the driver loses from some frames. It then plays again and waits a little longer before its first input. The wait
 * counts from that input, because idle frames in the opening countdown change nothing.
 */
export function winningLog(seed: number, rules: ReplayRules, initialFrame: number): InputLog {
  const play = (idle: number) => driveLog(seed, rules, [2, null], undefined, initialFrame, Array.from({ length: idle }, () => [IDLE, IDLE] as const));
  let log = play(0);
  const firstInput = log.frames.findIndex(([own]) => own.left || own.right || own.jump);
  for (let n = 1; replayToFinish(log).winner !== 0; n++) {
    if (n > TRIES) throw new Error(`The scripted player wins no match with seed ${seed} from start frame ${initialFrame} in ${TRIES + 1} tries`);
    log = play(firstInput + n * PAUSE_FRAMES);
  }
  return log;
}
