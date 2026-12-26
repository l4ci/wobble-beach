interface Closable { close(code: number, reason: string): void }

/** Ends `socket` after a failure in its own handling. The log names the route and the kind of error, never what a client sent. */
export function socketFailed(route: string, socket: Closable, error: unknown): void {
  console.error(JSON.stringify({ event: 'socket-failed', route, error: error instanceof Error ? error.name : typeof error }));
  socket.close(1011, 'error');
}

/** A socket's event handler that cannot throw into the process: an error ends this socket, not the server with everybody on it. */
export function guarded<A extends unknown[]>(route: string, socket: Closable, handle: (...args: A) => void): (...args: A) => void {
  return (...args) => { try { handle(...args); } catch (e) { socketFailed(route, socket, e); } };
}
