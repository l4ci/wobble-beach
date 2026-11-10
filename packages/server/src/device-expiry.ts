import type { DocStore } from './store';

export const DEVICE_EXPIRY_INTERVAL_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Runs `expireUnusedDevices` once now and then every hour, so registrations that never synced stop counting against
 * `maxDevices`. Returns the stop function.
 */
export function startDeviceExpiry(store: Pick<DocStore, 'expireUnusedDevices'>, days: number, now: () => number = Date.now, onError: (error: unknown) => void = console.error): () => void {
  const run = () => { void store.expireUnusedDevices(now() - days * DAY_MS).catch(onError); };
  run();
  const timer = setInterval(run, DEVICE_EXPIRY_INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
}
