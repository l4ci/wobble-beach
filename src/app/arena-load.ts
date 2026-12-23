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
 * A menu scene paints the beach arena from its first frame or not at all: a chunk that comes in late must not swap the background
 * under the player's eyes. Each scene decides once, when it opens; the first one decides when the boot cover goes.
 */
let booted = false, homeHeld = false;
export const settleHomeArena = (inTime: boolean): void => { booted = true; homeHeld = !inTime; };
export const menuSceneChanged = (): void => { if (booted) homeHeld = !current; };
export const homeArenaHeld = (): boolean => homeHeld;
