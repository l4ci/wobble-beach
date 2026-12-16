import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '../config/net';
import type { OnlineView } from '../config/online-view';

const CODE = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);
const validCode = (raw: string | null): string | null => {
  const code = raw?.toUpperCase() ?? '';
  return CODE.test(code) ? code : null;
};

/** A live code-room stays visible through the match/rematch; quick seats and private reservations never appear in the address bar. */
export function roomCodeForAddress(conn: Pick<OnlineView['conn'], 'phase' | 'quick' | 'code' | 'privateRoom'>): string | null {
  return conn.privateRoom || conn.quick || conn.phase === 'failed' || conn.phase === 'idle' ? null : validCode(conn.code);
}

/** Replace only room identity, leaving coordinator state and unrelated query/fragment intact. */
export function updateRoomAddress(loc: Pick<Location, 'href'>, history: Pick<History, 'state' | 'replaceState'>, rawCode: string | null): boolean {
  const code = validCode(rawCode);
  const url = new URL(loc.href);
  const current = url.searchParams.getAll('room');
  if (code === null ? current.length === 0 : current.length === 1 && current[0] === code) return false;
  if (code === null) url.searchParams.delete('room'); else url.searchParams.set('room', code);
  history.replaceState(history.state, '', url.href);
  return true;
}
