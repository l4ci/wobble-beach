import type { Channel } from './channel';
import type { NetMsg } from './protocol';

/** `Channel` over a `BroadcastChannel`: reaches every other object of that name on this origin, in this tab or another. */
export function broadcastChannel(name: string): Channel & { close(): void } {
  const bc = new BroadcastChannel(name);
  return {
    send: msg => bc.postMessage(msg),
    onMessage(cb) {
      const listener = (e: MessageEvent<NetMsg>) => cb(e.data);
      bc.addEventListener('message', listener);
      return () => bc.removeEventListener('message', listener);
    },
    close: () => bc.close(),
  };
}
