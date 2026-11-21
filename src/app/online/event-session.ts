import { sameEventPlaylist, type EventPlaylist, type WeeklyEventDescriptor } from '@wobble/shared/protocol';
import type { Signaling } from '../../net/signaling';
import { canonicalEventDescriptor, EventConnectError } from '../../net/webrtc';
import { eventAdmits, type EventAdmissionStage } from '../../net/event-admission';

/** Server epoch time anchored to the existing monotonic clock, independent of wall-clock changes. */
export function createEventSession(ports: { connect(): Signaling; now(): number; wallNow(): number }) {
  let anchor: { server: number; mono: number } | null = null;
  const pending = new Set<() => void>();
  const now = () => anchor ? anchor.server + Math.max(0, ports.now() - anchor.mono) : ports.wallNow();
  function adopt(serverTime: number): void {
    anchor = { server: anchor ? Math.max(serverTime, now()) : serverTime, mono: ports.now() };
  }
  function response(value: unknown, serverTime: number, stage: EventAdmissionStage = 'searching'): WeeklyEventDescriptor {
    const event = canonicalEventDescriptor(value);
    if (!event || !Number.isFinite(serverTime)) throw new EventConnectError('event-unavailable');
    adopt(serverTime);
    if (!eventAdmits(event, stage, now())) throw new EventConnectError('event-expired');
    return event;
  }
  function request(kind: 'event-info' | 'playlist', sig: Signaling, expected?: EventPlaylist, send = true, waitMs = 5000): Promise<WeeklyEventDescriptor> {
    return new Promise((resolve, reject) => {
      let done = false;
      const offs: (() => void)[] = [];
      const finish = (error?: unknown, event?: WeeklyEventDescriptor) => {
        if (done) return;
        done = true; clearTimeout(timer); pending.delete(cancel);
        offs.forEach(off => off());
        if (kind === 'event-info') sig.close();
        if (error) reject(error); else if (event) resolve(event);
      };
      const cancel = () => finish(new EventConnectError('event-unavailable'));
      const timer = setTimeout(cancel, waitMs);
      pending.add(cancel);
      offs.push(sig.onClose(cancel));
      offs.push(sig.onMessage(msg => {
        if (msg.t === 'error') { finish(new EventConnectError(msg.code === 'event-expired' ? 'event-expired' : 'event-unavailable')); return; }
        if (msg.t !== kind) return;
        try {
          const event = response(msg.playlist, msg.serverTime, kind === 'playlist' ? 'rematch' : 'searching');
          if (expected && !sameEventPlaylist(expected, event)) throw new EventConnectError('event-expired');
          finish(undefined, event);
        } catch (error) { finish(error); }
      }));
      if (send) sig.send(kind === 'event-info' ? { t: 'event-info' } : { t: 'playlist', playlist: expected! });
    });
  }
  return {
    now, adopt, response,
    current: () => request('event-info', ports.connect()),
    renewal: (sig: Signaling, expected: EventPlaylist, host: boolean) => request('playlist', sig, expected, host, host ? 5000 : 45_000),
    cancel() { for (const cancel of [...pending]) cancel(); },
  };
}
