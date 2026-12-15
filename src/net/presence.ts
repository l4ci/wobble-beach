import { parsePresenceServerMsg, type PresenceClientMsg, type PresenceServerMsg } from '@wobble/shared/protocol';

/** One presence socket (#2327) as the presence service needs it. */
export interface PresenceSocket {
  /** Dropped while the socket is not open: the service sends `hello` and the current state on open. */
  send(msg: PresenceClientMsg): void;
  onOpen(cb: () => void): void;
  onMessage(cb: (msg: PresenceServerMsg) => void): void;
  /** Once, when the socket ends for any reason, including a failed open. */
  onClose(cb: () => void): void;
  close(): void;
}

/** `PresenceSocket` over a WebSocket to `url` (`ws:` or `wss:`). Malformed server messages are ignored. */
export function connectPresence(url: string): PresenceSocket {
  const ws = new WebSocket(url);
  let closed = false;
  const closeCbs: (() => void)[] = [];
  const ended = (): void => {
    if (closed) return;
    closed = true;
    for (const cb of closeCbs.splice(0)) cb();
  };
  ws.addEventListener('close', ended);
  ws.addEventListener('error', ended);
  return {
    send(msg) { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg)); },
    onOpen(cb) { ws.addEventListener('open', () => cb()); },
    onMessage(cb) {
      ws.addEventListener('message', e => {
        const msg = typeof e.data === 'string' ? parsePresenceServerMsg(e.data) : null;
        if (msg) cb(msg);
      });
    },
    onClose(cb) { if (closed) queueMicrotask(cb); else closeCbs.push(cb); },
    close() { ws.close(); ended(); },
  };
}
