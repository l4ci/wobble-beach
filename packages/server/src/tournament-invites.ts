import type { PresenceState, TourInviteClientMsg, TourInviteReason } from '@wobble/shared';
import type { PresenceConnection } from './presence';
import type { TournamentRooms } from './tournament-rooms';

/** Invitations one account may send per minute; a refused one counts too. */
export const TOUR_INVITES_PER_MINUTE = 5;
/** After a "no" the host waits this long before asking the same friend again. */
export const TOUR_INVITE_PAUSE_MS = 120_000;

export interface TourInvitesOptions {
  now(): number;
  room: TournamentRooms['invitable'];
  seated: TournamentRooms['seated'];
  /** The connected account behind a public id. */
  account(publicId: string): string | undefined;
  /** `state`: as friends see it, so `offline` for a hidden account. */
  peer(account: string): { publicId: string; connections: readonly PresenceConnection[]; friends: ReadonlySet<string>; state: PresenceState } | undefined;
}
/** `friend`: the connected account the message names, if there is one. The store says whether the two are friends and whether that account shows its status. */
export interface TourInviteCheck { readonly friend: string | undefined; complete(friends: boolean, visible: boolean): void }

/**
 * Friends invited to a tournament room (#2892). Synchronous and clock-injected; presence owns the sockets, the route asks the store.
 * No invitation is kept: only when a host sent one, and who said no to whom.
 */
export function createTournamentInvites({ now, room, seated, account, peer }: TourInvitesOptions) {
  /** Per host, for a minute. The public id also finds a host whose page was hidden before the "no" came. */
  const sends = new Map<string, { publicId: string; times: number[] }>();
  /** Host -> friend who said no -> until when the host waits. */
  const pauses = new Map<string, Map<string, number>>();
  const sweep = (): void => {
    const t = now();
    for (const [host, s] of sends) {
      s.times = s.times.filter(at => t - at < 60_000);
      if (!s.times.length) sends.delete(host);
    }
    for (const [host, of] of pauses) {
      for (const [friend, until] of of) if (until <= t) of.delete(friend);
      if (!of.size) pauses.delete(host);
    }
  };
  const hostOf = (publicId: string): string | undefined => account(publicId) ?? [...sends].find(([, s]) => s.publicId === publicId)?.[0];
  /** One more attempt of this host; false over the limit. */
  const take = (host: string, publicId: string): boolean => {
    const s = sends.get(host) ?? { publicId, times: [] };
    sends.set(host, s);
    s.times.push(now());
    if (s.times.length <= TOUR_INVITES_PER_MINUTE) return true;
    s.times.shift();
    return false;
  };
  function prepare(id: string, conn: PresenceConnection, msg: TourInviteClientMsg): TourInviteCheck | null {
    sweep();
    const own = peer(id);
    if (!own?.connections.includes(conn)) return null;
    const live = (): boolean => peer(id)?.connections.includes(conn) === true;
    if (msg.t === 'tour-decline') {
      // The friend set in memory is enough: from anybody else a pause would stop nothing. So a flood of these reads no store.
      const host = hostOf(msg.publicId);
      if (host && own.friends.has(host)) pauses.set(host, (pauses.get(host) ?? new Map<string, number>()).set(id, now() + TOUR_INVITE_PAUSE_MS));
      return null;
    }
    const refuse = (reason: TourInviteReason): null => { conn.send({ t: 'tour-invite-error', publicId: msg.publicId, reason }); return null; };
    if (!take(id, own.publicId)) return refuse('rate-limited');
    if (msg.publicId === own.publicId || !room(msg.room, id)) return refuse('unavailable');
    let completed = false;
    return { friend: account(msg.publicId), complete(friends, visible) {
      if (completed || !live()) return;
      completed = true;
      sweep();
      const at = room(msg.room, id), friend = account(msg.publicId), to = friend === undefined ? undefined : peer(friend);
      if (!friends || !at) { refuse('unavailable'); return; }
      if (friend === undefined || !visible || !to?.connections.length || to.state === 'offline') { refuse('offline'); return; }
      if (to.state === 'match' || seated(friend) || pauses.get(id)?.has(friend)) { refuse('busy'); return; }
      for (const c of to.connections) c.send({ t: 'tour-offer', publicId: own.publicId, room: msg.room, ...at });
    } };
  }
  return {
    prepare, sweep,
    held(): number { return sends.size + [...pauses.values()].reduce((n, of) => n + of.size, 0); },
    /** The account is gone: neither its own entries nor those of others about it stay. */
    drop(id: string): void { sends.delete(id); pauses.delete(id); for (const of of pauses.values()) of.delete(id); },
  };
}
