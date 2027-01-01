import type { Page } from '@playwright/test';

/** The page side of the fake pad, on `window.__menuPad`. */
interface PadHandle {
  set(buttons: number[], axes: number[]): Promise<void>;
  freeze(): void;
  thaw(): void;
  disconnect(): void;
}

type PadWindow = Window & { __menuPad: PadHandle };

/** A fake standard pad that browser specs drive through the menu poll (`src/input/gamepad.ts`). */
export interface MenuPad {
  /** Holds exactly these buttons and stick axes, then waits until the game has read the change. */
  set(buttons: number[], axes?: number[]): Promise<void>;
  /** One press and release of `button`, one edge whatever the frame length: the page clock stands still in between. `holdMs` keeps the button down that much longer. */
  tap(button: number, options?: { holdMs?: number }): Promise<void>;
  /** Unplugs the pad: from now on `navigator.getGamepads()` returns no pad. */
  disconnect(): Promise<void>;
}

/**
 * Installs one connected standard pad before the page opens; call it before `goto`. The pad does not wait for any screen:
 * on the home screen call `settleHome` (`tests/visual/menu-entry.ts`) before the first press, as for a click.
 */
export async function installMenuPad(page: Page): Promise<MenuPad> {
  await page.addInitScript(() => {
    const pad = { index: 0, mapping: 'standard', connected: true, axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    Object.defineProperty(navigator, 'getGamepads', { value: () => pad.connected ? [pad] : [] });
    // The menu repeats a held direction after 350 ms of performance.now() (src/input/gamepad.ts). A tap stops that clock
    // between press and release, so a slow frame cannot turn one tap into two moves; after the thaw it runs on with an offset.
    const realNow = performance.now.bind(performance);
    let frozen: number | null = null, skew = 0;
    performance.now = () => frozen ?? realNow() - skew;
    const handle: PadHandle = {
      set: (buttons, axes) => {
        pad.axes = axes;
        // New button objects on each change, as a browser hands out a new snapshot.
        let read = false;
        pad.buttons = pad.buttons.map((_, i) => ({ get pressed() { read = true; return buttons.includes(i); }, value: buttons.includes(i) ? 1 : 0 }));
        // The game reads the pad once per tick, and after a slow frame two frames can come without a tick in between (#3245).
        const end = realNow() + 5_000;
        return new Promise<void>((resolve, reject) => {
          const wait = (): void => {
            if (read) requestAnimationFrame(() => resolve());
            else if (realNow() > end) reject(new Error('the game did not read the pad for 5 s'));
            else requestAnimationFrame(wait);
          };
          requestAnimationFrame(wait);
        });
      },
      freeze: () => { frozen = performance.now(); },
      thaw: () => { if (frozen !== null) { skew = realNow() - frozen; frozen = null; } },
      disconnect: () => { pad.connected = false; },
    };
    Object.assign(window, { __menuPad: handle });
  });
  const set = async (buttons: number[], axes = [0, 0]): Promise<void> => {
    await page.evaluate(({ buttons, axes }) => (window as unknown as PadWindow).__menuPad.set(buttons, axes), { buttons, axes });
  };
  return {
    set,
    async tap(button, { holdMs = 0 } = {}) {
      await page.evaluate(() => (window as unknown as PadWindow).__menuPad.freeze());
      try {
        await set([button]);
        if (holdMs) await page.evaluate(ms => new Promise<void>(resolve => setTimeout(resolve, ms)), holdMs);
        await set([]);
      } finally { await page.evaluate(() => (window as unknown as PadWindow).__menuPad.thaw()); }
    },
    async disconnect() { await page.evaluate(() => (window as unknown as PadWindow).__menuPad.disconnect()); },
  };
}
