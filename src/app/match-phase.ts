import type { OnlineView } from '../config/online-view';

type Conn = Pick<OnlineView['conn'], 'phase' | 'code' | 'quick'>;

/** The menu scene shows its idle ball only in the menu phase on the main menu card. */
export const menuBallVisible = (phase: string, screen: string | null | undefined): boolean => phase === 'menu' && screen === 'm-step1';

/** A language change redraws the game-over card only while the match is over. */
export const rendersGameOver = (phase: string): boolean => phase === 'over';

/** The address names the live code room: not idle, not failed, not a quick seat. */
export function isSameRoom(code: string | null, conn: Conn): boolean {
  return !!code && code === conn.code && conn.phase !== 'idle' && conn.phase !== 'failed' && !conn.quick;
}

const KEEPS_ROOM = ['/settings', '/account', '/profile/account', '/play/online/status', '/quests'];

/** Quests was an in-place sheet without a history entry (#2307): the step back to the home or pause list that opened it is no departure either. */
const backFromQuests = (from: string | null | undefined, path: string): boolean => from === 'm-quests-screen' && (!path || path.endsWith('/pause'));

/** Navigating away from a pre-match room closes its connection; Settings, Account, Quests and the room's own pages keep it. */
export function leavesRoomOnNavigation(conn: Pick<Conn, 'phase'>, matchRunning: boolean, path: string, sameRoom: boolean, from?: string | null): boolean {
  return conn.phase !== 'idle' && !matchRunning && !KEEPS_ROOM.includes(path) && !(sameRoom && (path === '/play/online' || !path)) && !backFromQuests(from, path);
}
