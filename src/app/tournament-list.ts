import type { ChallengeRules, TourRoomRow } from '@wobble/shared/protocol';
import type { CupList } from '../ui/contracts/online-tournament';

/** How old the list gets before an open screen reads it again. */
export const CUP_LIST_MS = 10_000;
export interface TournamentListDeps {
  now(): number;
  /** The page is on screen. */
  visible(): boolean;
  /** The account that is signed in; null for a guest. */
  account(): string | null;
  /** The server has a profile of this account that it can show as the host. */
  published(): boolean;
  /** Friends may see that this player is online. */
  statusShown(): boolean;
  /** The rooms the server names, or null without an answer. */
  read(): Promise<readonly TourRoomRow[] | null>;
  decodeRules(code: string): ChallengeRules | null;
  changed(): void;
}
export interface TournamentList { view(): CupList; refresh(force?: boolean): void }

/** The tournament rooms that wait for players (#2892): read when a screen asks and the last answer is old. What one account may see never stays for the next one. */
export function createTournamentList(d: TournamentListDeps): TournamentList {
  let list: Pick<CupList, 'state' | 'rooms'> = { state: 'loading', rooms: [] }, readAt = -Infinity, busy = false, request = 0, account = d.account();
  /** The server answered once, so it knows public rooms; an older one closes the connection on them. */
  let known = false;
  function follow(): void {
    if (account === d.account()) return;
    account = d.account(); request++; busy = false; readAt = -Infinity;
    list = { state: 'loading', rooms: [] };
  }
  return {
    view() { follow(); return { ...list, canOpen: known && account !== null && d.published(), needsProfile: known && account !== null && !d.published(), friendsSee: d.published() && d.statusShown() }; },
    refresh(force = false) {
      follow();
      if (busy || !d.visible() || (!force && d.now() - readAt < CUP_LIST_MS)) return;
      if (force) list = { state: 'loading', rooms: list.rooms };
      const mine = ++request;
      busy = true; readAt = d.now();
      void d.read().catch(() => null).then(rooms => {
        if (mine !== request) return;
        busy = false;
        if (rooms) known = true;
        list = rooms ? { state: 'ready', rooms: rooms.flatMap(r => { const rules = d.decodeRules(r.rules); return rules ? [{ ...r, rules }] : []; }) } : { state: 'failed', rooms: list.rooms };
        d.changed();
      });
    },
  };
}
