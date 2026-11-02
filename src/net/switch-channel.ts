import type { Channel } from './channel';
import type { NetMsg } from './protocol';

/** A channel whose line can be exchanged: the runner and the listeners keep it across a reconnect. */
export interface SwitchChannel extends Channel {
  /** From now on `send` goes to `next`, and every listener hears `next` instead of the old channel. */
  swap(next: Channel): void;
}

export function switchChannel(initial: Channel): SwitchChannel {
  let current = initial;
  const subs = new Set<{ cb: (msg: NetMsg) => void; off: () => void }>();
  return {
    send: msg => current.send(msg),
    onMessage(cb) {
      const sub = { cb, off: current.onMessage(cb) };
      subs.add(sub);
      return () => { sub.off(); subs.delete(sub); };
    },
    swap(next) {
      if (next === current) return;
      current = next;
      for (const sub of subs) { sub.off(); sub.off = next.onMessage(sub.cb); }
    },
  };
}
