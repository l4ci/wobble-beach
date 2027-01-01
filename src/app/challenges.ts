import { decodeChallengeRules, decodeTeamChallenge, encodeChallengeRules, encodeTeamChallenge, CHALLENGE_AWAY_TIMEOUT_MS, CHALLENGE_TIMEOUT_MS, type ChallengeClientMsg, type ChallengeServerMsg } from '@wobble/shared/protocol';
import { QUICK_RULES, type RuleInputs } from '../config/rules';
import type { TeamPlace } from '../config/team';
import type { OnlineView } from '../config/online-view';
import { teamRoomRules } from '../game/team-match';
import type { ChallengeBlock, ChallengesUi, ChallengeView } from '../ui/contracts/challenges';
import type { FriendsView } from '../ui/contracts/friends';

export interface ChallengeRoom { code: string; seat: string; role: 'host' | 'guest'; rules: RuleInputs }
/** A room the player hosts and waits in. */
export interface WaitingRoom { code: string; rules: RuleInputs }
/** The room a friend can be invited into (#3248): by a code, still empty. A playtest or event room has rules a challenge does not carry. */
export function waitingRoom({ conn, rules, playlist }: Pick<OnlineView, 'conn' | 'rules' | 'playlist'>): WaitingRoom | null {
  if (conn.phase !== 'waiting' || conn.role !== 'host' || conn.quick || conn.privateRoom || conn.arriving || !conn.code) return null;
  return playlist || (rules.moves !== undefined && !rules.team) ? null : { code: conn.code, rules };
}
const ACTIVE: ReadonlySet<ChallengeView['state']> = new Set(['choosing', 'sending', 'waiting', 'incoming']);
/** What other prompts wait for. An answer that stays in a room's row (#3248) keeps nobody waiting. */
export const challengeBlocks = (view: ChallengeView): boolean => view.state !== 'idle' && (view.invited === undefined || ACTIVE.has(view.state));
/** The player's own room has a guest or gets one: a challenge from the friends list would end that room. */
export const roomTaken = ({ conn }: Pick<OnlineView, 'conn'>): boolean => !conn.quick && (!!conn.arriving || conn.phase === 'connecting' || conn.phase === 'found');
export interface ChallengeDeps {
  friends(): FriendsView;
  signedIn(): boolean;
  visible(): boolean;
  inMatch(): boolean;
  now(): number;
  send(message: ChallengeClientMsg): boolean;
  changed(): void;
  start(room: ChallengeRoom): void;
  /** `waitingRoom`, now. Absent: nobody invites from a room. */
  room?(): WaitingRoom | null;
  /** `roomTaken`, now. */
  occupied?(): boolean;
  /** The bot level a team challenge from the friends list plays with. */
  level?(): number;
  /** Reads the friends list, for an offer that came before it. */
  poll?(): void;
}
export interface ChallengeService extends ChallengesUi {
  receive(message: ChallengeServerMsg): void;
  connected(ready: boolean): void;
  update(): void;
  reset(): void;
}

/** A tab's challenge UI over the existing presence connection. No account reads or timers: the app supplies its clock/tick. */
export function createChallenges(d: ChallengeDeps): ChallengeService {
  let view: ChallengeView = { state: 'idle', name: '', seconds: 0 };
  let rules: RuleInputs | null = null;
  const copyRules = (r: RuleInputs): RuleInputs => ({ ...r, mode: 'online', custom: { ...r.custom } });
  /** The server said it knows two against two; and the code of the room the pending invitation was sent from. */
  let teams = false, from: string | null = null;
  /** The friend an invitation from a room went to: the room's row shows its state, no dialog. */
  let invited: string | null = null;
  let ready = false, id: string | null = null, publicId: string | null = null, deadline = 0, cancelPending = false;
  /** An offer that arrived before the friends list did (a tap on a message opens the game anew, #3210). */
  let early: { message: Extract<ChallengeServerMsg, { t: 'challenge-offer' }>; at: number } | null = null;
  const active = (): boolean => ACTIVE.has(view.state);
  /** The open challenge is our own one from the friends list; and whether the room of this player stands in its way. */
  let listed = false;
  const blockedByRoom = (): boolean => listed && from === null && (d.occupied?.() ?? false);
  /** An invitation from a room that our side ends says only that: the friend did nothing. */
  const lost = (state: ChallengeView['state']): ChallengeView['state'] => from === null ? state : 'cancelled';
  const player = (who: string) => d.friends().reply?.friends.find(f => f.publicId === who);
  const available = (): boolean => {
    const friends = d.friends(), own = friends.ownPresence;
    return ready && d.signedIn() && d.visible() && !d.inMatch()
      && (own ? own.state === 'online' && own.showStatus : friends.reply?.showStatus !== false);
  };
  /** Online, or offline and reachable by a message. */
  const invitable = (who: string): boolean => {
    const state = d.friends().presence?.[who] ?? 'offline';
    return state === 'online' || (state === 'offline' && d.friends().reply?.friends.find(f => f.publicId === who)?.offlineInvite === true);
  };
  const canChallenge = (who: string): boolean => available() && !active() && !(d.occupied?.() ?? false) && !!player(who) && invitable(who);
  const blocked = (): ChallengeBlock | null => {
    const friends = d.friends(), own = friends.ownPresence;
    if (!ready) return 'connecting';
    if (own ? !own.showStatus : friends.reply?.showStatus === false) return 'hidden';
    if (d.inMatch() || own?.state === 'match') return 'match';
    if (own && own.state !== 'online') return 'connecting';
    // An open challenge of the list has its dialog; an invitation from a room has none.
    return (d.occupied?.() ?? false) || (active() && invited !== null) ? 'busy' : null;
  };
  function show(state: ChallengeView['state'], name = view.name, seconds = 0, displayRules = rules): void {
    view = { state, name, seconds, ...(displayRules ? { rules: copyRules(displayRules) } : {}), ...(invited && state !== 'idle' ? { invited } : {}) };
    d.changed();
  }
  function end(state: ChallengeView['state']): void {
    const displayRules = state === 'idle' ? null : rules;
    id = null; publicId = null; deadline = 0; cancelPending = false; rules = null; from = null;
    if (state === 'idle') invited = null;
    show(state, state === 'idle' ? '' : view.name, 0, displayRules);
  }
  function send(message: ChallengeClientMsg): boolean {
    if (ready && d.send(message)) return true;
    end(lost('offline'));
    return false;
  }
  function remaining(): number { return Math.max(0, Math.ceil((deadline - d.now()) / 1_000)); }
  const waiting = (): WaitingRoom | null => d.room?.() ?? null;
  /** The room the pending invitation was sent from, while it still waits. */
  const stillWaiting = (): WaitingRoom | null => { const room = waiting(); return room?.code === from ? room : null; };
  /** What goes over the wire for a draft, and what it plays; null when this server or this build cannot send it. */
  function outgoing(draft: RuleInputs): { rules: RuleInputs; code?: string } | null {
    if (draft.team) {
      const line = draft.team.online, code = teams && line ? encodeTeamChallenge(line) : null;
      return line && code ? { rules: teamRoomRules(line.level, line.seats), code } : null;
    }
    const code = encodeChallengeRules(draft);
    const accepted = code === null ? null : decodeChallengeRules(code);
    if (!accepted) return null;
    // T1 servers accept the default Standard shape only. Inactive Custom draft values do not change that pick.
    if (!accepted.custom.on && !accepted.turbo && accepted.setsMode === 1) return { rules: QUICK_RULES };
    return { rules: { ...accepted, mode: 'online' }, code: code! };
  }
  function propose(to: string, name: string, draft: RuleInputs): void {
    const next = outgoing(draft);
    if (!next) { rules = copyRules(draft); end('unavailable'); return; }
    rules = copyRules(next.rules);
    deadline = d.now() + CHALLENGE_TIMEOUT_MS;
    show('sending', name, CHALLENGE_TIMEOUT_MS / 1_000);
    send({ t: 'challenge-send', publicId: to, ...(next.code === undefined ? {} : { rules: next.code }) });
  }
  const canInvite = (who: string): boolean => {
    const room = waiting();
    return !!room && (teams || !room.rules.team) && canChallenge(who);
  };
  const svc: ChallengeService = {
    view: () => view,
    canChallenge,
    blocked,
    canTeam: () => teams,
    canInvite,
    invite(who) {
      const room = waiting();
      if (!room || !canInvite(who)) return;
      publicId = who; id = null; from = room.code; invited = who; listed = false;
      propose(who, player(who)!.name, room.rules);
    },
    send(who) {
      if (!canChallenge(who)) return;
      publicId = who; id = null; invited = null; listed = true;
      rules = copyRules(QUICK_RULES);
      show('choosing', player(who)!.name);
    },
    confirm(draft) {
      if (view.state !== 'choosing' || !publicId) return;
      if (!available() || !player(publicId) || !invitable(publicId)) { end('unavailable'); return; }
      propose(publicId, view.name, draft);
    },
    confirmTeam() {
      svc.confirm(teamRoomRules(d.level?.() ?? 1));
    },
    accept() {
      if (view.state !== 'incoming' || !id || !available()) return;
      const answer = id;
      show('sending', view.name, remaining());
      send({ t: 'challenge-answer', id: answer, accept: true });
    },
    decline() {
      if (view.state !== 'incoming' || !id) return;
      const answer = id;
      show('sending', view.name, remaining());
      send({ t: 'challenge-answer', id: answer, accept: false });
    },
    cancel() {
      if (view.state === 'choosing') { end('idle'); return; }
      if (!active() || cancelPending) return;
      // A send may be cancelled before the server assigns its id. Its pending reply completes the cancellation.
      if (!id) { cancelPending = true; show('sending', view.name, remaining()); return; }
      cancelPending = true;
      show('sending', view.name, remaining());
      send({ t: 'challenge-cancel', id });
    },
    dismiss() {
      if (active()) { svc.cancel(); return; }
      end('idle');
    },
    connected(next) {
      if (ready === next) return;
      ready = next;
      if (!ready) { early = null; teams = false; }
      if (!ready && active()) end(lost('offline'));
      else d.changed();
    },
    reset() {
      ready = false; cancelPending = false; early = null; teams = false;
      end('idle');
    },
    update() {
      if (early && d.friends().reply) {
        const { message, at } = early;
        early = null;
        svc.receive({ ...message, serverTime: message.serverTime + (d.now() - at) });
      }
      // A room invitation's answer stands in the room's list: it goes with the room.
      if (invited !== null && view.state !== 'idle' && !active() && !waiting()) end('idle');
      if (!active()) return;
      if (!available()) {
        const own = d.friends().ownPresence, roomInvite = from !== null;
        svc.cancel();
        // Our other device changed availability; avoid claiming the friend went offline or started a match.
        end(roomInvite ? 'cancelled' : d.inMatch() ? 'busy' : own && (own.state !== 'online' || !own.showStatus) ? 'unavailable' : 'offline');
        return;
      }
      if (blockedByRoom()) svc.cancel();
      if (view.state === 'choosing' || !active()) return;
      // Somebody else joined, or the host closed the room: the invitation ends and the friend is told.
      if (from !== null && !stillWaiting()) svc.cancel();
      const seconds = remaining();
      if (seconds === 0 && (view.state === 'incoming' || (view.state === 'sending' && id === null))) { end('no-answer'); return; }
      if (seconds !== view.seconds) show(view.state, view.name, seconds);
    },
    receive(message) {
      if (!ready) return;
      switch (message.t) {
        case 'challenge-teams':
          teams = true;
          d.changed();
          return;
        case 'challenge-offer': {
          if (!d.friends().reply) {
            if (message.expiresAt > message.serverTime) { early = { message, at: d.now() }; d.poll?.(); }
            return;
          }
          const friend = player(message.publicId);
          // Another eligible tab may hold this offer. Silence here must not become its explicit decline.
          if (!friend || !available()) return;
          // Before our send is acknowledged, the server may have selected the friend's crossed offer. This holds after Cancel too:
          // the friend's offer is then a new incoming prompt (below), never a cancel of ours, and the view still passes through
          // `sending`, so the dialog keeps its Accept guard against the Cancel press that came a moment before.
          const crossed = view.state === 'sending' && id === null && publicId === message.publicId;
          if (active() && view.state !== 'choosing' && !crossed) return;
          const line = decodeTeamChallenge(message.rules);
          const offered = message.rules === undefined ? QUICK_RULES
            : line ? teamRoomRules(line.level, line.seats as readonly [TeamPlace, TeamPlace]) : decodeChallengeRules(message.rules);
          if (!offered) { send({ t: 'challenge-answer', id: message.id, accept: false }); return; }
          // The winning incoming rules replace an unsent draft or the unacknowledged crossed send.
          rules = copyRules({ ...offered, mode: 'online' });
          cancelPending = false; from = null; invited = null; listed = false;
          id = message.id; publicId = message.publicId;
          deadline = d.now() + Math.max(0, Math.min(CHALLENGE_AWAY_TIMEOUT_MS, message.expiresAt - message.serverTime));
          show('incoming', friend.name, remaining());
          return;
        }
        case 'challenge-pending':
          if (message.publicId !== publicId || view.state !== 'sending' || id !== null) return;
          id = message.id;
          deadline = d.now() + Math.max(0, Math.min(CHALLENGE_AWAY_TIMEOUT_MS, message.expiresAt - message.serverTime));
          show('waiting', view.name, remaining());
          if (cancelPending) { cancelPending = false; svc.cancel(); }
          return;
        case 'challenge-accepted':
          if (message.id !== id || !active()) return;
          if (!available() || blockedByRoom()) { end('busy'); return; }
          if (!rules) { end('unavailable'); return; }
          // From a room: a room somebody else took meanwhile keeps them. Only a team room's line-up may have changed since the send;
          // everything else is what the guest was told, not the room's raw values.
          const room = from === null ? null : stillWaiting();
          if (from !== null && !room) { end('idle'); return; }
          const line = room?.rules.team?.online;
          const acceptedRules = copyRules(line ? teamRoomRules(line.level, line.seats) : rules);
          end('accepted');
          d.start({ code: message.code, seat: message.seat, role: message.role, rules: acceptedRules });
          return;
        case 'challenge-ended':
          if (message.id === early?.message.id) early = null;
          // An invitation that ended with its room says nothing: the host sees who came instead.
          if (message.id === id) { cancelPending = false; end(message.reason === 'cancelled' && from !== null && !stillWaiting() ? 'idle' : message.reason); }
          return;
        case 'challenge-error':
          // Refusals belong to a send without an id, never to an adopted incoming offer or its answer.
          if (view.state === 'sending' && id === null) { cancelPending = false; end(message.reason === 'pending' ? 'unavailable' : message.reason); }
      }
    },
  };
  return svc;
}
