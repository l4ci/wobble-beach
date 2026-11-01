import type { InputFrame } from '../sim/types';

/** Everything two lockstep peers say to each other: plain, structured-cloneable objects. */
export type NetMsg =
  | { t: 'input'; tick: number; frame: InputFrame }
  /** At the end of `tick`: `sum` = `checksumMatch` then, `inputs` = hash of the frames run since the previous checkpoint. */
  | { t: 'checksum'; tick: number; sum: number; inputs: number }
  | { t: 'hello' };
