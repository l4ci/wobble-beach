import { HEARTBEAT_INTERVAL_MS } from '@wobble/shared/protocol';

export interface HeartbeatDeps {
  /** Sends one beat. Failures are the sender's to swallow. */
  send(): Promise<void>;
  /** Runs with each beat (#2326: the friends list reads its requests until a live connection exists, #2327). */
  tick?(): void;
  /** A session exists: guests never beat. */
  signedIn(): boolean;
  /** The page is on screen. */
  visible(): boolean;
  now(): number;
  every?: number;
  setInterval(fn: () => void, ms: number): unknown;
}
export interface Heartbeat {
  /** The page became visible again: beat now when the last beat is older than one interval. */
  shown(): void;
}

/** Slow keep-alive of a signed-in, visible page. The server writes at most once per 5 minutes per account, so more beats only cost requests. */
export function startHeartbeat(d: HeartbeatDeps): Heartbeat {
  const every = d.every ?? HEARTBEAT_INTERVAL_MS;
  let last = -Infinity;
  const beat = (): void => {
    if (!d.signedIn() || !d.visible()) return;
    last = d.now();
    void d.send().catch(() => {});
    d.tick?.();
  };
  d.setInterval(beat, every);
  return { shown: () => { if (d.now() - last >= every) beat(); } };
}
