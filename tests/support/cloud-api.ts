import type { BrowserContext, ConsoleMessage, Page, Request, Route } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import type { Duplex } from 'node:stream';
import type { buildApp } from '../../packages/server/src/app';

// The one cloud API double of the browser specs: a routed stub (`stubApi`) for specs that mock the API, and a real
// server behind a local static host (`cloudApp`) for specs that run against it.

/** The answer of `/api/account` for a signed-in account; `over` replaces or adds fields. */
export const sessionJson = (over: Record<string, unknown> = {}) => ({ accountId: 'player', isAdmin: false, email: 'p@example.com', csrfToken: 'csrf', ...over });

type Session = object | null;
/** Answers one API path itself, or returns `undefined` to leave it to the session and the rest status. */
export type ApiAnswer = (route: Route, path: string, request: Request) => Promise<void> | undefined;

export interface StubApi {
  /** `/api/account`: a session object signs in, `null` (default) is the guest's 401. A function is read on every request. */
  session?: Session | (() => Session | Promise<Session>);
  /** Runs first for every API request. */
  answer?: ApiAnswer;
  /** Status (empty JSON body) of every other path; default 401, as for a guest. */
  rest?: number;
}

/** Routes every `/api/**` request of `target` to the stub; a later route on the same target still wins. */
export async function stubApi(target: Page | BrowserContext, { session = null, answer, rest = 401 }: StubApi = {}): Promise<void> {
  await target.route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    const own = answer?.(route, path, request);
    if (own) return own;
    if (path === '/api/account') {
      const json = typeof session === 'function' ? await session() : session;
      return route.fulfill(json === null ? { status: 401, json: {} } : { json });
    }
    return route.fulfill({ status: rest, json: {} });
  });
}

/** The console line a browser logs for a refused API reply (the guest's 401, a stubbed 503); every other console error counts. */
export const isRefusedApiReply = (line: string): boolean => /^console\.error: Failed to load resource: .* (401 \(Unauthorized\)|503 \(Service Unavailable\))$/.test(line);
/** The console error of the guest's 401 from `/api/account` only; a refused reply from any other URL still counts. */
export const isGuestAccountReply = (message: ConsoleMessage): boolean => message.location().url.endsWith('/api/account') && message.text().includes('401');

type Api = Pick<Awaited<ReturnType<typeof buildApp>>, 'inject' | 'ready' | 'server'>;
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml' };

/**
 * The built app from `root` on `localhost:port`, with `/api/*` passed to `api` (prefix stripped), as the production proxy does.
 * WebSocket upgrades (`/api/presence`) go to the API's own server the same way, so the presence socket really connects.
 * `onApi` sees every API request before it is answered. Close the returned server after the test.
 */
export async function cloudApp({ root, port, api, onApi }: { root: string; port: number; api: Api; onApi?: (method: string, path: string) => void }): Promise<{ close(): Promise<void> }> {
  const origin = `http://localhost:${port}`;
  const server = createServer(async (req, res) => {
    try {
      if (req.url?.startsWith('/api/')) {
        onApi?.(req.method ?? 'GET', req.url.split('?')[0]!);
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        const body = Buffer.concat(chunks);
        const reply = await api.inject({ method: req.method as 'GET' | 'POST', url: req.url.slice(4),
          headers: req.headers, ...(body.length ? { payload: body } : {}) });
        res.writeHead(reply.statusCode, reply.headers); res.end(reply.rawPayload); return;
      }
      const pathname = new URL(req.url ?? '/', origin).pathname;
      const file = resolve(root, '.' + (pathname.endsWith('/') ? pathname + 'index.html' : pathname));
      if (!file.startsWith(root + sep)) { res.writeHead(403); res.end(); return; }
      const content = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }); res.end(content);
    } catch { res.writeHead(500); res.end(); }
  });
  await api.ready();
  const upgraded = new Set<Duplex>();
  server.on('upgrade', (req, socket: Duplex, head) => {
    if (!req.url?.startsWith('/api/')) { socket.destroy(); return; }
    upgraded.add(socket); socket.on('close', () => upgraded.delete(socket));
    onApi?.('GET', req.url.split('?')[0]!);
    req.url = req.url.slice(4);
    api.server.emit('upgrade', req, socket, head);
  });
  await new Promise<void>(done => server.listen(port, 'localhost', done));
  // An open socket would hold `close` until the page goes: end them with the server.
  return { close: () => new Promise<void>((done, reject) => { server.close(e => e ? reject(e) : done()); for (const s of upgraded) s.destroy(); }) };
}
