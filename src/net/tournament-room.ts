import { parseTourServerMsg, type TourClientMsg, type TourServerMsg } from '@wobble/shared/protocol';

/** The socket of one player in a tournament between devices (#2892). */
export interface TourSocket {
  /** Dropped while the socket is not open: the service says who it is on open. */
  send(msg: TourClientMsg): void;
  onOpen(cb: () => void): void;
  onMessage(cb: (msg: TourServerMsg) => void): void;
  /** Once, when the socket ends for any reason but `close()`, a failed open included. */
  onClose(cb: () => void): void;
  close(): void;
}

export function connectTournament(url: string): TourSocket {
  const ws = new WebSocket(url);
  let ended = false, onClose: () => void = () => {};
  const end = (): void => { if (ended) return; ended = true; onClose(); };
  ws.addEventListener('close', end);
  ws.addEventListener('error', end);
  return {
    send(msg) { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg)); },
    onOpen(cb) { ws.addEventListener('open', () => { if (!ended) cb(); }); },
    onMessage(cb) {
      ws.addEventListener('message', e => {
        const msg = !ended && typeof e.data === 'string' ? parseTourServerMsg(e.data) : null;
        if (msg) cb(msg);
      });
    },
    onClose(cb) { onClose = cb; },
    close() { ended = true; ws.close(); },
  };
}
