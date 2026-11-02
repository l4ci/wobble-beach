import type { RuleInputs } from '../config/rules';
import type { InputFrame } from '../sim/types';

/** What one side shows the other: shape-checked only, an unknown skin id is dropped later by `resolveSkin`. */
export interface Cosmetics { name: string; color: string; skin: { id: string; parts: string[] } }
export type RejectReason = 'version' | 'invalid';

/** Everything two lockstep peers say to each other: plain, structured-cloneable objects. */
export type NetMsg =
  | { t: 'input'; tick: number; frame: InputFrame }
  /** At the end of `tick`: `sum` = `checksumMatch` then, `inputs` = hash of the frames run since the previous checkpoint. */
  | { t: 'checksum'; tick: number; sum: number; inputs: number }
  /** Host to guest, first message: everything the match is built from. */
  | { t: 'hello'; build: string; rules: RuleInputs; seed: number; ballStyle: number; cosmetics: Cosmetics }
  | { t: 'welcome'; cosmetics: Cosmetics }
  | { t: 'reject'; reason: RejectReason }
  | { t: 'ping'; n: number }
  | { t: 'pong'; n: number }
  /** Host to guest, last handshake message: the match begins, inputs are delayed by `delay` frames. */
  | { t: 'start'; delay: number };
