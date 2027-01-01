import { loadArenaArt } from './arena-load';
import { loadResultStyles } from './late-styles';
import { installOnlineKit, type OnlineKit } from '../game/online-match';
import { installConnection, type ConnectionCode } from '../net/connection';

/** What the game-view chunk exports (`game-view.ts`). */
export type GameView = typeof import('./game-view');

export interface CodeLoader<T> {
  /** The loaded code, or null before it arrived. */
  current(): T | null;
  /** Fetches the code once; a failed fetch is tried again by the next call. */
  load(): Promise<T>;
  /** The idle prefetch: settles with the fetch and never rejects; a failure waits for the next `load`. */
  warm(): Promise<void>;
}

/** `current()` answers synchronously once the code arrived, and every later start goes ahead at once. `arrived` runs before that. */
export function createCodeLoader<T>(module: () => Promise<T>, arrived?: (code: T) => void): CodeLoader<T> {
  let loaded: T | null = null;
  let loading: Promise<T> | null = null;
  const load = (): Promise<T> => loading ??= module().then(code => {
    arrived?.(code);
    loaded = code;
    return code;
  }, (error: unknown) => { loading = null; throw error; });
  return {
    current: () => loaded,
    load,
    async warm() { await load().catch(() => undefined); },
  };
}

/** What every match draws with (#2088): the code loads once per page, whichever path asks first. */
export const gameView: CodeLoader<GameView> = createCodeLoader(async () => {
  const [view] = await Promise.all([import('./game-view'), loadArenaArt(), loadResultStyles()]);
  return view;
});

export interface OnlineCode { onlineKit: OnlineKit; connection: ConnectionCode }

export function installOnlineCode(code: OnlineCode): void {
  installOnlineKit(code.onlineKit);
  installConnection(code.connection);
}

/** What an online match needs on top of the game view (#2980): every attempt waits for it before it opens a connection. */
export const onlineCode: CodeLoader<OnlineCode> = createCodeLoader(async () => {
  const [match, connection] = await Promise.all([import('./online-match-code'), import('./online-connection'), gameView.load()]);
  return { onlineKit: match.onlineKit, connection: connection.connection };
}, installOnlineCode);
