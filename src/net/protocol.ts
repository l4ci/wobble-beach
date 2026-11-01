import type { InputFrame } from '../sim/types';

/** Everything two lockstep peers say to each other: plain, structured-cloneable objects. */
export type NetMsg =
  | { t: 'input'; tick: number; frame: InputFrame }
  | { t: 'checksum'; tick: number; sum: number }
  | { t: 'hello' };
