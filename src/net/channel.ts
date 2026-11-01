import type { NetMsg } from './protocol';

/** A transport: may delay, duplicate and reorder messages, must not lose them. `onMessage` returns the unsubscribe. */
export interface Channel {
  send(msg: NetMsg): void;
  onMessage(cb: (msg: NetMsg) => void): () => void;
}
