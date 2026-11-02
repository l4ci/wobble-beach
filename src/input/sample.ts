import type { InputFrame } from '../sim/types';
import type { PlayerInput } from './types';

function frameOf(inp: PlayerInput): InputFrame {
  const frame = Object.freeze({ ...inp });
  inp.jumpPressed = false;
  return frame;
}

/** Friert den Stand beider Seiten ein. `jumpPressed` gilt für genau einen Tick, also genau ein `sample()` pro Tick. */
export function sample(inputs: readonly [PlayerInput, PlayerInput]): readonly [InputFrame, InputFrame] {
  return [frameOf(inputs[0]), frameOf(inputs[1])];
}
