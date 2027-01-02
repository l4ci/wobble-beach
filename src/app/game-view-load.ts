import { loadArenaArt } from './arena-load';
import { loadResultStyles } from './late-styles';
import { installOnlineKit, type OnlineKit } from '../game/online-match';
import { installConnection, type ConnectionCode } from '../net/connection';
import { createCodeLoader, type CodeLoader } from '../ui/late-code';

/** What the game-view chunk exports (`game-view.ts`). */
export type GameView = typeof import('./game-view');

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
}, { setup: (code: OnlineCode) => { installOnlineCode(code); return code; } });
