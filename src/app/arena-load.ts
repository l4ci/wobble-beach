/** The illustrated courts load alongside the game view for every match and replay.
 * The same start gate that waits for the match chunk handles retries and cancellation. */
type Artwork = typeof import('../render/arenas');
let current: Artwork | undefined;
export const arenaArt = (): Artwork | undefined => current;
export async function loadArenaArt(): Promise<void> {
  current ??= await import('../render/arenas');
}

/** How long the boot screen waits for the arena art before the old home scene stands in. */
export const ARENA_BOOT_WAIT_MS = 1500;
/** True once the arena art arrived within `ms`. A late arrival does not count: it is kept for the next scene change. */
export async function arenaArtWithin(ms: number, load: () => Promise<void> = loadArenaArt): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>(resolve => { timer = setTimeout(() => resolve(false), ms); });
  try { return await Promise.race([load().then(() => true as const, () => false as const), late]); } finally { clearTimeout(timer); }
}

/**
 * The home screen paints the beach arena from the first frame, or not until the player leaves it: a chunk that comes in late must
 * not swap the background under their eyes. The next natural scene change (another screen's scene, a match) lifts the hold.
 */
let homeHeld = false;
export const holdHomeArena = (): void => { homeHeld = true; };
export const releaseHomeArena = (): void => { homeHeld = false; };
export const homeArenaHeld = (): boolean => homeHeld;
