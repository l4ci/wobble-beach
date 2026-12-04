import { isIPv4, isIPv6 } from 'node:net';

/** Groups of an IPv6 address as 16-bit numbers; `null` when `ip` is not IPv6. */
function ipv6Groups(ip: string): number[] | null {
  const bare = ip.split('%')[0] ?? ip;
  if (!isIPv6(bare)) return null;
  let text = bare;
  const tail = text.slice(text.lastIndexOf(':') + 1);
  if (isIPv4(tail)) {
    const [a, b, c, d] = tail.split('.').map(Number) as [number, number, number, number];
    text = `${text.slice(0, text.lastIndexOf(':') + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head = '', rest] = text.split('::');
  const left = head ? head.split(':') : [];
  const right = rest === undefined ? [] : rest ? rest.split(':') : [];
  const zeros = rest === undefined ? [] : Array<string>(8 - left.length - right.length).fill('0');
  return [...left, ...zeros, ...right].map(g => parseInt(g, 16));
}

/**
 * The key a per-IP budget is charged to. IPv4 stays as is, an IPv4-mapped IPv6 address becomes its IPv4 address,
 * and any other IPv6 address becomes its /64: one subscriber usually holds a whole /64, so keying on the full
 * address would give every extra address in it a fresh budget.
 */
export function clientKey(ip: string | undefined): string {
  return addressKey(ip, 64);
}

/** Socket ownership spans a subscriber's /56, including all 256 /64 budgets within it. Other budgets keep `clientKey`. */
export function signalSocketKey(ip: string | undefined): string {
  return addressKey(ip, 56);
}

function addressKey(ip: string | undefined, prefix: 56 | 64): string {
  // An injected request (tests, light-my-request WebSocket) has no socket address; key it like the old `${req.ip}` did.
  if (!ip) return 'unknown';
  const g = ipv6Groups(ip);
  if (!g) return ip;
  if (g.slice(0, 5).every(x => x === 0) && g[5] === 0xffff) return `${g[6]! >> 8}.${g[6]! & 255}.${g[7]! >> 8}.${g[7]! & 255}`;
  if (prefix === 56) g[3] = g[3]! & 0xff00;
  return `${g.slice(0, 4).map(x => x.toString(16)).join(':')}::/${prefix}`;
}

/** Aggregate registration key: IPv4 /24 (including mapped IPv4), otherwise IPv6 /48. */
export function registrationNetworkKey(ip: string | undefined): string {
  const key = clientKey(ip);
  if (isIPv4(key)) return `${key.split('.').slice(0, 3).join('.')}.0/24`;
  const groups = ipv6Groups(ip ?? '');
  return groups ? `${groups.slice(0, 3).map(x => x.toString(16)).join(':')}::/48` : key;
}

/**
 * Reads TRUST_PROXY: a comma-separated list of proxy addresses, CIDRs or the names `loopback`, `linklocal` and
 * `uniquelocal`. Fastify then takes the nearest X-Forwarded-For entry that is not one of them, so a header the
 * client forges is ignored. A boolean or a hop count is refused: `true` trusts the leftmost (client-written) entry
 * and `1` makes every client look like the proxy.
 */
export function parseTrustProxy(value: string | undefined): string[] | false {
  const text = value?.trim();
  if (!text || text === '0' || text === 'false') return false;
  if (/^(\d+|true)$/i.test(text)) throw new Error(`TRUST_PROXY=${text} is not accepted: list the proxy network instead, e.g. TRUST_PROXY=loopback,uniquelocal or a CIDR`);
  const entries = text.split(',').map(s => s.trim()).filter(Boolean);
  return entries.length ? entries : false;
}
