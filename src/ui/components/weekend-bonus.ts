import { weekendBonusAt } from '@wobble/shared';
import { createCodeLoader } from '../late-code';

/** For both screens. The fresh address for WebKit is safe here: all this file imports is part of the first load. */
const medalCode = createCodeLoader(() => import('./weekend-medal'), { webkitChunk: 'weekend-medal' });

/**
 * The UTC weekend bonus on the home screen (#1968). The first load holds only this date check; the medal, its popup
 * and their styles (`weekend-medal.ts`, #2992) are fetched when a weekend shows them, so the medal arrives a moment after the screen.
 * Display only: the credited match award owns the bonus fixed at match start.
 */
export function mountWeekendBonus(container: HTMLElement, popupHost: HTMLElement, now: () => number, purist: () => boolean, visible: () => boolean): { render(): void } {
  let medal: ReturnType<typeof import('./weekend-medal')['mountWeekendMedal']> | null = null;
  let load: 'idle' | 'running' | 'failed' = 'idle';
  function render(): void {
    const ms = now(), { factor, endsAt } = weekendBonusAt(ms), end = purist() || factor === 1 ? null : endsAt;
    medal?.render(factor, end, ms);
    if (medal || end === null || load === 'running') return;
    load = 'running';
    void medalCode.use(m => {
      load = 'idle';
      if (!container.isConnected) return;   // the screen went away during the fetch
      medal = m.mountWeekendMedal(container, popupHost); render();
    }, () => { load = 'failed'; });
  }
  // Both screen hosts live for the page lifetime. Keep an open screen's UTC boundary and countdown current even when navigation
  // triggers no render. A failed fetch waits for the next render of the screen, not for the next second.
  // A hidden screen, for example behind a match, does nothing (#3160).
  container.ownerDocument?.defaultView?.setInterval(() => { if (container.isConnected && visible() && load !== 'failed') render(); }, 1000);
  return { render };
}
