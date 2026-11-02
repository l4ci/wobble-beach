import { newMatchState, stepMatch } from '../sim/match';
import { seededRng, type SeededRng } from '../sim/rng';
import { restoreMatch, snapshotMatch } from '../sim/snapshot';
import type { InputFrame, MatchConfig, MatchState } from '../sim/types';
import type { Lockstep } from './lockstep';

/** One reusable world, rebuilt from canonical state and RNG. Events never escape this path. */
export function createPrediction(match: MatchState, cfg: MatchConfig, rng: SeededRng, lockstep: Lockstep) {
  const preview = newMatchState([[match.blobs[0].color, match.blobs[0].light], [match.blobs[1].color, match.blobs[1].light]], [match.blobs[0].name, match.blobs[1].name]);
  const previewRng = seededRng(0);
  let previous = new Map<number, [InputFrame, InputFrame]>();
  const equal = (a: InputFrame, b: InputFrame) => a.left === b.left && a.right === b.right && a.axis === b.axis && a.jump === b.jump && a.jumpPressed === b.jumpPressed && a.dragX === b.dragX;
  function reconcile() {
    let corrections = 0;
    for (const [tick, old] of previous) {
      const actual = lockstep.predictedInputsFor(tick);
      if (actual && (!equal(old[0], actual[0]) || !equal(old[1], actual[1]))) corrections++;
    }
    previous = new Map();
    return { steps: 0, corrections };
  }
  return {
    preview, reconcile,
    get bufferedTicks() { return previous.size; },
    rebuild(from: number, through: number, frozen: boolean) {
      const { corrections } = reconcile();
      restoreMatch(preview, snapshotMatch(match));
      previewRng.seek(rng.state());
      let steps = 0;
      for (let tick = from; tick < through && !frozen && preview.phase !== 'over'; tick++) {
        const inputs = lockstep.predictedInputsFor(tick);
        if (!inputs) break;
        previous.set(tick, inputs);
        stepMatch(preview, cfg, inputs, previewRng); steps++;
      }
      return { steps, corrections };
    },
  };
}
