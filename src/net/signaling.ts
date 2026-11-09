import type { ClientMsg, ServerMsg } from '../../packages/shared/src/protocol/signal';
import { parseServerMsg } from '../../packages/shared/src/protocol/signal';

/** The signaling connection as `connectPeer` needs it. */
export interface Signaling {
  /** Held back until the socket is open. */
  send(msg: ClientMsg): void;
  onMessage(cb: (msg: ServerMsg) => void): () => void;
  /** Once, when the connection ends for any reason, including a failed open. */
  onClose(cb: () => void): () => void;
  close(): void;
}

/** `Signaling` over a WebSocket to `url` (`ws:` or `wss:`). */
export function connectSignaling(url: string): Signaling {
  const ws = new WebSocket(url);
  const queue: string[] = [];
  const messageCbs = new Set<(msg: ServerMsg) => void>();
  const closeCbs = new Set<() => void>();
  let closed = false;

  ws.addEventListener('open', () => { for (const raw of queue.splice(0)) ws.send(raw); });
  ws.addEventListener('message', e => {
    const msg = typeof e.data === 'string' ? parseServerMsg(e.data) : null;
    if (msg) for (const cb of [...messageCbs]) cb(msg);
  });
  const ended = () => {
    if (closed) return;
    closed = true;
    for (const cb of [...closeCbs]) cb();
  };
  ws.addEventListener('close', ended);
  ws.addEventListener('error', ended);

  return {
    send(msg) {
      const raw = JSON.stringify(msg);
      if (ws.readyState === WebSocket.OPEN) ws.send(raw);
      else if (ws.readyState === WebSocket.CONNECTING) queue.push(raw);
    },
    onMessage(cb) { messageCbs.add(cb); return () => { messageCbs.delete(cb); }; },
    onClose(cb) {
      if (closed) { queueMicrotask(cb); return () => {}; }
      closeCbs.add(cb);
      return () => { closeCbs.delete(cb); };
    },
    close() { ws.close(); },
  };
}
