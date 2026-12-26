import type { Channel } from './channel';
import { unpack } from './input-batch';
import type { NetMsg } from './protocol';

export interface ChannelProfile { delayMs: number; stallMs: number; every: number }
export interface ProfiledChannel { channel: Channel; reset(): void; dispose(): void }
/** Test-only ordered, reliable delivery model. A retransmission delay blocks every later packet. */
export function profileChannel(channel: Channel, d: {
  now(): number; profile(): ChannelProfile;
  schedule(ms: number, fn: () => void): () => void;
}): ProfiledChannel {
  let queue: { at: number; msg: NetMsg }[] = [], cancel: (() => void) | null = null, disposed = false;
  function pump() {
    cancel = null;
    while (!disposed && queue[0] && queue[0].at <= d.now()) channel.send(queue.shift()!.msg);
    if (!disposed && queue[0]) cancel = d.schedule(Math.max(0, queue[0].at - d.now()), pump);
  }
  function reset() { cancel?.(); cancel = null; queue = []; }
  return {
    channel: {
      onMessage: channel.onMessage.bind(channel),
      send(msg) {
        if (disposed) return;
        const p = d.profile(), bounded = (n: number) => Number.isFinite(n) ? Math.max(0, Math.min(5000, n)) : 0;
        const stall = Number.isInteger(p.every) && p.every > 0 && unpack(msg).some(m => m.t === 'input' && m.tick > 0 && m.tick % p.every === 0) ? bounded(p.stallMs) : 0;
        const at = Math.max(d.now() + bounded(p.delayMs) + stall, queue.at(-1)?.at ?? 0);
        queue.push({ at, msg: structuredClone(msg) });
        if (!cancel) pump();
      },
    },
    reset,
    dispose() { disposed = true; reset(); },
  };
}
