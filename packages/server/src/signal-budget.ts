import { createFixedWindow, type WindowLimits } from './fixed-window';

/** Counts messages and bytes per key over a fixed one-minute window; a refused message is still charged, so a flooding key stays refused. */
export const createBudget = (now: () => number, limits: WindowLimits) => createFixedWindow(now, 60_000, limits, true);

/** The part of a `ws` socket that `sendBounded` touches. */
export interface BoundedSocket {
  readonly OPEN: number;
  readyState: number;
  bufferedAmount: number;
  send(data: string): void;
  terminate(): void;
}

/** Sends `data` unless the socket's queued output is already over `maxBuffered`; then it is a slow reader and is cut off. */
export function sendBounded(socket: BoundedSocket, data: string, maxBuffered: number): void {
  if (socket.readyState !== socket.OPEN) return;
  if (socket.bufferedAmount > maxBuffered) { socket.terminate(); return; }
  socket.send(data);
}
