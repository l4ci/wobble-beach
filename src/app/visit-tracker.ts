import { VISIT_MAX_EVENTS_PER_MESSAGE, VISIT_MAX_SEQ, isVisitHost, sanitizeVisitPath,
  type VisitEvent, type VisitEventKind, type VisitFirst, type VisitMessage, type VisitMode } from '@wobble/shared/protocol';

export const VISIT_HEARTBEAT_MS = 30_000;

export interface VisitTrackerDeps {
  /** Fire and forget: a throw or a never-settling promise changes nothing. */
  send(msg: VisitMessage): Promise<unknown> | void;
  /** `navigator.sendBeacon`; used for the last message of a page load. */
  beacon(msg: VisitMessage): boolean | void;
  visibility: { hidden(): boolean; onChange(cb: () => void): void };
  onPageHide(cb: () => void): void;
  /** setInterval-like: returns the cancel function. */
  schedule(fn: () => void, ms: number): () => void;
  /** `document.referrer`, `location.pathname`, `location.hostname`, `crypto.randomUUID()`. */
  referrer(): string; path(): string; host(): string; newId(): string;
}
export interface VisitTracker {
  start(): void;
  /** Queues a funnel event; it goes out with the next message. `match-start` needs a mode, `registered` has none. */
  event(kind: VisitEventKind, mode?: VisitMode): void;
}

/** Lower-case host of the referrer; absent for no referrer, an unusable one, an IP address or the page itself. */
function referrerHost(referrer: string, pageHost: string): string | undefined {
  if (!referrer) return undefined;
  try {
    const host = new URL(referrer).hostname.toLowerCase();
    return host !== pageHost.toLowerCase() && isVisitHost(host) ? host : undefined;
  } catch { return undefined; }
}

/**
 * Anonymous visit tracker (#948). The visit id lives in memory only; nothing is stored and no timestamp is sent.
 * Every send is fire and forget: no retry, errors are dropped. An event handed to `send` is gone.
 */
export function createVisitTracker(d: VisitTrackerDeps): VisitTracker {
  const visit = d.newId();
  let started = false, seq = 0, cancel: (() => void) | null = null, lastSentHidden = false;
  const queue: VisitEvent[] = [];

  const message = (first?: VisitFirst): VisitMessage => {
    const events = queue.splice(0, VISIT_MAX_EVENTS_PER_MESSAGE);
    return { visit, ...(first ? { first } : {}), ...(events.length ? { events } : {}) };
  };
  const post = (msg: VisitMessage): void => {
    try { const r = d.send(msg); if (r) void Promise.resolve(r).catch(() => {}); } catch { /* dropped */ }
  };
  const heartbeat = (): void => post(message());
  const stopTimer = (): void => { cancel?.(); cancel = null; };
  const startTimer = (): void => { if (!cancel) cancel = d.schedule(heartbeat, VISIT_HEARTBEAT_MS); };
  const last = (): void => {
    // `visibilitychange` and `pagehide` both fire on a close: the second one has nothing new to say.
    if (lastSentHidden && !queue.length) return;
    lastSentHidden = true;
    try { d.beacon(message()); } catch { /* dropped */ }
  };

  return {
    start() {
      if (started) return;
      started = true;
      const host = referrerHost(d.referrer(), d.host());
      post(message({ ...(host ? { referrerHost: host } : {}), path: sanitizeVisitPath(d.path()) ?? '/' }));
      d.visibility.onChange(() => {
        if (d.visibility.hidden()) { stopTimer(); last(); } else { lastSentHidden = false; heartbeat(); startTimer(); }
      });
      d.onPageHide(() => { stopTimer(); last(); });
      if (!d.visibility.hidden()) startTimer(); else lastSentHidden = true;
    },
    event(kind, mode) {
      if (seq >= VISIT_MAX_SEQ || (kind === 'match-start' && !mode)) return;
      queue.push({ seq: ++seq, kind, ...(mode && kind !== 'registered' ? { mode } : {}) });
    },
  };
}
