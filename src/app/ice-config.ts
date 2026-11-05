import type { IceServer } from '../config/net';
import { requestDeadline } from './request-deadline';

/** Accept only bounded ICE configuration, copying no extra API fields into the browser transport. */
function parseServers(value: unknown): readonly IceServer[] | null {
  if (typeof value !== 'object' || value === null) return null;
  const servers = (value as { iceServers?: unknown }).iceServers;
  if (!Array.isArray(servers) || servers.length === 0 || servers.length > 8) return null;
  const result: IceServer[] = [];
  for (const entry of servers) {
    if (typeof entry !== 'object' || entry === null) return null;
    const { urls, username, credential } = entry as Record<string, unknown>;
    const list: unknown[] = Array.isArray(urls) ? urls : [urls];
    if (!list.length || list.length > 4 || !list.every(u => typeof u === 'string' && u.length <= 128 && /^(?:stun|stuns|turn|turns):[^\s]+$/i.test(u))) return null;
    const isTurn = (u: unknown) => /^turns?:/i.test(String(u));
    const turn = list.some(isTurn);
    if (turn && (!list.every(isTurn) || typeof username !== 'string' || !username.length || username.length > 128
      || typeof credential !== 'string' || !credential.length || credential.length > 128)) return null;
    if (!turn && (username !== undefined || credential !== undefined)) return null;
    result.push({ urls: Array.isArray(urls) ? [...urls] as string[] : urls as string,
      ...(turn ? { username: username as string, credential: credential as string } : {}) });
  }
  return result;
}

/** Fetch once per attempt. The two-second deadline also covers a stalled body reader that ignores abort. */
export async function fetchIceServers(deps: { fetch: typeof fetch; origin: string }, fallback: readonly IceServer[], { timeoutMs = 2000 }: { timeoutMs?: number } = {}): Promise<readonly IceServer[]> {
  try {
    return await requestDeadline(async signal => {
      const response = await deps.fetch(`${deps.origin.replace(/\/$/, '')}/ice`, {
        signal, cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      });
      if (!response.ok) return fallback;
      const body = await response.text();
      if (new TextEncoder().encode(body).length > 1024) return fallback;
      return parseServers(JSON.parse(body)) ?? fallback;
    }, timeoutMs);
  } catch { return fallback; }
}
