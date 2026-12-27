import type { PauseReason, PauseSnapshot, PauseTerminal, PauseWire } from '../net/protocol';
import type { Side } from '../sim/types';
import { initPause, pauseStep, pauseView, type PauseEvent, type PauseStart, type PauseState } from './pause-machine';

/** Control-plane ordering is separate from lockstep. Only the host proposes a result; the guest
 * validates its current intent before acknowledging. No peer persists an independent winner. */
export interface PauseControl {
  change(reason: PauseReason | null): void;
  receive(msg: PauseWire): void;
  tick(): void;
  requestEnd(): void;
  disconnect(): void;
  reconnect(): void;
  readonly result: PauseTerminal | null;
  readonly playing: boolean;
  readonly confirmedScoreless: boolean;
  readonly accounts: PauseSnapshot['accounts'];
  readonly canEnd: boolean;
  readonly point: boolean;
  readonly locked: boolean;
  readonly left: number;
  /** What a returned page needs to go on with the pauses (#2964). */
  readonly state: Readonly<PauseState>;
  /** Both sides are paused: `left` is frozen and no automatic end can fire. */
  readonly held: boolean;
  /** Milliseconds left of the countdown after a pause (#2966); 0 = none. The match stands until it is over. */
  readonly resumeLeft: number;
}
export function createPauseControl(d: {
  side: Side; match: number; now(): number; hasPoint(): boolean;
  /** The match may count down after a pause (#2966): not while the countdown of its start is on. Absent: it goes on at once. */
  countsDown?(): boolean;
  send(msg: PauseWire): void; changed(reasons: [PauseReason | null, PauseReason | null]): void;
  ended(result: PauseTerminal): void;
  reconnected(): void;
  /** Changes the first state: a page that takes the match up again (#2964). */
  pauses?: PauseStart;
}): PauseControl {
  // The protocol lives in `pause-machine.ts` as a pure transition function. This shell only feeds it the clock
  // and the point flag, keeps the state, and runs the returned effects in order.
  let state = initPause(d.side, d.match, d.now());
  d.pauses?.(state);
  const dispatch = (event: PauseEvent): void => {
    const next = pauseStep(state, event, { now: d.now(), hasPoint: d.hasPoint(), counts: d.countsDown?.() });
    state = next.state;
    for (const fx of next.effects) {
      switch (fx.k) {
        case 'send': d.send(fx.msg); break;
        case 'changed': d.changed(fx.reasons); break;
        case 'ended': d.ended(fx.result); break;
        case 'reconnected': d.reconnected(); break;
      }
    }
  };
  return {
    get result() { return state.terminal; },
    get canEnd() { return pauseView.canEnd(state, d.now()); },
    get point() { return state.point; },
    get playing() { return pauseView.playing(state); },
    get confirmedScoreless() { return pauseView.confirmedScoreless(state); },
    get state() { return state; },
    get accounts() { return pauseView.accounts(state, d.now()); },
    get left() { return pauseView.left(state, d.now()); },
    get held() { return pauseView.held(state); },
    get locked() { return pauseView.locked(state); },
    get resumeLeft() { return pauseView.resumeLeft(state, d.now()); },
    disconnect() { dispatch({ type: 'disconnect' }); },
    reconnect() { dispatch({ type: 'reconnect' }); },
    change(reason) { dispatch({ type: 'change', reason }); },
    requestEnd() { dispatch({ type: 'requestEnd' }); },
    tick() { dispatch({ type: 'tick' }); },
    receive(msg) { dispatch({ type: 'receive', msg }); },
  };
}
