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

const supported = (): boolean => 'serviceWorker' in navigator && 'PushManager' in globalThis && 'Notification' in globalThis;

export function browserPushDevice(): PushDevice {
  /** Undefined without a registered worker (dev server, a refused registration): waiting for `ready` would never end. */
  const manager = async (): Promise<PushManager | undefined> => {
    if (!supported() || !await navigator.serviceWorker.getRegistration()) return undefined;
    return (await navigator.serviceWorker.ready).pushManager;
  };
  return {
    facts: () => ({
      ua: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints || 0,
      standalone: matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true,
      push: supported(), permission: supported() ? Notification.permission : 'default',
    }),
    ask: () => Notification.requestPermission(),
    current: async () => await (await manager())?.getSubscription() ?? null,
    async subscribe(key) {
      const push = await manager();
      if (!push) throw new Error('no service worker');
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
