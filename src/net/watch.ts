import { WATCH_PASS_SCHEME } from '@wobble/shared/protocol';

const LIST_TIMEOUT_MS = 8_000;
/** The running matches this player may watch: the public ones and, with a `pass`, those of friends. No cookie. */
export async function readWatchList(url: string, pass: string | null): Promise<{ status: number; body: unknown }> {
  const res = await fetch(url, { cache: 'no-store', credentials: 'omit', ...(pass === null ? {} : { headers: { authorization: WATCH_PASS_SCHEME + pass } }), signal: AbortSignal.timeout(LIST_TIMEOUT_MS) });
  return { status: res.status, body: res.ok ? await res.json() as unknown : null };
}
