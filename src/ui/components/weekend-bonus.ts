import { weekendBonusAt } from '@wobble/shared';

type MedalCode = typeof import('./weekend-medal');

/**
 * Fetches the medal's code for both screens. WebKit keeps a failed import of an address until the page loads again (#3061), so
 * each try after a failure asks for a new address. The build names the first one in the preload link it adds. This is safe for
 * this file only: the failed copy never ran, and all it imports is part of the first load, so no shared state gets a second copy.
 */
let failures = 0;
async function loadMedal(): Promise<MedalCode> {
  const link = failures ? document.querySelector<HTMLLinkElement>('link[rel="modulepreload"][href*="/weekend-medal-"]') : null;
  try {
    return await (link ? import(/* @vite-ignore */ `${link.href}?again=${failures}`) as Promise<MedalCode> : import('./weekend-medal'));
  } catch (error) { failures++; throw error; }
}

/**
 * The UTC weekend bonus on the home screen (#1968). The first load holds only this date check; the medal, its popup
 * and their styles (`weekend-medal.ts`, #2992) are fetched when a weekend shows them, so the medal arrives a moment after the screen.
 * Display only: the credited match award owns the bonus fixed at match start.
 */
export function mountWeekendBonus(container: HTMLElement, popupHost: HTMLElement, now: () => number, purist: () => boolean, visible: () => boolean): { render(): void } {
  let medal: ReturnType<MedalCode['mountWeekendMedal']> | null = null;
  let load: 'idle' | 'running' | 'failed' = 'idle';
  function render(): void {
    const ms = now(), { factor, endsAt } = weekendBonusAt(ms), end = purist() || factor === 1 ? null : endsAt;
    medal?.render(factor, end, ms);
    if (medal || end === null || load === 'running') return;
    load = 'running';
    loadMedal().then(m => {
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
