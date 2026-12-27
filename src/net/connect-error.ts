import { eventForWeek, isWeeklyEventDescriptor, type WeeklyEventDescriptor } from '@wobble/shared/protocol';
import type { ConnectDiagnostics } from './connect-diagnostics';
import type { RejectReason } from './protocol';

/*
 * What the menu needs to know about connections before their code is there (#2980): the failures the online service tells
 * apart, without `webrtc.ts` and `handshake.ts`.
 */
export type ConnectErrorReason = 'timeout' | 'ice-failed' | 'not-found' | 'full' | 'signaling-closed' | 'peer-left' | 'queue-full' | 'room-expired' | 'ranked-pass' | 'ranked-failed';

export class ConnectError extends Error {
  /** `diagnostics` is what the attempt saw (states and candidate types); it is already in the console, the UI does not use it. */
  constructor(readonly reason: ConnectErrorReason, readonly diagnostics?: ConnectDiagnostics) { super(`connect failed: ${reason}`); this.name = 'ConnectError'; }
}

export class EventConnectError extends Error {
  constructor(readonly reason: 'event-expired' | 'event-unavailable') { super(reason); }
}

/** Canonical server metadata; never adopt caller-created rules or expiry fields. */
export function canonicalEventDescriptor(value: unknown): WeeklyEventDescriptor | null {
  return isWeeklyEventDescriptor(value) ? eventForWeek(value.weekId) : null;
}

export class HandshakeError extends Error {
  constructor(readonly reason: RejectReason | 'closed') { super(`handshake: ${reason}`); }
}
