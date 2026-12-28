import { decodeChallengeRules, type TourInviteClientMsg, type TourInviteReason, type TourInviteServerMsg } from '@wobble/shared/protocol';
import type { FriendsView } from '../ui/contracts/friends';
import type { CupView } from '../ui/contracts/online-tournament';
import type { TourInvitesUi, TourOfferView } from '../ui/contracts/tour-invites';

export interface TourInviteDeps {
  friends(): FriendsView;
  /** Reads the friends list again, not more often than the menu does. */
  poll(): void;
  signedIn(): boolean;
  visible(): boolean;
  inMatch(): boolean;
  /** Another dialog waits for this player. */
  blocked(): boolean;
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
  let asked: { room: string | null; friends: Set<string> } = { room: null, friends: new Set() }, problem: { room: string | null; name: string; reason: TourInviteReason } | null = null;
  let offer: (TourOfferView & { publicId: string; room: string }) | null = null;
  /** What the list was last drawn from. */
  let drawn: { friends?: unknown; presence?: unknown } = {};
  const friend = (id: string) => d.friends().reply?.friends.find(f => f.publicId === id);
  const canInvite = (): boolean => {
    const { phase, token, players, settings } = d.cup();
    return ready && d.signedIn() && phase === 'room' && token !== null && players.length < settings.places && players.some(p => p.me && p.host && !p.guest);
  };
  /** The rules of a challenge (app/challenges.ts), and no other tournament that runs. */
  const mayShow = (): boolean => {
    const { ownPresence: own, reply } = d.friends();
    return ready && d.signedIn() && d.visible() && !d.inMatch() && !d.blocked() && d.cup().phase !== 'running'
      && (own ? own.state === 'online' && own.showStatus : reply?.showStatus !== false);
  };
  const isAsked = (id: string): boolean => asked.room === d.cup().token && asked.friends.has(id);
  function end(): void { if (offer) { offer = null; d.changed(); } }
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
      if (asked.room !== room) asked = { room, friends: new Set() };
      asked.friends.add(publicId); problem = null;
      d.changed();
    },
    offer: () => offer,
    accept() {
      if (!offer || !mayShow()) return;
      const { room } = offer;
      end(); d.join(room);
    },
    decline() {
      if (!offer) return;
      d.send({ t: 'tour-decline', publicId: offer.publicId });
      end();
    },
    connected(next) { if (!next && ready) { ready = false; offer = null; d.changed(); } },
    reset() { asked = { room: null, friends: new Set() }; problem = null; end(); },
    update() {
      if (offer && (!mayShow() || d.cup().token === offer.room)) end();
      const { reply, presence } = d.friends(), friends = reply?.friends;
      if (friends === drawn.friends && presence === drawn.presence) return;
      drawn = { friends, presence };
      if (canInvite()) d.changed();
    },
    receive(message) {
      switch (message.t) {
        case 'tour-invites': if (!ready) { ready = true; d.changed(); } return;
        case 'tour-offer': {
          const from = friend(message.publicId), rules = decodeChallengeRules(message.rules);
          // Silence is no answer: another tab may show this offer. The first host is answered before the next one; the same host only renews.
          if (!from || !rules || !mayShow() || d.cup().token === message.room || (offer && offer.publicId !== message.publicId)) return;
          offer = { publicId: message.publicId, room: message.room, name: from.name, taken: message.taken, settings: { places: message.places, rules } };
          d.changed();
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
