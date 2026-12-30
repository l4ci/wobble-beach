import { equal } from '../sim/input-frame';
import { newMatchState, stepMatch } from '../sim/match';
import { seededRng, type SeededRng } from '../sim/rng';
import { copyMatch } from '../sim/snapshot';
import type { InputFrame, MatchConfig, MatchState, PerPlace } from '../sim/types';
import type { Lockstep } from './lockstep';
import type { ToPlaces } from './seats';

/** Exact positions before the last simulated tick of the shown world. Kept separate from mutable sim objects. */
export interface PreviousPositions {
  readonly frame: number;
  readonly ball: Readonly<{ x: number; y: number }>;
  readonly blobs: Readonly<PerPlace<Readonly<{ x: number; y: number }>>>;
}

export function capturePositions(m: MatchState): PreviousPositions {
  return { frame: m.frame, ball: { x: m.ball.x, y: m.ball.y },
    blobs: m.blobs.map(b => ({ x: b.x, y: b.y })) as PerPlace<{ x: number; y: number }> };
}

/** One reusable world, rebuilt from canonical state and RNG. Events never escape this path. */
export function createPrediction(match: MatchState, cfg: MatchConfig, rng: SeededRng, lockstep: Lockstep, toPlaces: ToPlaces = pair => pair) {
  const preview = newMatchState([[match.blobs[0].color, match.blobs[0].light], [match.blobs[1].color, match.blobs[1].light]], [match.blobs[0].name, match.blobs[1].name]);
  const previewRng = seededRng(0);
  let previousPositions: PreviousPositions | null = null;
  let previous = new Map<number, [InputFrame, InputFrame]>();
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
    get previousPositions() { return previousPositions; },
    get bufferedTicks() { return previous.size; },
    rebuild(from: number, through: number, frozen: boolean) {
      const { corrections } = reconcile();
      previousPositions = null;
      copyMatch(preview, match);
      previewRng.seek(rng.state());
      let steps = 0;
      for (let tick = from; tick < through && !frozen && preview.phase !== 'over'; tick++) {
        const inputs = lockstep.predictedInputsFor(tick);
        if (!inputs) break;
        previous.set(tick, inputs);
        previousPositions = capturePositions(preview);
        stepMatch(preview, cfg, toPlaces(inputs), previewRng); steps++;
      }
      return { steps, corrections };
    },
  };
}
