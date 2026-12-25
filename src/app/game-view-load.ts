import { loadArenaArt } from './arena-load';
import { installOnlineKit } from '../game/online-match';

/** What the game-view chunk exports (`game-view.ts`). */
export type GameView = typeof import('./game-view');

export interface GameViewLoader {
  /** The loaded code, or null before it arrived. */
  current(): GameView | null;
  /** Fetches the chunk once; a failed fetch is tried again by the next call. */
  load(): Promise<GameView>;
  /** The idle prefetch: settles with the fetch and never rejects; a failure waits for the next `load`. */
  warm(): Promise<void>;
}

/**
 * The one dynamic import of the game view (#2088). On arrival it installs the online match factories, so an online start
 * finds them; `current()` answers synchronously from then on, and every later start goes ahead at once.
 */
export function createGameViewLoader(module: () => Promise<GameView> = loadGameView): GameViewLoader {
  let loaded: GameView | null = null;
  let loading: Promise<GameView> | null = null;
  const load = (): Promise<GameView> => loading ??= module().then(view => {
    installOnlineKit(view.onlineKit);
    loaded = view;
    return view;
  }, (error: unknown) => { loading = null; throw error; });
  return {
    current: () => loaded,
    load,
    async warm() { await load().catch(() => undefined); },
  };
}

/** The page's loader: the code loads once per page, whichever path asks first. */
export const gameView: GameViewLoader = createGameViewLoader();

async function loadGameView(): Promise<GameView> {
  const [view] = await Promise.all([import('./game-view'), loadArenaArt()]);
  return view;
}
