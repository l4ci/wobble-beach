import type { Channel } from './channel';
import type { NetMsg } from './protocol';

export interface HelloInbox {
  /** The wrapped channel: a new listener first gets the buffered hello (once), then live messages. */
  channel: Channel;
  clear(): void;
  dispose(): void;
}

/**
 * Keeps the latest `hello` that arrives while nobody runs a handshake (the game's runner ignores it). A host may ask
 * for a rematch while the guest is still settling the result; without this the guest would never see that hello.
 * One slot: a newer hello replaces the older, so the buffer cannot grow.
 */
export function bufferHello(channel: Channel): HelloInbox {
  let pending: NetMsg | null = null;
  const off = channel.onMessage(msg => { if (msg.t === 'hello') pending = msg; });
  return {
    channel: {
      send: msg => channel.send(msg),
      onMessage(cb) {
        const unsubscribe = channel.onMessage(cb);
        const hello = pending; pending = null;
        if (hello) cb(hello);
        return unsubscribe;
      },
    },
    clear() { pending = null; },
    dispose() { off(); pending = null; },
  };
}
