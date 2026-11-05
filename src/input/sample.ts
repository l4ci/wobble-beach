import { quantAxis, quantDrag } from '../sim/input-grid';
import type { InputFrame } from '../sim/types';
import type { PlayerInput, SourceInputs } from './types';

function frameOf(inp: PlayerInput): InputFrame {
  const frame = Object.freeze({ ...inp, axis: quantAxis(inp.axis), dragX: inp.dragX === null ? null : quantDrag(inp.dragX) });
  inp.jumpPressed = false;
  return frame;
}

/** Friert den Stand beider Seiten ein. `jumpPressed` gilt für genau einen Tick, also genau ein `sample()` pro Tick. */
export function sample(inputs: readonly [PlayerInput, PlayerInput]): readonly [InputFrame, InputFrame] {
  return [frameOf(inputs[0]), frameOf(inputs[1])];
}

/** Keys, pointer target and analog values stay separate for the simulation's existing priority. */
export function sampleSources(sources: SourceInputs): readonly [InputFrame, InputFrame] {
  return [0, 1].map(i => {
    const all = Object.values(sources).map(pair => pair[i]);
    const frame = Object.freeze({
      left: all.some(input => input.left), right: all.some(input => input.right),
      jump: all.some(input => input.jump), jumpPressed: all.some(input => input.jumpPressed),
      dragX: sources.mouse[i].dragX === null ? null : quantDrag(sources.mouse[i].dragX),
      axis: quantAxis(sources.gamepad[i].axis || sources.touch[i].axis || sources.tilt[i].axis || 0),
    });
    for (const input of all) input.jumpPressed = false;
    return frame;
  }) as [InputFrame, InputFrame];
}
