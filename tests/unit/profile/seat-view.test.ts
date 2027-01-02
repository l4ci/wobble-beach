import { expect, it } from 'vitest';
import { seatView } from '../../../src/profile/seat-view';
import type { PlaceCounts } from '../../../src/sim/types';

const places: PlaceCounts = { touches: [1, 2, 3, 4], smashes: [5, 6, 7, 8] };
const result = { winner: 0, touches: [4, 6] as [number, number], smashes: [12, 14] as [number, number], places };

it.each([
  [0, 0, [1, 6], [5, 14]],
  [1, 1, [4, 2], [12, 6]],
  [2, 0, [3, 6], [7, 14]],
  [3, 1, [4, 4], [12, 8]],
] as const)('reads place %i as side %i with the own touches and smashes only', (own, side, touches, smashes) => {
  expect(seatView(result, { team: { own } }, 0)).toEqual({ side, result: { ...result, touches, smashes } });
});

it('leaves a result without a team as it is, and one without touches without them', () => {
  const two = { winner: 1, touches: [4, 6] as [number, number], smashes: [1, 2] as [number, number] };
  for (const seat of [0, 1] as const) expect(seatView(two, {}, seat)).toEqual({ side: seat, result: two });
  const { touches: _none, ...bare } = result;
  expect(seatView(bare, { team: { own: 3 } }, 0).result).toEqual({ ...bare, smashes: [12, 8] });
});
