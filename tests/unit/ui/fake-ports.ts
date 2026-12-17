/**
 * Typed partial doubles for screen ports. A test gives only the members the screen under test reads;
 * the literal is checked against the screen's own ports type, so a renamed, removed or reshaped port
 * fails `tsc` here instead of passing through a cast.
 */

/** `P` with every object member optional, recursively. Functions and primitives stay as they are. */
export type PartialPorts<P> = P extends (...args: never[]) => unknown ? P
  : P extends readonly (infer E)[] ? readonly PartialPorts<E>[]
    : P extends object ? { [K in keyof P]?: PartialPorts<P[K]> }
      : P;

/** The one place a partial double becomes the full ports type; the screen reads only what the test gave. */
export function fakePorts<P>(partial: PartialPorts<P>): P {
  return partial as P;
}
