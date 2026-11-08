import { ROUTES } from '../../packages/shared/src/protocol';
import type { IceServer } from '../config/net';
import { requestDeadline } from './request-deadline';

/** The guard checks the reply's bounds; only the three ICE fields are copied into the browser transport. */
function parseServers(value: unknown): readonly IceServer[] | null {
  if (!ROUTES.ice.res(value)) return null;
  return value.iceServers.map(({ urls, username, credential }) => ({ urls: Array.isArray(urls) ? [...urls] : urls,
    ...(username !== undefined ? { username, credential } : {}) }));
}

/** Fetch once per attempt. The two-second deadline also covers a stalled body reader that ignores abort. */
export async function fetchIceServers(deps: { fetch: typeof fetch; origin: string }, fallback: readonly IceServer[], { timeoutMs = 2000 }: { timeoutMs?: number } = {}): Promise<readonly IceServer[]> {
  try {
    return await requestDeadline(async signal => {
      const response = await deps.fetch(`${deps.origin.replace(/\/$/, '')}${ROUTES.ice.path}`, {
        signal, cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      });
      if (!response.ok) return fallback;
      const body = await response.text();
      if (new TextEncoder().encode(body).length > 1024) return fallback;
      return parseServers(JSON.parse(body)) ?? fallback;
    }, timeoutMs);
  } catch { return fallback; }
}
