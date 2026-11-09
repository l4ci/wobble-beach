import type { GimmickType } from '../../../src/fx/gimmicks';
import type { SceneryDraw } from '../../../src/fx/scenery-plan';
import type { FxState } from '../../../src/fx/state';

/** Makes the next decor tick enter `drawn` (before night and season swaps), as if the plan had planned it for this tick. */
export function queueDraw(st: FxState, drawn: GimmickType, o: Partial<Omit<SceneryDraw, 'drawn'>> = {}): SceneryDraw {
  const draw: SceneryDraw = { index: 0, atTick: st.scenery.tick, dir: 1, second: false, seed: 1, ...o, drawn };
  st.scenery.next = draw;
  return draw;
}
