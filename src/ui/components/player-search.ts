import { FRIEND_SEARCH_MIN, type FriendSearchRow } from '@wobble/shared/protocol';
import type { FriendsUi } from '../contracts/friends';

/** The pause after the last key before a search goes out. */
export const SEARCH_WAIT_MS = 300;

/**
 * What the player search (#3067) shows: `idle` with an empty field; `short` while the text cannot find anybody yet; `loading` from the
 * last key to the answer (the last players stay shown); `ready` with the answer, also an empty one; `limited` after too many
 * searches; `offline` without a usable answer.
 */
export interface PlayerSearchView {
  readonly text: string;
  readonly status: 'idle' | 'short' | 'loading' | 'ready' | 'limited' | 'offline';
  readonly players: readonly FriendSearchRow[];
}
export interface PlayerSearch {
  view(): PlayerSearchView;
  /** The field's text after a key; searches once the typing pauses. */
  type(text: string): void;
  /** Searches now: Enter, and Retry. */
  go(): void;
  clear(): void;
  /** How the player `publicId` stands to the reader after an action on their row. */
  relate(publicId: string, relation: FriendSearchRow['relation']): void;
}

const IDLE: PlayerSearchView = { text: '', status: 'idle', players: [] };

/** Whether a search can find anybody: `FRIEND_SEARCH_MIN` characters, and no `#` with a player number (4 digits or more) that is still being typed. A name may end in `#` and digits (`Team #1`). */
export const searchable = (text: string): boolean => [...text.trim()].length >= FRIEND_SEARCH_MIN && !/^#\d{0,3}$/.test(text.trim());

/** The state behind the search field. An answer counts only for the newest text; `changed` runs after every change. */
export function createPlayerSearch(search: FriendsUi['search'], changed: () => void): PlayerSearch {
  let view = IDLE, asked = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const set = (next: PlayerSearchView): void => { view = next; changed(); };
  /** Drops the waiting search and every answer still on its way. */
  const stop = (): void => { clearTimeout(timer); asked++; };
  async function ask(): Promise<void> {
    stop();
    const mine = asked, result = await search(view.text.trim());
    if (mine !== asked) return;
    if (result.state === 'stale') set(IDLE);
    else set({ text: view.text, status: result.state === 'found' ? 'ready' : result.state, players: result.state === 'found' ? result.players : [] });
  }
  return {
    view: () => view,
    type(text) {
      stop();
      if (text.trim() === '') { set({ ...IDLE, text }); return; }
      if (!searchable(text)) { set({ text, status: 'short', players: [] }); return; }
      timer = setTimeout(() => { void ask(); }, SEARCH_WAIT_MS);
      set({ text, status: 'loading', players: view.players });
    },
    go() {
      if (!searchable(view.text)) return;
      set({ ...view, status: 'loading' });
      void ask();
    },
    clear() { if (view === IDLE) return; stop(); set(IDLE); },
    relate(publicId, relation) {
      if (!view.players.some(row => row.player.publicId === publicId)) return;
      set({ ...view, players: view.players.map(row => (row.player.publicId === publicId ? { ...row, relation } : row)) });
    },
  };
}
