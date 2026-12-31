import type { ClientMsg, ServerMsg } from '@wobble/shared/protocol';
import { parseServerMsg } from '@wobble/shared/protocol';

/** The signaling connection as `connectPeer` needs it. */
export interface Signaling {
  /** Held back until the socket is open. */
  send(msg: ClientMsg): void;
  onMessage(cb: (msg: ServerMsg) => void): () => void;
  /** Once, when the connection ends for any reason, including a failed open. `code`: the close code, when the server gave one. */
  onClose(cb: (code?: number) => void): () => void;
  /** Once, when the socket opens; never for a socket that could not be opened. A late listener on an open socket still hears it. */
  onOpen(cb: () => void): () => void;
  close(): void;
}

/** `Signaling` over a WebSocket to `url` (`ws:` or `wss:`). */
export function connectSignaling(url: string): Signaling {
  const ws = new WebSocket(url);
  const queue: string[] = [];
  const messageCbs = new Set<(msg: ServerMsg) => void>();
  const closeCbs = new Set<(code?: number) => void>();
  const openCbs = new Set<() => void>();
  let closed = false, opened = false;

  ws.addEventListener('open', () => {
    opened = true;
    for (const raw of queue.splice(0)) ws.send(raw);
    for (const cb of [...openCbs]) cb();
    openCbs.clear();
  });
  ws.addEventListener('message', e => {
    const msg = typeof e.data === 'string' ? parseServerMsg(e.data) : null;
    if (msg) for (const cb of [...messageCbs]) cb(msg);
  });
  let endCode: number | undefined;
  const ended = (e?: Event) => {
    if (closed) return;
    closed = true;
    endCode = (e as CloseEvent | undefined)?.code;
    for (const cb of [...closeCbs]) cb(endCode);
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
      if (closed) { queueMicrotask(() => { cb(endCode); }); return () => {}; }
      closeCbs.add(cb);
      return () => { closeCbs.delete(cb); };
    },
    onOpen(cb) {
      if (opened) { queueMicrotask(cb); return () => {}; }
      openCbs.add(cb);
      return () => { openCbs.delete(cb); };
    },
    close() { ws.close(); },
  };
}
