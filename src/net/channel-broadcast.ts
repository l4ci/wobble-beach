import type { Channel } from './channel';
import { parseNetMsg } from './protocol';

/**
 * `Channel` over a `BroadcastChannel`: reaches every other object of that name on this origin, in this tab or another.
 * Structured clone carries what JSON cannot (NaN, Infinity, any shape), so a delivery goes through the same guard as the
 * WebRTC adapter before a subscriber sees it; a message that fails it is dropped.
 */
export function broadcastChannel(name: string): Channel & { close(): void } {
  const bc = new BroadcastChannel(name);
  return {
    send: msg => bc.postMessage(msg),
    onMessage(cb) {
      const listener = (e: MessageEvent<unknown>) => {
        const msg = parseNetMsg(e.data);
        if (msg) cb(msg);
      };
      bc.addEventListener('message', listener);
      return () => bc.removeEventListener('message', listener);
    },
    close: () => bc.close(),
  };
}
