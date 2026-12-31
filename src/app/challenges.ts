import { decodeChallengeRules, encodeChallengeRules, CHALLENGE_AWAY_TIMEOUT_MS, CHALLENGE_TIMEOUT_MS, type ChallengeClientMsg, type ChallengeServerMsg } from '@wobble/shared/protocol';
import { QUICK_RULES, type RuleInputs } from '../config/rules';
import type { ChallengesUi, ChallengeView } from '../ui/contracts/challenges';
import type { FriendsView } from '../ui/contracts/friends';

export interface ChallengeRoom { code: string; seat: string; role: 'host' | 'guest'; rules: RuleInputs }
export interface ChallengeDeps {
  friends(): FriendsView;
  signedIn(): boolean;
  visible(): boolean;
  inMatch(): boolean;
  now(): number;
  send(message: ChallengeClientMsg): boolean;
  changed(): void;
  start(room: ChallengeRoom): void;
  /** The server can send a message to a friend whose game is closed (#3210). */
  reachesAway?(): boolean;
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
  let ready = false, id: string | null = null, publicId: string | null = null, deadline = 0, cancelPending = false;
  /** An offer that arrived before the friends list did (a tap on a message opens the game anew, #3210). */
  let early: { message: Extract<ChallengeServerMsg, { t: 'challenge-offer' }>; at: number } | null = null;
  const active = (): boolean => view.state === 'choosing' || view.state === 'sending' || view.state === 'waiting' || view.state === 'incoming';
  const player = (who: string) => d.friends().reply?.friends.find(f => f.publicId === who);
  const available = (): boolean => {
    const friends = d.friends(), own = friends.ownPresence;
    return ready && d.signedIn() && d.visible() && !d.inMatch()
      && (own ? own.state === 'online' && own.showStatus : friends.reply?.showStatus !== false);
  };
  const away = (): boolean => d.reachesAway?.() === true;
  /** Online, or offline and reachable by a message. */
  const invitable = (who: string): boolean => {
    const state = d.friends().presence?.[who] ?? 'offline';
    return state === 'online' || (state === 'offline' && away());
  };
  const canChallenge = (who: string): boolean => available() && !active() && !!player(who) && invitable(who);
  function show(state: ChallengeView['state'], name = view.name, seconds = 0, displayRules = rules): void {
    view = { state, name, seconds, ...(displayRules ? { rules: copyRules(displayRules) } : {}) };
    d.changed();
  }
  function end(state: ChallengeView['state']): void {
    const displayRules = state === 'idle' ? null : rules;
    id = null; publicId = null; deadline = 0; cancelPending = false; rules = null;
    show(state, state === 'idle' ? '' : view.name, 0, displayRules);
  }
  function send(message: ChallengeClientMsg): boolean {
    if (ready && d.send(message)) return true;
    end('offline');
    return false;
  }
  function remaining(): number { return Math.max(0, Math.ceil((deadline - d.now()) / 1_000)); }
  const svc: ChallengeService = {
    view: () => view,
    canChallenge,
    away,
    send(who) {
      if (!canChallenge(who)) return;
      publicId = who; id = null;
      rules = copyRules(QUICK_RULES);
      show('choosing', player(who)!.name);
    },
    confirm(draft) {
      if (view.state !== 'choosing' || !publicId) return;
      if (!available() || !player(publicId) || !invitable(publicId)) { end('unavailable'); return; }
      const code = encodeChallengeRules(draft);
      const accepted = code === null ? null : decodeChallengeRules(code);
      if (!accepted) { end('unavailable'); return; }
      // T1 servers accept the default Standard shape only. Inactive Custom draft values do not change that pick.
      const standard = !accepted.custom.on && !accepted.turbo && accepted.setsMode === 1;
      rules = copyRules(standard ? QUICK_RULES : { ...accepted, mode: 'online' });
      deadline = d.now() + CHALLENGE_TIMEOUT_MS;
      show('sending', view.name, CHALLENGE_TIMEOUT_MS / 1_000);
      send({ t: 'challenge-send', publicId, ...(standard ? {} : { rules: code! }) });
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
      if (!ready) early = null;
      if (!ready && active()) end('offline');
      else d.changed();
    },
    reset() {
      ready = false; cancelPending = false; early = null;
      end('idle');
    },
    update() {
      if (early && d.friends().reply) {
        const { message, at } = early;
        early = null;
        svc.receive({ ...message, serverTime: message.serverTime + (d.now() - at) });
      }
      if (!active()) return;
      if (!available()) {
        const own = d.friends().ownPresence;
        svc.cancel();
        // Our other device changed availability; avoid claiming the friend went offline or started a match.
        end(d.inMatch() ? 'busy' : own && (own.state !== 'online' || !own.showStatus) ? 'unavailable' : 'offline');
        return;
      }
      if (view.state === 'choosing') return;
      const seconds = remaining();
      if (seconds === 0 && (view.state === 'incoming' || (view.state === 'sending' && id === null))) { end('no-answer'); return; }
      if (seconds !== view.seconds) show(view.state, view.name, seconds);
    },
    receive(message) {
      if (!ready) return;
      switch (message.t) {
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
          const offered = message.rules === undefined ? QUICK_RULES : decodeChallengeRules(message.rules);
          if (!offered) { send({ t: 'challenge-answer', id: message.id, accept: false }); return; }
          // The winning incoming rules replace an unsent draft or the unacknowledged crossed send.
          rules = copyRules({ ...offered, mode: 'online' });
          cancelPending = false;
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
          if (!available()) { end('busy'); return; }
          if (!rules) { end('unavailable'); return; }
          const acceptedRules = copyRules(rules);
          end('accepted');
          d.start({ code: message.code, seat: message.seat, role: message.role, rules: acceptedRules });
          return;
        case 'challenge-ended':
          if (message.id === early?.message.id) early = null;
          if (message.id === id) { cancelPending = false; end(message.reason); }
          return;
        case 'challenge-error':
          // Refusals belong to a send without an id, never to an adopted incoming offer or its answer.
          if (view.state === 'sending' && id === null) { cancelPending = false; end(message.reason === 'pending' ? 'unavailable' : message.reason); }
      }
    },
  };
  return svc;
}
