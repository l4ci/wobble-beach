import type { Box } from '../../src/ui/components/match-viewers';

/** Controlled port of the catalog case `match-viewers` and its browser spec. */
declare global {
  interface Window { __matchViewersFixture?: { set(viewers: number): void; score(): Box[]; gear(visible: boolean): void } }
}
