/** The illustrated courts load only for a custom start, an online join or the replay viewer.
 * The same start gate that waits for the match chunk handles retries and cancellation. */
type Artwork = typeof import('../render/arenas');
let current: Artwork | undefined;
export const arenaArt = (): Artwork | undefined => current;
export async function loadArenaArt(): Promise<void> {
  current ??= await import('../render/arenas');
}
