import { expect, type Page } from '@playwright/test';

type ClockWindow = Window & { __peerWire: { sent: number; received: number; open(): boolean } };

/** Install before navigation; observe native RTC delivery without replacing the transport. */
export async function installPeerClock(page: Page): Promise<void> {
  await page.clock.install();
  await page.addInitScript(() => {
    const channels = new Set<RTCDataChannel>();
    const wire = { sent: 0, received: 0, open: () => [...channels].some(c => c.readyState === 'open') };
    (window as ClockWindow).__peerWire = wire;
    const send = RTCDataChannel.prototype.send;
    RTCDataChannel.prototype.send = function(data) {
      Reflect.apply(send, this, [data]);
      wire.sent++;
    };
    const listen = RTCDataChannel.prototype.addEventListener;
    RTCDataChannel.prototype.addEventListener = function(...args: Parameters<typeof listen>) {
      if (args[0] === 'message' && !channels.has(this)) {
        channels.add(this);
        // Count each packet once, even if the app installs several listeners.
        Reflect.apply(listen, this, ['message', () => wire.received++]);
      }
      Reflect.apply(listen, this, args);
    };
  });
}

/** Freeze before Start (or before the second Quick action can auto-start). */
export const freezePeers = (pages: Page[]) => Promise.all(pages.map(async p =>
  p.clock.pauseAt(await p.evaluate(() => Date.now() + 1000))));

/** Wait only for packets already handed to RTC; future timer-driven packets need another advance. */
export async function settlePeerDelivery(pages: Page[]): Promise<void> {
  await expect.poll(async () => {
    const wire = await Promise.all(pages.map(p => p.evaluate(() => {
      const w = (window as ClockWindow).__peerWire;
      return { sent: w.sent, received: w.received, open: w.open() };
    })));
    // Pairing and intentional disconnected-end checks can have no live channel.
    if (wire.some(w => !w.open)) return true;
    return wire.every((w, i) => w.received >= wire[1 - i]!.sent);
  }, { intervals: [1, 5, 10], message: 'deliver already-sent native RTC packets with clocks frozen' }).toBe(true);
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
