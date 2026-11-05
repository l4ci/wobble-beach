/** Frozen pre-273 wire projection (65e7349): unknown inventory IDs and schema metadata were dropped.
 * Keep independent of current codecs so upgrade tests cannot accidentally simulate a current client.
 */
export function oldProfile(ball = 0) {
  return { id: 'upgrade-p', name: 'Upgrade player', color: 'Orange', ball, country: 'DE', skin: { id: 'bumps', parts: [] }, inventory: ['bumps'] };
}
export const oldSavePaths = [
  ['GET', '/sync'], ['POST', '/sync'], ['GET', '/account/saves'], ['PUT', '/account/saves'],
  ['POST', '/account/saves/select'], ['GET', '/account/saves/snapshots'], ['POST', '/account/saves/restore'],
] as const;
