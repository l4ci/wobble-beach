import { SIGNAL_SOCKET_HIGH_WATER_RATIO, SIGNAL_SOCKET_PRESSURE_PER_IP, type Limits } from './config';

/**
 * Admission for `/signal` sockets: a total cap on upgraded sockets, and a per-owner cap (IPv4 address or IPv6 /56,
 * see `signalSocketKey`) on upgraded sockets plus pending upgrades. At the high-water mark the per-owner cap drops to
 * the pressure cap. The route checks before the upgrade, reserves the owner slot without an await in between, counts
 * the socket once it is upgraded and releases both on close.
 */
export interface SignalAdmission {
  /** Whether a new socket for `owner` fits under the total and per-owner caps right now. */
  allows(owner: string): boolean;
  /** Holds one slot of `owner` until the returned release runs; later calls of that release do nothing. */
  reserve(owner: string): () => void;
  /** Counts one upgraded socket towards the total until the returned close runs; later calls of that close do nothing. */
  upgraded(): () => void;
}

export function createSignalAdmission(limits: Pick<Limits, 'signalSocketsPerIp' | 'signalSocketsTotal'>): SignalAdmission {
  /** Upgraded sockets and pending upgrades per owner. */
  const held = new Map<string, number>();
  /** Upgraded sockets only. */
  let total = 0;
  const once = (f: () => void) => { let done = false; return () => { if (!done) { done = true; f(); } }; };
  return {
    allows(owner) {
      const perOwner = total >= limits.signalSocketsTotal * SIGNAL_SOCKET_HIGH_WATER_RATIO
        ? Math.min(limits.signalSocketsPerIp, SIGNAL_SOCKET_PRESSURE_PER_IP) : limits.signalSocketsPerIp;
      return total < limits.signalSocketsTotal && (held.get(owner) ?? 0) < perOwner;
    },
    reserve(owner) {
      held.set(owner, (held.get(owner) ?? 0) + 1);
      return once(() => {
        const left = (held.get(owner) ?? 1) - 1;
        if (left > 0) held.set(owner, left); else held.delete(owner);
      });
    },
    upgraded() {
      total++;
      return once(() => { total--; });
    },
  };
}
