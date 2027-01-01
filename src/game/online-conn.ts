import type { OnlineConnPhase, OnlineFailure, TurnRefusal } from '../config/online-view';
import type { RankedMode } from '@wobble/shared/protocol';
import { UNRATED, type MatchPolicy } from '../config/match-policy';
import { freshOnlineConnection, type AppState, type OnlineConn } from './state';

export type OnlineConnEvent =
  | { type: 'reset' | 'searching' | 'connecting' }
  | { type: 'arriving'; on: boolean }
  /** `policy`: a guest learns from the host's hello what kind of room it joined (#3000). */
  | { type: 'found'; policy?: MatchPolicy }
  | { type: 'turnUnavailable'; reason: TurnRefusal }
  | { type: 'hosting'; privateRoom?: boolean; policy?: MatchPolicy }
  | { type: 'joining'; code: string; privateRoom?: boolean; policy?: MatchPolicy }
  | { type: 'roomCode'; code: string }
  | { type: 'hostAway'; on: boolean }
  | { type: 'quick'; policy?: MatchPolicy; since?: number; rankedMode?: RankedMode | null }
  | { type: 'rankedMode'; mode: RankedMode | null }
  | { type: 'otherWaits'; on: boolean }
  | { type: 'seated'; role: 'host' | 'guest'; code: string }
  | { type: 'pairType'; value: string | null }
  | { type: 'failed' | 'rematchFailed'; error: OnlineFailure }
  | { type: 'rematchAsked'; asked: boolean }
  | { type: 'alternatives' | 'background'; on: boolean }
  | { type: 'acceptLeft'; seconds: number | null };

/** The one writer of the connection view. Rejected events leave it untouched and do not notify. */
export interface OnlineConnOps {
  apply(event: OnlineConnEvent): boolean;
  /** One notification per state change, after all fields have been written; no notification for a no-op. */
  subscribe(changed: () => void): () => void;
}

type Transition = { from: readonly OnlineConnPhase[]; accepts?: (c: OnlineConn, e: OnlineConnEvent) => boolean };
const ALL: readonly OnlineConnPhase[] = ['idle', 'waiting', 'connecting', 'found', 'failed'];
/** Phase edges plus the guards that distinguish a room from a quick-search attempt. */
const transitions: Record<OnlineConnEvent['type'], Transition> = {
  reset: { from: ALL },
  hosting: { from: ['idle'], accepts: c => !c.quick },
  joining: { from: ['idle'], accepts: c => !c.quick },
  quick: { from: ['idle'] },
  rankedMode: { from: ['waiting'], accepts: c => c.policy.rated },
  otherWaits: { from: ['waiting'], accepts: c => c.policy.rated && c.rankedMode !== null },
  searching: { from: ['idle', 'waiting', 'connecting', 'found'], accepts: c => c.quick },
  seated: { from: ['waiting'], accepts: c => c.quick && c.role === null },
  roomCode: { from: ['waiting'], accepts: c => c.role === 'host' && !c.quick },
  connecting: { from: ['waiting'], accepts: c => c.role === 'host' },
  found: { from: ['connecting'] },
  hostAway: { from: ['connecting'] },
  arriving: { from: ['waiting'] },
  turnUnavailable: { from: ['waiting', 'connecting', 'found'] },
  pairType: { from: ['connecting', 'found'] },
  failed: { from: ['idle', 'waiting', 'connecting', 'found'] }, // includes admission failures before a search opens a socket
  rematchAsked: { from: ALL, accepts: (c, e) => e.type === 'rematchAsked' && (!e.asked || (c.phase === 'found' && c.policy.rematch)) },
  rematchFailed: { from: ['found'], accepts: c => c.rematch.mine },
  alternatives: { from: ALL, accepts: (c, e) => e.type === 'alternatives' && (!e.on || (c.quick && c.policy.alternatives && c.phase !== 'idle' && c.phase !== 'failed')) },
  background: { from: ALL, accepts: (c, e) => e.type === 'background' && (!e.on || (c.quick && c.policy.alternatives && c.phase === 'waiting')) },
  acceptLeft: { from: ALL, accepts: (c, e) => e.type === 'acceptLeft' && (e.seconds === null || (c.quick && c.background && c.phase === 'found' && Number.isInteger(e.seconds) && e.seconds >= 0)) },
};

export function onlineConn(app: AppState): OnlineConnOps {
  const o = app.session.online, c = o.conn;
  const listeners = new Set<() => void>();
  const snapshot = () => ({ ...c, rematch: c.rematch.mine, playlist: o.playlist });
  return {
    subscribe(changed) { listeners.add(changed); return () => { listeners.delete(changed); }; },
    apply(e) {
      const edge = transitions[e.type];
      if (!edge.from.includes(c.phase) || (edge.accepts && !edge.accepts(c, e))) return false;
      const before = snapshot();
      switch (e.type) {
        case 'reset':
          o.playlist = null;
          Object.assign(c, freshOnlineConnection().conn);
          break;
        case 'hosting': c.policy = e.policy ?? UNRATED; c.privateRoom = !!e.privateRoom; c.role = 'host'; c.phase = 'waiting'; break;
        case 'joining': c.policy = e.policy ?? UNRATED; c.privateRoom = !!e.privateRoom; c.role = 'guest'; c.phase = 'connecting'; c.code = e.code; break;
        case 'searching': c.phase = 'waiting'; c.role = null; c.code = ''; c.error = null; c.pairType = null; break;
        case 'quick': c.quick = true; c.policy = e.policy ?? UNRATED; c.rankedMode = e.rankedMode ?? null; c.searchSince = e.since ?? 0; break;
        case 'rankedMode': c.rankedMode = e.mode; break;
        case 'otherWaits': c.otherWaits = e.on; break;
        case 'seated': c.otherWaits = false; c.role = e.role; c.code = e.code; if (e.role === 'guest') c.phase = 'connecting'; break;
        case 'roomCode': c.code = e.code; break;
        case 'hostAway': c.hostAway = e.on; break;
        case 'arriving': c.arriving = e.on; break;
        case 'connecting': c.otherWaits = false; c.phase = 'connecting'; break;
        case 'found': c.phase = 'found'; if (e.policy) c.policy = e.policy; break;
        case 'turnUnavailable': c.turnUnavailable = e.reason; break;
        case 'pairType': c.pairType = e.value; break;
        case 'failed': c.phase = 'failed'; c.error = e.error; break;
        case 'rematchFailed': c.error = e.error; break;
        case 'rematchAsked': c.rematch.mine = e.asked; if (!e.asked) c.error = null; break;
        case 'alternatives': c.alternatives = e.on; break;
        case 'background': c.background = e.on; break;
        case 'acceptLeft': c.acceptLeft = e.seconds; break;
      }
      const after = snapshot();
      if (Object.keys(before).some(key => before[key as keyof typeof before] !== after[key as keyof typeof after])) {
        for (const changed of listeners) changed();
      }
      return true;
    },
  };
}
