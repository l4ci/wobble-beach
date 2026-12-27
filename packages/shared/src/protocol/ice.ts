/** Browser ICE configuration. Long-lived TURN secrets never belong here. */
export interface IceServerEntry { urls: string | string[]; username?: string; credential?: string }
export interface IceReply { iceServers: IceServerEntry[] }

const isTurn = (u: unknown) => /^turns?:/i.test(String(u));
/** 1 to 4 STUN addresses: what the server names for direct connections (#2935). */
export const isStunUrls = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(u => /^stuns?:/i.test(String(u))) && isIceReply({ iceServers: [{ urls: value }] });
/** Bounded ICE configuration: at most 8 servers, 4 urls each; TURN needs username and credential, STUN carries neither. */
export function isIceReply(value: unknown): value is IceReply {
  if (typeof value !== 'object' || value === null) return false;
  const servers = (value as { iceServers?: unknown }).iceServers;
  if (!Array.isArray(servers) || servers.length === 0 || servers.length > 8) return false;
  return servers.every(entry => {
    if (typeof entry !== 'object' || entry === null) return false;
    const { urls, username, credential } = entry as Record<string, unknown>;
    const list: unknown[] = Array.isArray(urls) ? urls : [urls];
    if (!list.length || list.length > 4 || !list.every(u => typeof u === 'string' && u.length <= 128 && /^(?:stun|stuns|turn|turns):[^\s]+$/i.test(u))) return false;
    if (list.some(isTurn)) return list.every(isTurn) && typeof username === 'string' && username.length > 0 && username.length <= 128
      && typeof credential === 'string' && credential.length > 0 && credential.length <= 128;
    return username === undefined && credential === undefined;
  });
}
