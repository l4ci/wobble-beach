import { decodeChallengeRules, type TourInviteClientMsg, type TourInviteReason, type TourInviteServerMsg } from '@wobble/shared/protocol';
import type { FriendsView } from '../ui/contracts/friends';
import type { CupView } from '../ui/contracts/online-tournament';
import type { TourInvitesUi, TourOfferView } from '../ui/contracts/tour-invites';

/** How long an invitation waits for an answer, on the friend's device and grey in the list of the host. */
export const TOUR_OFFER_MS = 60_000;
/** An invitation that waited for a free screen does not show with less time than this. */
export const TOUR_OFFER_LEAST_MS = 10_000;

export interface TourInviteDeps {
  now(): number;
  friends(): FriendsView;
  /** Reads the friends list again, not more often than the menu does. */
  poll(): void;
  signedIn(): boolean;
  visible(): boolean;
  inMatch(): boolean;
  /** A challenge waits for this player. */
  blocked(): boolean;
  /** The menu is on the screen: the dialog is a part of it. */
  menuOpen(): boolean;
  /** How many dialogs, tips and lists the player sees above the screen, the invitation itself included. */
  layers(): number;
  cup(): Pick<CupView, 'phase' | 'token' | 'players' | 'settings'>;
  send(message: TourInviteClientMsg): boolean;
  join(room: string): void;
  changed(): void;
}
export interface TourInviteService extends TourInvitesUi {
  receive(message: TourInviteServerMsg): void;
  connected(ready: boolean): void;
  update(): void;
  /** Takes the offer away without an answer: the identity changed, or its dialog could not be loaded. */
  reset(): void;
}

/** Both sides of an invitation to a tournament room (#2892) over the presence connection. Nothing is sent before the server said that it knows invitations. */
export function createTournamentInvites(d: TourInviteDeps): TourInviteService {
  /** The connection stands and its server knows invitations. */
  let ready = false;
  let asked: { room: string | null; friends: Map<string, number> } = { room: null, friends: new Map() }, problem: { room: string | null; name: string; reason: TourInviteReason } | null = null;
  let offer: (TourOfferView & { publicId: string; room: string; until: number }) | null = null;
  /** The player sees the offer; before that it waits for a free screen. */
  let shown = false;
  /** What the list was last drawn from. */
  let drawn: { friends?: unknown; presence?: unknown } = {};
  const friend = (id: string) => d.friends().reply?.friends.find(f => f.publicId === id);
  const canInvite = (): boolean => {
    const { phase, token, players, settings } = d.cup();
    return ready && d.signedIn() && phase === 'room' && token !== null && players.length < settings.places && players.some(p => p.me && p.host && !p.guest);
  };
  /** A place in a tournament: accepting would give it up. */
  const seated = (): boolean => ['connecting', 'room', 'running'].includes(d.cup().phase);
  /** The rules of a challenge (app/challenges.ts), and no place in another tournament. */
  const mayShow = (): boolean => {
    const { ownPresence: own, reply } = d.friends();
    return ready && d.signedIn() && d.visible() && !d.inMatch() && !seated()
      && (own ? own.state === 'online' && own.showStatus : reply?.showStatus !== false);
  };
  const isAsked = (id: string): boolean => asked.room === d.cup().token && (asked.friends.get(id) ?? 0) > d.now();
  function end(): void { if (offer) { offer = null; shown = false; d.changed(); } }
  /** Shows the offer once nothing is in its way, and ends one that is too old or no longer fits. */
  function settle(): void {
    if (!offer) return;
    if (!mayShow() || d.now() >= offer.until) { end(); return; }
    const next = d.menuOpen() && (shown || (!d.blocked() && d.layers() === 0));
    if (next && !shown && offer.until - d.now() < TOUR_OFFER_LEAST_MS) { end(); return; }
    if (next !== shown) { shown = next; d.changed(); }
  }
  const svc: TourInviteService = {
    canInvite,
    friends() {
      const { reply, presence } = d.friends();
      return (['online', 'match'] as const).flatMap(state => (reply?.friends ?? []).filter(f => presence?.[f.publicId] === state)
        .map(f => ({ publicId: f.publicId, name: f.name, look: f.look, state, invited: isAsked(f.publicId) })));
    },
    problem: () => (problem?.room === d.cup().token ? problem : null),
    opened() { problem = null; d.poll(); },
    invite(publicId) {
      const room = d.cup().token;
      if (!room || !canInvite() || isAsked(publicId) || !friend(publicId) || d.friends().presence?.[publicId] !== 'online') return;
      if (!d.send({ t: 'tour-invite', publicId, room })) return;
      if (asked.room !== room) asked = { room, friends: new Map() };
      asked.friends.set(publicId, d.now() + TOUR_OFFER_MS); problem = null;
      d.changed();
    },
    offer: () => (shown ? offer : null),
    accept() {
      if (!offer || !shown || !mayShow() || d.now() >= offer.until) return;
      const { room } = offer;
      end(); d.join(room);
    },
    decline() {
      if (!offer || !shown) return;
      d.send({ t: 'tour-decline', publicId: offer.publicId });
      end();
    },
    connected(next) { if (!next && ready) { ready = false; offer = null; shown = false; d.changed(); } },
    reset() { asked = { room: null, friends: new Map() }; problem = null; end(); },
    update() {
      settle();
      const { reply, presence } = d.friends(), friends = reply?.friends;
      let again = false;   // a button is free again
      for (const [id, until] of asked.friends) if (until <= d.now()) again = asked.friends.delete(id);
      if (!again && friends === drawn.friends && presence === drawn.presence) return;
      drawn = { friends, presence };
      if (canInvite()) d.changed();
    },
    receive(message) {
      switch (message.t) {
        case 'tour-invites': if (!ready) { ready = true; d.changed(); } return;
        case 'tour-offer': {
          const from = friend(message.publicId), rules = decodeChallengeRules(message.rules);
          // Silence is no answer: another tab may show this offer. The first host is answered before the next one; the same host only renews.
          if (!from || !rules || !mayShow() || (offer && offer.publicId !== message.publicId)) return;
          offer = { publicId: message.publicId, room: message.room, name: from.name, taken: message.taken, settings: { places: message.places, rules }, until: d.now() + TOUR_OFFER_MS };
          if (shown) d.changed();
          settle();
          return;
        }
        case 'tour-invite-error':
          if (!isAsked(message.publicId)) return;
          asked.friends.delete(message.publicId);
          problem = { room: asked.room, name: friend(message.publicId)?.name ?? '', reason: message.reason };
          d.changed();
      }
    },
  };
  return svc;
}
