import type { PlatformFacts } from './platform';

/** What the push service needs of the browser; tests give their own. */
export interface PushDevice {
  facts(): PlatformFacts;
  /** The system question. Call it directly in the tap: iOS refuses it after an await. */
  ask(): Promise<NotificationPermission>;
  current(): Promise<PushSubscription | null>;
  subscribe(key: string): Promise<PushSubscription>;
  timeZone(): string;
}

/** How long a new subscription waits for the service worker. */
export const WORKER_READY_MS = 4_000;

const supported = (): boolean => 'serviceWorker' in navigator && 'PushManager' in globalThis && 'Notification' in globalThis;

export function browserPushDevice(): PushDevice {
  /** Undefined without a registered worker (dev server, a refused registration). Never waits for an active worker. */
  const registration = async (): Promise<ServiceWorkerRegistration | undefined> => supported() ? navigator.serviceWorker.getRegistration() : undefined;
  /** For a new subscription the worker has to be active; `ready` may never answer. */
  async function manager(): Promise<PushManager> {
    if (!await registration()) throw new Error('no service worker');
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('service worker not ready')), WORKER_READY_MS); });
    try { return (await Promise.race([navigator.serviceWorker.ready, limit])).pushManager; } finally { clearTimeout(timer); }
  }
  return {
    facts: () => ({
      ua: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints || 0,
      standalone: matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true,
      push: supported(), permission: supported() ? Notification.permission : 'default',
    }),
    ask: () => Notification.requestPermission(),
    async current() {
      const found = await registration();
      // Without a worker nothing is known, which is not the same as "no subscription".
      if (!found) throw new Error('no service worker');
      return found.pushManager.getSubscription();
    },
    async subscribe(key) {
      const push = await manager();
      const options = { userVisibleOnly: true, applicationServerKey: key };
      try { return await push.subscribe(options); } catch (error) {
        // A subscription made for another server key stands in the way.
        const old = await push.getSubscription();
        if (!old) throw error;
        await old.unsubscribe();
        return push.subscribe(options);
      }
    },
    timeZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  };
}
