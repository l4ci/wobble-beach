import { expect, type Page } from '@playwright/test';

declare global {
  interface Window { __peerWire: { readonly sent: number; readonly received: number; links(): number; open(): boolean } }
}

const DAY_MS = 86_400_000, WEEK_MS = 7 * DAY_MS;
/**
 * #1962: Thursday 12:00 UTC of the current UTC week (Monday start; the epoch was a Thursday). The weekend bonus pays extra
 * gold and XP on Saturday and Sunday, so match rewards on the real date change at the weekend. The real server keeps its own
 * clock; staying in the same Monday-based week keeps both on the same weekly event.
 */
export function weekdayNoon(now: number): number {
  const monday = Math.floor((now - 4 * DAY_MS) / WEEK_MS) * WEEK_MS + 4 * DAY_MS;
  return monday + 3 * DAY_MS + 12 * 3_600_000;
}

/** Install before navigation, at a weekday (see `weekdayNoon`); observe native RTC delivery without replacing the transport. */
export async function installPeerClock(page: Page): Promise<void> {
  await page.clock.install({ time: weekdayNoon(Date.now()) });
  await page.addInitScript(() => {
    const channels = new Set<RTCDataChannel>();
    const counts = new Map<RTCDataChannel, { sent: number; received: number }>();
    const count = (c: RTCDataChannel) => counts.get(c) ?? (counts.set(c, { sent: 0, received: 0 }), counts.get(c)!);
    // Packets in flight on a dropped link are gone for good: only channels that are still open owe a delivery.
    const total = (key: 'sent' | 'received') => [...channels].filter(c => c.readyState === 'open').reduce((n, c) => n + count(c)[key], 0);
    const wire = {
      get sent() { return total('sent'); },
      get received() { return total('received'); },
      links: () => channels.size, open: () => [...channels].some(c => c.readyState === 'open'),
    };
    window.__peerWire = wire;
    const send = RTCDataChannel.prototype.send;
    RTCDataChannel.prototype.send = function(data) {
      Reflect.apply(send, this, [data]);
      count(this).sent++;
    };
    const listen = RTCDataChannel.prototype.addEventListener;
    RTCDataChannel.prototype.addEventListener = function(...args: Parameters<typeof listen>) {
      if (args[0] === 'message' && !channels.has(this)) {
        channels.add(this);
        // Count each packet once, even if the app installs several listeners.
        Reflect.apply(listen, this, ['message', () => count(this).received++]);
      }
      Reflect.apply(listen, this, args);
    };
  });
}

/** Freeze before Start (or before the second Quick action can auto-start). */
export const freezePeers = (pages: Page[]) => Promise.all(pages.map(async p =>
  p.clock.pauseAt(await p.evaluate(() => Date.now() + 1000))));

/** #2749: at load 50 to 55, no settle of 6000 had to wait for a packet, and the slowest check of both pages took 0.25 s.
 * The limit is this wait's own, not Playwright's default, and the failure names the counters of each page. */
export const PEER_DELIVERY_LIMIT_MS = 5_000;

/** Wait only for packets already handed to RTC; future timer-driven packets need another advance.
 * On failure the message lists `sent`, `received` and `open` per page: the receiver that stays behind is the stalled side. */
export async function settlePeerDelivery(pages: Page[], limitMs = PEER_DELIVERY_LIMIT_MS): Promise<void> {
  await expect.poll(async () => {
    const wire = await Promise.all(pages.map(p => p.evaluate(() => {
      const w = window.__peerWire;
      return { sent: w.sent, received: w.received, open: w.open() };
    })));
    // Pairing and intentional disconnected-end checks can have no live channel.
    if (wire.some(w => !w.open)) return [];
    if (wire.every((w, i) => w.received >= wire[1 - i]!.sent)) return [];
    return wire.map((w, i) => `page ${i}: sent ${w.sent}, received ${w.received}, open ${w.open}`);
  }, {
    intervals: [1, 5, 10], timeout: limitMs,
    message: `deliver already-sent native RTC packets with clocks frozen within ${limitMs} ms`,
  }).toEqual([]);
}

/** Coordinated bounded steps; larger slices are reserved for acknowledged pauses. */
export async function advancePeers(pages: Page[], milliseconds: number, slice = 100): Promise<void> {
  for (let elapsed = 0; elapsed < milliseconds; elapsed += slice) {
    await Promise.all(pages.map(p => p.clock.runFor(Math.min(slice, milliseconds - elapsed))));
    await settlePeerDelivery(pages);
  }
}

/** State polls cannot produce rAFs or expire handshake timers on a frozen page.
 * A 64 ms batch runs at most five Turbo ticks (below the eight-tick prediction limit),
 * then delivers their inputs before either peer advances again. */
export async function drivePeersUntil(pages: Page[], ready: () => Promise<boolean>, timeout?: number): Promise<void> {
  await expect.poll(async () => {
    if (await ready()) return true;
    await advancePeers(pages, 64, 64);
    return ready();
  }, { intervals: [1], ...(timeout === undefined ? {} : { timeout }) }).toBe(true);
}

/** As `drivePeersUntil`, but the limit is page time, not wall time: a busy machine makes each step slower, not the limit shorter.
 * Only for states the driven clock alone produces; a native RTC handshake takes real time. */
export async function drivePeersWithin(pages: Page[], ready: () => Promise<boolean>, pageMs: number): Promise<void> {
  for (let elapsed = 0; elapsed < pageMs && !await ready(); elapsed += 64) await advancePeers(pages, 64, 64);
  expect(await ready(), `the state is reached within ${pageMs} ms of page time`).toBe(true);
}
