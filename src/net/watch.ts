import { parseWatchServerMsg, type WatchServerMsg } from '@wobble/shared/protocol';

/** The socket of one spectator (#2895). It asks for its match once and only listens from then on. */
export interface WatchSocket {
  onMessage(cb: (msg: WatchServerMsg) => void): void;
  /** Once, when the socket ends for any reason but `close()`. */
  onClose(cb: () => void): void;
  close(): void;
}

export function connectWatch(url: string, id: string): WatchSocket {
  const ws = new WebSocket(url);
  let ended = false, onClose: () => void = () => {};
  const end = (): void => { if (ended) return; ended = true; onClose(); };
  ws.addEventListener('open', () => { ws.send(JSON.stringify({ t: 'open', id })); });
  ws.addEventListener('close', end);
  ws.addEventListener('error', end);
  return {
    onMessage(cb) {
      ws.addEventListener('message', e => {
        const msg = !ended && typeof e.data === 'string' ? parseWatchServerMsg(e.data) : null;
        if (msg) cb(msg);
      });
    },
    onClose(cb) { onClose = cb; },
    close() { ended = true; ws.close(); },
  };
}

const LIST_TIMEOUT_MS = 8_000;
/** The public list of running matches: no account, no cookie. */
export async function readWatchList(url: string): Promise<{ status: number; body: unknown }> {
  const res = await fetch(url, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(LIST_TIMEOUT_MS) });
  return { status: res.status, body: res.ok ? await res.json() as unknown : null };
}
